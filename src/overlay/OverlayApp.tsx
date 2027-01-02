import React, { useEffect, useMemo, useRef, useState } from 'react';
import './overlay.css';
import {
  ALL_TOOLBAR_TOOL_IDS,
  DEFAULT_TOOLBAR_PINNED_IDS,
  TOOLBAR_TOOL_META,
} from '../../shared/constants';
import {
  comboFromParts,
  DEFAULT_HOTKEYS,
  HOTKEY_ACTIONS,
  HotkeyActionId,
} from '../../shared/hotkeys';
import {
  buildOptimizerMetaPrompt,
  OPTIMIZER_MODES,
  OptimizerMode,
  optimizePromptLocally,
} from '../../shared/optimizer';
import {
  BUILTIN_PROMPTS,
  expandSlashPrompt,
  fillPromptTemplate,
  getSlashSlug,
  matchSlashPrompts,
  PROMPT_CATEGORIES,
} from '../../shared/prompts';
import { DEFAULT_PROVIDERS } from '../../shared/providers';
import { ThemeAppearance, THEMES } from '../../shared/themes';
import {
  AppState,
  LayoutMode,
  LocalToolsStatus,
  Rect,
  ToolbarToolId,
  VaultPreviewData,
  WorkspaceTopTab,
} from '../../shared/types';
import {
  IconAutoBackup,
  IconBook,
  IconCheck,
  IconClose,
  IconCommand,
  IconDarkCss,
  IconDiffView,
  IconExternal,
  IconForAll,
  IconHibernateShield,
  IconHistory,
  IconKeyboard,
  IconLayout,
  IconMarkdownExport,
  IconMiniCompanion,
  IconNote,
  IconPalette,
  IconPin,
  IconPlus,
  IconProfileDeck,
  IconPromptVars,
  IconQuickTheme,
  IconScissors,
  IconSparkle,
  IconUpdate,
  IconVault,
  IconZap,
} from '../shared/Icons';
import { getProviderLogo } from '../shared/providerLogos';
import { resolveAnimationsMode, useSystemReducedMotion, useThemeVars } from '../shared/useThemeVars';

export const OverlayApp: React.FC<{ hostState?: AppState }> = ({ hostState }) => {
  if (hostState) return <OverlayRouter state={hostState} />;
  return <StandaloneOverlayApp />;
};

const StandaloneOverlayApp: React.FC = () => {
  const [state, setState] = useState<AppState | null>(null);

  useEffect(() => {
    let gotLive = false;
    window.forAll.getState().then((s) => {
      if (!gotLive) setState(s);
    });
    const unState = window.forAll.onStateChanged((next) => {
      gotLive = true;
      setState(next);
    });
    const unMem = window.forAll.onMemoryUpdated((mem) => {
      setState((prev) => (prev ? { ...prev, memory: mem } : prev));
    });
    const unUpdate = window.forAll.onUpdateChanged((upd) => {
      setState((prev) => (prev ? { ...prev, update: upd } : prev));
    });
    return () => {
      unState();
      unMem();
      unUpdate();
    };
  }, []);

  useThemeVars(
    state?.settings.theme,
    state?.settings.themeAppearance,
    state?.systemPrefersDark ?? true,
    state?.settings.animations ?? true,
    state?.settings.lowEndMode ?? false,
    state?.settings.animationsMode
  );

  if (!state) return null;
  return <OverlayRouter state={state} />;
};

const OverlayRouter: React.FC<{ state: AppState }> = ({ state }) => {
  // Always release hotkey recording lock when overlay closes/changes mode
  useEffect(() => {
    if (state.overlay.mode !== 'settings') {
      window.forAll.setHotkeyRecording(false);
    }
  }, [state.overlay.mode]);

  if (state.overlay.mode === 'none') return null;

  const { overlay } = state;

  if (overlay.mode === 'drag-shield') {
    return <DragShield cursor={overlay.cursor || 'col-resize'} />;
  }

  if (overlay.mode === 'snip') return <SnipOverlay dataUrl={overlay.snipDataUrl || ''} />;
  if (overlay.mode === 'launcher') return <LauncherModal state={state} />;
  if (overlay.mode === 'command-palette') return <CommandPaletteModal state={state} />;
  if (overlay.mode === 'prompts') return <PromptsModal state={state} />;
  if (overlay.mode === 'optimizer') return <OptimizerModal state={state} />;
  if (overlay.mode === 'history') return <HistoryModal state={state} />;
  if (overlay.mode === 'scratchpad') return <ScratchpadModal state={state} />;
  if (overlay.mode === 'slot-picker') {
    return (
      <SlotPickerModal
        state={state}
        workspaceId={overlay.workspaceId || ''}
        slotIndex={overlay.slotIndex ?? 0}
      />
    );
  }
  if (overlay.mode === 'overflow-capsule') return <OverflowCapsuleOverlay state={state} />;
  if (overlay.mode === 'vault') return <VaultModal state={state} />;
  if (overlay.mode === 'settings') return <SettingsModal state={state} />;
  return null;
};

/* ── Safe Markdown Renderer for GitHub Release Notes ── */
function renderInlineMd(text: string, keyPrefix: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;
  let last = 0;
  let idx = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith('**') && tok.endsWith('**')) {
      parts.push(<strong key={`${keyPrefix}-b-${idx++}`}>{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith('`') && tok.endsWith('`')) {
      parts.push(<code key={`${keyPrefix}-c-${idx++}`} className="rn-code">{tok.slice(1, -1)}</code>);
    } else {
      const lm = tok.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
      if (lm) {
        const href = lm[2];
        parts.push(
          <button
            key={`${keyPrefix}-l-${idx++}`}
            type="button"
            className="rn-link"
            onClick={() => window.forAll.openInSystemBrowser(href)}
          >
            {lm[1]}
          </button>
        );
      } else {
        parts.push(tok);
      }
    }
    last = m.index + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

const ReleaseNotesView: React.FC<{ markdown: string }> = ({ markdown }) => {
  const cleaned = markdown
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(details|summary|p|div|span|img|picture|source|a)[^>]*>/gi, '')
    .replace(/\r\n/g, '\n');

  const lines = cleaned.split('\n');
  const blocks: React.ReactNode[] = [];
  let bullets: React.ReactNode[] = [];
  let bIdx = 0;

  const flushBullets = () => {
    if (bullets.length) {
      blocks.push(<ul key={`ul-${bIdx++}`} className="rn-list">{bullets}</ul>);
      bullets = [];
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw) {
      flushBullets();
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(raw)) {
      flushBullets();
      blocks.push(<hr key={`hr-${bIdx++}`} className="rn-hr" />);
      continue;
    }
    const hm = raw.match(/^(#{1,4})\s+(.*)$/);
    if (hm) {
      flushBullets();
      const lvl = hm[1].length;
      blocks.push(
        <div key={`h-${bIdx++}`} className={`rn-h rn-h${Math.min(3, lvl)}`}>
          {renderInlineMd(hm[2], `h${i}`)}
        </div>
      );
      continue;
    }
    const bm = raw.match(/^[-*+]\s+(.*)$/);
    if (bm) {
      bullets.push(<li key={`li-${i}`}>{renderInlineMd(bm[1], `li${i}`)}</li>);
      continue;
    }
    const nm = raw.match(/^\d+\.\s+(.*)$/);
    if (nm) {
      bullets.push(<li key={`li-${i}`}>{renderInlineMd(nm[1], `ni${i}`)}</li>);
      continue;
    }
    flushBullets();
    blocks.push(
      <p key={`p-${bIdx++}`} className="rn-p">
        {renderInlineMd(raw, `p${i}`)}
      </p>
    );
  }
  flushBullets();

  return <div className="rn-container">{blocks}</div>;
};

/* ── File Container / Document Vault Modal ── */
const TEXT_PASTE_EXTS = new Set([
  '.txt', '.md', '.csv', '.js', '.ts', '.tsx', '.jsx', '.py', '.java', '.go', '.rs',
  '.c', '.cpp', '.h', '.cs', '.rb', '.php', '.sh', '.bash', '.ps1', '.bat', '.json',
  '.yaml', '.yml', '.toml', '.xml', '.html', '.css', '.scss', '.sql', '.env', '.ini', '.log',
]);

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const VaultModal: React.FC<{ state: AppState }> = ({ state }) => {
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<'all' | 'image' | 'doc' | 'code' | 'other'>('all');
  const [targetAi, setTargetAi] = useState<string>('active');
  const [dragOver, setDragOver] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(state.vaultFiles?.[0]?.id || null);
  const [preview, setPreview] = useState<VaultPreviewData | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [listWidthPx, setListWidthPx] = useState(290);
  const [resizing, setResizing] = useState(false);
  const [editingTags, setEditingTags] = useState(false);
  const [tagDraft, setTagDraft] = useState('');
  const bodyRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef<{ x: number; startW: number } | null>(null);

  const files = state.vaultFiles || [];
  const totalBytes = useMemo(() => files.reduce((s, f) => s + (f.sizeBytes || 0), 0), [files]);

  const counts = useMemo(
    () => ({
      all: files.length,
      doc: files.filter((f) => f.category === 'doc').length,
      image: files.filter((f) => f.category === 'image').length,
      code: files.filter((f) => f.category === 'code').length,
      other: files.filter((f) => f.category === 'other').length,
    }),
    [files]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return files.filter((f) => {
      if (cat !== 'all' && f.category !== cat) return false;
      if (!q) return true;
      return (
        f.originalName.toLowerCase().includes(q) ||
        f.ext.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q) ||
        (f.tags || '').toLowerCase().includes(q)
      );
    });
  }, [files, query, cat]);

  const selectedFile = useMemo(
    () => filtered.find((f) => f.id === selectedId) || files.find((f) => f.id === selectedId) || filtered[0] || null,
    [filtered, files, selectedId]
  );

  useEffect(() => {
    if (selectedFile && selectedFile.id !== selectedId) {
      setSelectedId(selectedFile.id);
    }
  }, [selectedFile?.id, selectedId]);

  useEffect(() => {
    let alive = true;
    if (!selectedFile) {
      setPreview(null);
      return;
    }
    setPreviewLoading(true);
    setEditingTags(false);
    setTagDraft(selectedFile.tags || '');
    setZoom(100);
    window.forAll
      .readVaultPreview(selectedFile.id)
      .then((res) => {
        if (alive) setPreview(res);
      })
      .catch(() => {
        if (alive) setPreview({ kind: 'binary' });
      })
      .finally(() => {
        if (alive) setPreviewLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [selectedFile?.id]);

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const list = Array.from(e.dataTransfer.files || []);
    const paths = list.map((f) => window.forAll.getPathForFile(f)).filter(Boolean);
    if (paths.length > 0) {
      await window.forAll.addVaultFilePaths(paths);
    }
  };

  const clampListWidth = (rawW: number) => {
    const containerW = bodyRef.current?.clientWidth || 780;
    const minW = 175;
    const maxW = Math.max(minW + 40, Math.round(containerW * 0.62));
    return Math.max(minW, Math.min(maxW, Math.round(rawW)));
  };

  const onSplitterDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { x: e.clientX, startW: listWidthPx };
    setResizing(true);
  };

  const onSplitterMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    setListWidthPx(clampListWidth(dragStartRef.current.startW + dx));
  };

  const onSplitterUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    dragStartRef.current = null;
    setResizing(false);
  };

  const stepZoom = (delta: number) => {
    setZoom((z) => Math.max(50, Math.min(260, z + delta)));
  };

  const onPreviewWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    stepZoom(e.deltaY < 0 ? 15 : -15);
  };

  const onListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!filtered.length) return;
    const idx = filtered.findIndex((f) => f.id === selectedFile?.id);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = filtered[Math.min(filtered.length - 1, idx + 1)];
      if (next) setSelectedId(next.id);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = filtered[Math.max(0, idx - 1)];
      if (prev) setSelectedId(prev.id);
    }
  };

  const canPasteText = Boolean(
    selectedFile &&
      TEXT_PASTE_EXTS.has(selectedFile.ext.toLowerCase()) &&
      selectedFile.sizeBytes <= 2 * 1024 * 1024
  );

  return (
    <div className="ov-backdrop center" onClick={() => window.forAll.closeOverlay()}>
      <div
        className={`ov-modal vault-finder-modal ${dragOver ? 'drag-over' : ''} ${resizing ? 'is-resizing' : ''}`}
        onClick={(e) => e.stopPropagation()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setDragOver(false);
        }}
        onDrop={handleDrop}
      >
        <div className="ov-head">
          <div className="ov-title">
            <IconVault size={16} /> File Container
            <span style={{ fontSize: 11.5, fontWeight: 400, color: 'var(--text-muted)' }}>
              ({files.length} · {formatFileSize(totalBytes)})
            </span>
          </div>
          <div className="ov-row">
            <button type="button" className="ov-btn" onClick={() => window.forAll.openVaultFolder()}>
              Open Folder
            </button>
            <button type="button" className="ov-btn primary" onClick={() => window.forAll.uploadVaultFiles()}>
              <IconPlus size={13} /> Upload File(s)
            </button>
            <button className="ov-close" onClick={() => window.forAll.closeOverlay()}>
              <IconClose />
            </button>
          </div>
        </div>

        <div className="vault-finder-body">
          {/* Column 1: Library Sidebar */}
          <aside className="vault-sidebar">
            <div className="ov-section-label" style={{ padding: '4px 8px 0', marginBottom: 4 }}>
              Library
            </div>
            {([
              ['all', 'All Files'],
              ['doc', 'Documents'],
              ['image', 'Images'],
              ['code', 'Code'],
              ['other', 'Other'],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`vault-side-btn ${cat === id ? 'active' : ''}`}
                onClick={() => setCat(id)}
              >
                <span>{label}</span>
                <span className="vault-side-count">{counts[id]}</span>
              </button>
            ))}

            <div className="vault-sidebar-foot">
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)' }}>
                <span>Stored</span>
                <span style={{ fontFamily: 'var(--font-mono)' }}>{formatFileSize(totalBytes)}</span>
              </div>
              <div className="vault-storage-bar">
                <div
                  className="vault-storage-fill"
                  style={{ width: `${Math.min(100, Math.max(files.length ? 8 : 0, (totalBytes / (50 * 1024 * 1024)) * 100))}%` }}
                />
              </div>
              <button
                type="button"
                className="ov-btn"
                style={{ width: '100%', justifyContent: 'center', fontSize: 11.5 }}
                onClick={() => window.forAll.uploadVaultFiles()}
              >
                Drop or Upload
              </button>
            </div>
          </aside>

          {/* Columns 2 + Divider + 3 */}
          <div ref={bodyRef} className="vault-split-main">
            {/* Column 2: Searchable File Table */}
            <div className="vault-list-col" style={{ width: listWidthPx }} onKeyDown={onListKeyDown}>
              <div className="vault-search-bar">
                <input
                  className="ov-input"
                  style={{ height: 30, fontSize: 12 }}
                  placeholder="Search name, .ext, or tag..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>

              <div className="vault-table-scroll">
                {filtered.length === 0 ? (
                  <div className="vault-empty-msg">
                    {files.length === 0
                      ? 'Drop files here or click Upload to store local copies.'
                      : 'No files match your search.'}
                  </div>
                ) : (
                  filtered.map((item) => {
                    const active = selectedFile?.id === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`vault-table-row ${active ? 'active' : ''}`}
                        onClick={() => setSelectedId(item.id)}
                        onDoubleClick={() => window.forAll.pasteVaultFile(item.id, 'file', targetAi)}
                        title={`${item.originalName} — double-click to paste`}
                      >
                        <span className={`vault-badge cat-${item.category}`}>
                          {(item.ext.replace(/^\./, '') || item.category).slice(0, 4).toUpperCase()}
                        </span>
                        <span className="vault-row-info">
                          <span className="vault-name">{item.originalName}</span>
                          <span className="vault-meta">
                            {formatFileSize(item.sizeBytes)}
                            {item.tags ? ` · ${item.tags}` : ''}
                          </span>
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              <div className="vault-list-foot">
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {filtered.length} item{filtered.length === 1 ? '' : 's'}
                </span>
                <select
                  className="ov-select"
                  style={{ height: 24, fontSize: 11, padding: '0 6px' }}
                  value={targetAi}
                  onChange={(e) => setTargetAi(e.target.value)}
                >
                  <option value="active">Active Pane</option>
                  {DEFAULT_PROVIDERS.filter((p) => p.authNote !== 'local-hub').map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}{p.id === 'gemini' ? ' (Chrome)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Windows-Style Draggable Vertical Divider */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize file list and preview inspector"
              title="Drag to resize · Double-click to reset"
              className={`vault-splitter ${resizing ? 'dragging' : ''}`}
              onPointerDown={onSplitterDown}
              onPointerMove={onSplitterMove}
              onPointerUp={onSplitterUp}
              onPointerCancel={onSplitterUp}
              onDoubleClick={() => setListWidthPx(290)}
            >
              <span className="vault-splitter-line" />
            </div>

            {/* Column 3: Inline Right Inspector & Zoomable Live Preview */}
            <aside className="vault-inspector">
              {!selectedFile ? (
                <div className="vault-empty-msg">
                  Select a file on the left to preview, zoom, tag, or paste into an AI.
                </div>
              ) : (
                <>
                  <div className="vault-insp-head">
                    <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                      <div className="vault-insp-title" title={selectedFile.originalName}>
                        {selectedFile.originalName}
                      </div>
                      <div className="vault-meta">
                        {formatFileSize(selectedFile.sizeBytes)} · {new Date(selectedFile.createdAt).toLocaleString()}
                      </div>
                    </div>

                    {/* Zoom Controls (Images, PDFs, Text/Code) */}
                    {preview && preview.kind !== 'binary' && (
                      <div className="vault-zoom-pill" title="Zoom preview (or Ctrl + Scroll Wheel)">
                        <button type="button" onClick={() => stepZoom(-20)} title="Zoom out">−</button>
                        <button
                          type="button"
                          className="vault-zoom-val"
                          onClick={() => setZoom(100)}
                          title="Reset zoom to 100%"
                        >
                          {zoom}%
                        </button>
                        <button type="button" onClick={() => stepZoom(20)} title="Zoom in">+</button>
                      </div>
                    )}
                  </div>

                  <div className="vault-preview-stage" onWheel={onPreviewWheel}>
                    {previewLoading ? (
                      <div className="vault-empty-msg">Loading preview…</div>
                    ) : preview?.kind === 'image' && preview.dataUrl ? (
                      <div className="vault-preview-scroll">
                        <img
                          src={preview.dataUrl}
                          alt={selectedFile.originalName}
                          className="vault-preview-img"
                          style={{ width: `${zoom}%`, maxWidth: 'none' }}
                        />
                      </div>
                    ) : preview?.kind === 'pdf' && preview.fileUrl ? (
                      <iframe
                        key={`${selectedFile.id}-${zoom}`}
                        title={selectedFile.originalName}
                        src={`${preview.fileUrl}#toolbar=0&navpanes=0&zoom=${zoom}`}
                        className="vault-preview-pdf"
                      />
                    ) : preview?.kind === 'text' && preview.text !== undefined ? (
                      <div
                        className="vault-preview-code"
                        style={{ fontSize: `${Math.max(8, Math.round((12 * zoom) / 100))}px` }}
                      >
                        {preview.text.split(/\r?\n/).map((line, i) => (
                          <div key={i} className="vault-code-line">
                            <span className="vault-code-ln">{i + 1}</span>
                            <span className="vault-code-txt">{line || ' '}</span>
                          </div>
                        ))}
                        {preview.truncated && (
                          <div className="vault-meta" style={{ padding: '8px 6px' }}>
                            Preview truncated to first 256 KB — Paste Text copies up to 2 MB.
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="vault-empty-msg" style={{ gap: 10 }}>
                        <span className={`vault-badge cat-${selectedFile.category}`} style={{ height: 38, minWidth: 58, fontSize: 12 }}>
                          {(selectedFile.ext.replace(/^\./, '') || 'FILE').toUpperCase()}
                        </span>
                        <div style={{ fontWeight: 600, color: 'var(--text)' }}>{selectedFile.originalName}</div>
                        <div>Binary preview unavailable in-app ({formatFileSize(selectedFile.sizeBytes)}).</div>
                        <button
                          type="button"
                          className="ov-btn"
                          onClick={() => window.forAll.openVaultFileExternal(selectedFile.id)}
                        >
                          Open Externally
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Tags inline */}
                  <div className="vault-tags-row">
                    {editingTags ? (
                      <>
                        <input
                          autoFocus
                          className="ov-input"
                          style={{ height: 26, fontSize: 11.5 }}
                          placeholder="Tags (e.g. spec, resume, bug)"
                          value={tagDraft}
                          onChange={(e) => setTagDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              window.forAll.updateVaultFileTags(selectedFile.id, tagDraft);
                              setEditingTags(false);
                            } else if (e.key === 'Escape') {
                              setEditingTags(false);
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="ov-btn primary"
                          style={{ height: 26, padding: '0 9px', fontSize: 11 }}
                          onClick={() => {
                            window.forAll.updateVaultFileTags(selectedFile.id, tagDraft);
                            setEditingTags(false);
                          }}
                        >
                          Save
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="vault-meta" style={{ flex: '1 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          Tags: {selectedFile.tags || 'none'}
                        </span>
                        <button
                          type="button"
                          className="ov-btn"
                          style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                          onClick={() => {
                            setTagDraft(selectedFile.tags || '');
                            setEditingTags(true);
                          }}
                        >
                          Edit Tags
                        </button>
                      </>
                    )}
                  </div>

                  {/* Action Footer */}
                  <div className="vault-insp-actions">
                    <button
                      type="button"
                      className="ov-btn primary"
                      style={{ height: 28, padding: '0 10px', fontSize: 11.5 }}
                      onClick={() => window.forAll.pasteVaultFile(selectedFile.id, 'file', targetAi)}
                    >
                      {selectedFile.category === 'image' ? 'Paste Image' : 'Paste File'}
                    </button>
                    {canPasteText && (
                      <button
                        type="button"
                        className="ov-btn"
                        style={{ height: 28, padding: '0 9px', fontSize: 11.5 }}
                        onClick={() => window.forAll.pasteVaultFile(selectedFile.id, 'text', targetAi)}
                      >
                        Paste Text
                      </button>
                    )}
                    <button
                      type="button"
                      className="ov-btn"
                      style={{ height: 28, padding: '0 8px', fontSize: 11.5 }}
                      onClick={() => window.forAll.revealVaultFile(selectedFile.id)}
                    >
                      Reveal
                    </button>
                    <button
                      type="button"
                      className="ov-btn"
                      style={{ height: 28, padding: '0 8px', fontSize: 11.5 }}
                      onClick={() => window.forAll.copyVaultFilePath(selectedFile.id)}
                    >
                      Path
                    </button>
                    <button
                      type="button"
                      className="ov-btn"
                      style={{ height: 28, padding: '0 8px', fontSize: 11.5 }}
                      onClick={() => window.forAll.openVaultFileExternal(selectedFile.id)}
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      className="ov-btn danger"
                      style={{ height: 28, padding: '0 8px', fontSize: 11.5, marginLeft: 'auto' }}
                      onClick={() => window.forAll.deleteVaultFile(selectedFile.id)}
                    >
                      Delete
                    </button>
                  </div>
                </>
              )}
            </aside>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ── Step 4 Preview 3: Sliding Icon Capsule (+ Quick Theme Switcher) ── */
const OverflowCapsuleOverlay: React.FC<{ state: AppState }> = ({ state }) => {
  const [showThemes, setShowThemes] = useState(state.overlay.capsuleTab === 'themes');

  useEffect(() => {
    setShowThemes(state.overlay.capsuleTab === 'themes');
  }, [state.overlay.capsuleTab]);

  const pinnedIds = (state.settings.toolbarPinnedIds?.length
    ? state.settings.toolbarPinnedIds
    : [...DEFAULT_TOOLBAR_PINNED_IDS]
  ).filter((id): id is ToolbarToolId =>
    (ALL_TOOLBAR_TOOL_IDS as readonly string[]).includes(id)
  );

  const overflowIds = (ALL_TOOLBAR_TOOL_IDS as readonly ToolbarToolId[]).filter(
    (id) => !pinnedIds.includes(id)
  );

  const focusedInst = state.instances.find((i) => i.id === state.focusedInstanceId);

  const togglePin = (toolId: ToolbarToolId) => {
    const next = pinnedIds.includes(toolId)
      ? pinnedIds.filter((x) => x !== toolId)
      : [...pinnedIds, toolId];
    window.forAll.updateSettings({ toolbarPinnedIds: next });
  };

  const renderToolIcon = (id: ToolbarToolId) => {
    switch (id) {
      case 'optimizer': return <IconSparkle size={16} />;
      case 'scratchpad': return <IconNote size={16} />;
      case 'history': return <IconHistory size={16} />;
      case 'prompts': return <IconBook size={16} />;
      case 'snip': return <IconScissors size={16} />;
      case 'vault': return <IconVault size={16} />;
      case 'commandPalette': return <IconCommand size={16} />;
      case 'quickTheme': return <IconQuickTheme size={16} />;
      case 'miniCompanion': return <IconMiniCompanion size={16} />;
    }
  };

  const runTool = (id: ToolbarToolId) => {
    switch (id) {
      case 'optimizer': window.forAll.openOverlay({ mode: 'optimizer' }); return;
      case 'scratchpad': window.forAll.openOverlay({ mode: 'scratchpad' }); return;
      case 'history': window.forAll.openOverlay({ mode: 'history' }); return;
      case 'prompts': window.forAll.openOverlay({ mode: 'prompts' }); return;
      case 'snip':
        window.forAll.closeOverlay();
        window.forAll.startSnip();
        return;
      case 'vault':
        window.forAll.openOverlay({ mode: 'vault' });
        return;
      case 'commandPalette': window.forAll.openOverlay({ mode: 'command-palette' }); return;
      case 'quickTheme': setShowThemes((v) => !v); return;
      case 'miniCompanion':
        window.forAll.closeOverlay();
        window.forAll.toggleMiniMode();
        return;
    }
  };

  const rightPx = Math.max(8, state.overlay.anchorRight ?? 40);
  const topPx = Math.max(40, state.overlay.anchorTop ?? (state.tabBarCollapsed ? 44 : 84));
  const effectiveMode: 'light' | 'dark' =
    state.settings.themeAppearance === 'light'
      ? 'light'
      : state.settings.themeAppearance === 'dark'
        ? 'dark'
        : state.systemPrefersDark
          ? 'dark'
          : 'light';

  return (
    <div className="capsule-backdrop" onClick={() => window.forAll.closeOverlay()}>
      <div
        className="capsule-dock"
        style={{ right: rightPx, top: topPx }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="capsule-rail" role="toolbar" aria-label="More Tools">
          {overflowIds.length === 0 ? (
            <span style={{ fontSize: 11.5, color: 'var(--text-muted)', padding: '0 8px' }}>
              All tools pinned
            </span>
          ) : (
            overflowIds.map((id) => {
              const meta = TOOLBAR_TOOL_META[id];
              const hotkey = meta.hotkeyKey ? state.settings.hotkeys[meta.hotkeyKey] : '';
              const active =
                (id === 'quickTheme' && showThemes) ||
                (id === 'miniCompanion' && state.miniMode);
              return (
                <button
                  key={id}
                  type="button"
                  className={`capsule-tool-btn ${active ? 'active' : ''}`}
                  title={`${meta.label}${hotkey ? ` (${hotkey})` : ''} — Right-click to pin to toolbar`}
                  onClick={() => runTool(id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    togglePin(id);
                  }}
                >
                  {renderToolIcon(id)}
                  <span className="capsule-tooltip">
                    {meta.short}{hotkey ? ` · ${hotkey}` : ''}
                  </span>
                </button>
              );
            })
          )}
          {focusedInst && (
            <>
              <span className="capsule-sep" />
              <button
                type="button"
                className={`capsule-tool-btn ${focusedInst.darkCss ? 'active' : ''}`}
                title={focusedInst.darkCss ? `Disable Dark CSS on ${focusedInst.name}` : `Force Dark CSS on ${focusedInst.name}`}
                onClick={() => {
                  window.forAll.toggleDarkCss(focusedInst.id);
                  window.forAll.closeOverlay();
                }}
              >
                <IconDarkCss size={15} />
                <span className="capsule-tooltip">Dark CSS</span>
              </button>
            </>
          )}
        </div>

        {showThemes && (
          <div className="quick-theme-card">
            <div className="ov-row" style={{ justifyContent: 'space-between' }}>
              <span style={{ fontSize: 11.5, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <IconPalette size={13} /> Quick Theme Switcher
              </span>
              <div className="ov-row" style={{ gap: 4 }}>
                {(['system', 'light', 'dark'] as ThemeAppearance[]).map((ap) => (
                  <button
                    key={ap}
                    type="button"
                    className={`cat-pill ${state.settings.themeAppearance === ap ? 'active' : ''}`}
                    style={{ height: 22, padding: '0 8px', fontSize: 10.5 }}
                    onClick={() => window.forAll.updateSettings({ themeAppearance: ap })}
                  >
                    {ap === 'system' ? 'Auto' : ap === 'light' ? 'Light' : 'Dark'}
                  </button>
                ))}
              </div>
            </div>
            <div className="qt-swatch-grid">
              {THEMES.map((t) => {
                const p = effectiveMode === 'dark' ? t.dark : t.light;
                const active = state.settings.theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`qt-swatch-btn ${active ? 'active' : ''}`}
                    onClick={() => window.forAll.updateSettings({ theme: t.id })}
                  >
                    <span className="qt-dot" style={{ background: p.accent }} />
                    {t.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const DragShield: React.FC<{ cursor: string }> = ({ cursor }) => {
  const lastSentRef = useRef(0);

  useEffect(() => {
    const finish = () => window.forAll.finishDividerDrag();
    window.addEventListener('mouseup', finish);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    return () => {
      window.removeEventListener('mouseup', finish);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
    };
  }, []);

  return (
    <div
      className="drag-shield"
      style={{ cursor }}
      onPointerDown={(e) => {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }}
      onPointerMove={(e) => {
        const now = performance.now();
        if (now - lastSentRef.current < 16) return;
        lastSentRef.current = now;
        window.forAll.moveDividerDrag(e.clientX, e.clientY);
      }}
      onPointerUp={() => window.forAll.finishDividerDrag()}
      onMouseUp={() => window.forAll.finishDividerDrag()}
      onPointerCancel={() => window.forAll.finishDividerDrag()}
    />
  );
};

const Toggle: React.FC<{ on: boolean; onToggle: () => void; label?: string }> = ({
  on,
  onToggle,
  label,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    className={`toggle-switch ${on ? 'on' : ''}`}
    onClick={onToggle}
  >
    <span className="toggle-knob" />
  </button>
);

/* ── 1. Token & Quality Prompt Optimizer (Zero API!) ── */
const OptimizerModal: React.FC<{ state: AppState }> = ({ state }) => {
  const [rawInput, setRawInput] = useState(state.overlay.initialText || '');
  const [mode, setMode] = useState<OptimizerMode>(state.settings.optimizerMode || 'quality');
  const [providerId, setProviderId] = useState(state.settings.optimizerProviderId || 'claude');
  const [editedOutput, setEditedOutput] = useState('');
  const [touchedOutput, setTouchedOutput] = useState(false);

  const localResult = useMemo(
    () => optimizePromptLocally(rawInput, mode, state.settings.optimizerCustomRule),
    [rawInput, mode, state.settings.optimizerCustomRule]
  );

  useEffect(() => {
    if (!touchedOutput) {
      setEditedOutput(localResult.optimized);
    }
  }, [localResult.optimized, touchedOutput]);

  const selectedProvider =
    DEFAULT_PROVIDERS.find((p) => p.id === providerId) || DEFAULT_PROVIDERS[1];

  const emailFriendlyProviders = DEFAULT_PROVIDERS.filter(
    (p) => p.id !== 'gemini' && p.authNote !== 'local-hub'
  );

  return (
    <div className="ov-backdrop" onClick={() => window.forAll.closeOverlay()}>
      <div className="ov-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ov-head">
          <div className="ov-title">
            <IconSparkle size={16} /> Token & Quality Prompt Optimizer
          </div>
          <div className="ov-row">
            <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Optimizer AI:</span>
            <select
              className="ov-select"
              value={providerId}
              onChange={(e) => {
                setProviderId(e.target.value);
                window.forAll.updateSettings({ optimizerProviderId: e.target.value });
              }}
            >
              {emailFriendlyProviders.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              <option value="gemini">Gemini (Chrome fallback)</option>
            </select>
            <button className="ov-close" onClick={() => window.forAll.closeOverlay()}>
              <IconClose />
            </button>
          </div>
        </div>

        <div className="ov-body">
          <div className="cat-pills">
            {OPTIMIZER_MODES.map((m) => (
              <button
                key={m.id}
                className={`cat-pill ${mode === m.id ? 'active' : ''}`}
                title={m.tagline}
                onClick={() => {
                  setMode(m.id);
                  setTouchedOutput(false);
                  window.forAll.updateSettings({ optimizerMode: m.id });
                }}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div>
            <div className="ov-section-label">1. Type Your Command in Plain Language</div>
            <textarea
              className="ov-textarea"
              placeholder="Example: hey bro can you please fix the bug in my electron app where the screenshot toast message hides behind claude and make it clean and fast thanks"
              value={rawInput}
              onChange={(e) => {
                setRawInput(e.target.value);
                setTouchedOutput(false);
              }}
            />
          </div>

          <div>
            <div className="ov-row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <div className="ov-section-label" style={{ marginBottom: 0 }}>
                2. Instant Local Optimized Prompt (Zero API)
              </div>
              {rawInput.trim() && (
                <div className="opt-stats">
                  <span className="stat-chip">Raw: ~{localResult.rawTokens} tok</span>
                  <span className={`stat-chip ${localResult.savingsPct > 0 ? 'good' : ''}`}>
                    Optimized: ~{localResult.optimizedTokens} tok
                    {localResult.savingsPct !== 0
                      ? ` (${localResult.savingsPct > 0 ? '-' : '+'}${Math.abs(localResult.savingsPct)}%)`
                      : ''}
                  </span>
                  <span className="stat-chip">Intent: {localResult.intent}</span>
                </div>
              )}
            </div>
            <textarea
              className="ov-textarea"
              style={{ minHeight: 112 }}
              placeholder="Your structured, filler-free prompt appears here instantly..."
              value={editedOutput}
              onChange={(e) => {
                setEditedOutput(e.target.value);
                setTouchedOutput(true);
              }}
            />
            {localResult.notes.length > 0 && (
              <div style={{ marginTop: 6, fontSize: 11.5, color: 'var(--text-muted)' }}>
                {localResult.notes.join(' · ')}
              </div>
            )}
          </div>

          <div className="ov-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <button
              className="ov-btn"
              disabled={!rawInput.trim()}
              title={`Pastes a quality-first meta-prompt into your logged-in ${selectedProvider.name} tab (no API)`}
              onClick={() => {
                const meta = buildOptimizerMetaPrompt(
                  rawInput,
                  mode,
                  state.settings.optimizerCustomRule
                );
                window.forAll.sendToOptimizerAi(meta, providerId);
              }}
            >
              <IconSparkle size={13} /> Refine with {selectedProvider.name} (Best Quality)
            </button>

            <div className="ov-row">
              <button
                className="ov-btn"
                disabled={!editedOutput.trim()}
                onClick={() => window.forAll.copyPrompt(editedOutput)}
              >
                Copy Optimized
              </button>
              <button
                className="ov-btn primary"
                disabled={!editedOutput.trim()}
                onClick={() => window.forAll.pastePromptToActive(editedOutput)}
              >
                Paste into Active Pane
              </button>
            </div>
          </div>

          <div className="info-callout">
            <strong>Zero-API Workflow:</strong> Edit the instant local prompt above and paste straight into any AI, <em>or</em> click <strong>Refine with {selectedProvider.name}</strong> to paste a quality-first rewriting prompt into your real logged-in {selectedProvider.name} tab so it crafts the leanest, highest-quality prompt for you.
          </div>
        </div>
      </div>
    </div>
  );
};

const LocalAgentsPanel: React.FC<{ closeOnOpen?: boolean }> = ({ closeOnOpen = false }) => {
  const [tools, setTools] = useState<LocalToolsStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = () => {
    window.forAll.getLocalToolsStatus().then(setTools).catch(() => {});
  };

  useEffect(() => {
    refresh();
  }, []);

  if (!tools) return null;

  const copyCmd = (cmd: string) => {
    window.forAll.copyPrompt(cmd);
  };
  const isWindows = /Win/i.test(navigator.userAgent);
  const agyInstallCmd = isWindows
    ? 'irm https://antigravity.google/cli/install.ps1 | iex'
    : '(command -v curl >/dev/null 2>&1 && curl -fsSL https://antigravity.google/cli/install.sh || wget -qO- https://antigravity.google/cli/install.sh) | bash';

  return (
    <div className="provider-grid">
      <div className="provider-card">
        <div className="provider-card-top">
          <span className="provider-avatar has-logo">
            <img src={getProviderLogo('antigravity-ide')} alt="" />
          </span>
          <span className="provider-name">Antigravity IDE</span>
        </div>
        <div className="provider-desc">
          {tools.antigravityIdePath ? 'Installed on this system' : 'Not detected locally'}
        </div>
        <div className="ov-row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
          {tools.antigravityIdePath ? (
            <>
              <button
                className="ov-btn primary"
                style={{ height: 25, padding: '0 8px', fontSize: 11 }}
                onClick={async () => {
                  await window.forAll.launchAntigravityIde(false);
                  if (closeOnOpen) window.forAll.closeOverlay();
                }}
              >
                Launch
              </button>
              <button
                className="ov-btn"
                style={{ height: 25, padding: '0 8px', fontSize: 11 }}
                onClick={async () => {
                  const res = await window.forAll.launchAntigravityIde(true);
                  if (res.ok && closeOnOpen) window.forAll.closeOverlay();
                }}
              >
                Open Folder
              </button>
            </>
          ) : (
            <button
              className="ov-btn"
              style={{ height: 25, padding: '0 8px', fontSize: 11 }}
              onClick={() => window.forAll.openInSystemBrowser('https://antigravity.google/')}
            >
              Get Antigravity
            </button>
          )}
        </div>
      </div>

      <div className="provider-card">
        <div className="provider-card-top">
          <span className="provider-avatar has-logo">
            <img src={getProviderLogo('antigravity-hub')} alt="" />
          </span>
          <span className="provider-name">Antigravity Hub</span>
        </div>
        <div className="provider-desc">
          {tools.antigravityHubRunning
            ? 'Running on localhost:4400'
            : tools.antigravityCliPath
              ? 'agy CLI ready (embeds web UI)'
              : 'Requires agy CLI (--hub)'}
        </div>
        <div className="ov-row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
          {tools.antigravityHubRunning || tools.antigravityCliPath ? (
            <>
              <button
                className="ov-btn primary"
                disabled={busy === 'hub'}
                style={{ height: 25, padding: '0 8px', fontSize: 11 }}
                onClick={async () => {
                  setBusy('hub');
                  const res = await window.forAll.startAntigravityHub({ openTab: true });
                  setBusy(null);
                  refresh();
                  if (res.ok && closeOnOpen) window.forAll.closeOverlay();
                }}
              >
                {busy === 'hub' ? 'Starting...' : tools.antigravityHubRunning ? 'Open Tab' : 'Start & Open'}
              </button>
              {tools.hubManagedByApp && (
                <button
                  className="ov-btn danger"
                  style={{ height: 25, padding: '0 8px', fontSize: 11 }}
                  onClick={async () => {
                    await window.forAll.stopAntigravityHub();
                    refresh();
                  }}
                >
                  Stop
                </button>
              )}
              {!tools.antigravityHubRunning && tools.antigravityCliPath && (
                <button
                  className="ov-btn"
                  disabled={busy === 'hub'}
                  style={{ height: 25, padding: '0 8px', fontSize: 11 }}
                  onClick={async () => {
                    setBusy('hub');
                    const res = await window.forAll.startAntigravityHub({ chooseFolder: true, openTab: true });
                    setBusy(null);
                    refresh();
                    if (res.ok && closeOnOpen) window.forAll.closeOverlay();
                  }}
                >
                  Folder…
                </button>
              )}
            </>
          ) : (
            <button
              className="ov-btn"
              style={{ height: 25, padding: '0 8px', fontSize: 11 }}
              onClick={() => copyCmd(agyInstallCmd)}
            >
              Copy agy Install
            </button>
          )}
        </div>
      </div>

      <div className="provider-card">
        <div className="provider-card-top">
          <span className="provider-avatar has-logo">
            <img src={getProviderLogo('codex-cli')} alt="" />
          </span>
          <span className="provider-name">Codex CLI</span>
        </div>
        <div className="provider-desc">
          {tools.codexCliPath ? 'codex CLI ready (terminal)' : 'Not installed (use Codex web tab or CLI)'}
        </div>
        <div className="ov-row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
          {tools.codexCliPath ? (
            <>
              <button
                className="ov-btn primary"
                style={{ height: 25, padding: '0 8px', fontSize: 11 }}
                onClick={async () => {
                  const res = await window.forAll.launchCodexCli(false);
                  if (res.ok && closeOnOpen) window.forAll.closeOverlay();
                }}
              >
                Open Terminal
              </button>
              <button
                className="ov-btn"
                style={{ height: 25, padding: '0 8px', fontSize: 11 }}
                onClick={async () => {
                  const res = await window.forAll.launchCodexCli(true);
                  if (res.ok && closeOnOpen) window.forAll.closeOverlay();
                }}
              >
                Folder…
              </button>
            </>
          ) : (
            <>
              <button
                className="ov-btn"
                style={{ height: 25, padding: '0 8px', fontSize: 11 }}
                onClick={() => copyCmd('npm install -g @openai/codex')}
              >
                Copy CLI Install
              </button>
              <button
                className="ov-btn primary"
                style={{ height: 25, padding: '0 8px', fontSize: 11 }}
                onClick={() => {
                  window.forAll.createAiTab('codex');
                  if (closeOnOpen) window.forAll.closeOverlay();
                }}
              >
                Web Tab
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

/* ── 2. New AI Tab & Workspace Launcher ── */
const LauncherModal: React.FC<{ state: AppState }> = ({ state }) => {
  const [urlInput, setUrlInput] = useState('');
  const [newAcctMode, setNewAcctMode] = useState(false);

  const openUrl = () => {
    let clean = urlInput.trim();
    if (!clean) return;
    if (!/^https?:\/\//i.test(clean)) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(clean) && !/^localhost:\d+/i.test(clean)) {
        return;
      }
      clean = clean.includes('.') || /^localhost(:\d+)?(\/|$)/i.test(clean)
        ? `https://${clean}`
        : `https://duckduckgo.com/?q=${encodeURIComponent(clean)}`;
    }
    window.forAll.createWebTab(clean);
    window.forAll.closeOverlay();
  };

  return (
    <div className="ov-backdrop" onClick={() => window.forAll.closeOverlay()}>
      <div className="ov-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ov-head">
          <div className="ov-title">
            <IconForAll size={16} /> New AI Tab or Split Workspace
          </div>
          <div className="ov-row">
            <label style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={newAcctMode}
                onChange={(e) => setNewAcctMode(e.target.checked)}
              />
              Separate account session
            </label>
            <button className="ov-close" onClick={() => window.forAll.closeOverlay()}>
              <IconClose />
            </button>
          </div>
        </div>

        <div className="ov-body">
          <form
            className="ov-row"
            onSubmit={(e) => {
              e.preventDefault();
              openUrl();
            }}
          >
            <input
              className="ov-input"
              placeholder="Open any website URL or search inside For All..."
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
            />
            <button type="submit" className="ov-btn primary">
              Open Tab
            </button>
          </form>

          <div>
            <div className="ov-section-label">Start a Split Workspace</div>
            <div className="preset-row">
              {(
                [
                  ['dual', 'Dual Tile (2)'],
                  ['triple-cols', 'Triple (3 Columns)'],
                  ['triple-main-right', 'Triple (Main + 2)'],
                  ['quad', 'Quad (2×2)'],
                ] as Array<[LayoutMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  className="ov-btn"
                  onClick={() => {
                    window.forAll.createWorkspace({ layout: mode });
                    window.forAll.closeOverlay();
                  }}
                >
                  <IconLayout mode={mode} size={14} /> {label}
                </button>
              ))}
            </div>
          </div>

          {state.presets.length > 0 && (
            <div>
              <div className="ov-section-label">Saved Workspace Presets</div>
              <div className="preset-row">
                {state.presets.map((preset) => (
                  <button
                    key={preset.id}
                    className="ov-btn"
                    onClick={() => {
                      window.forAll.createWorkspace({ presetId: preset.id });
                      window.forAll.closeOverlay();
                    }}
                  >
                    <IconLayout mode={preset.layout} size={13} /> {preset.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="ov-section-label">Local Coding Agents (Antigravity &amp; Codex)</div>
            <LocalAgentsPanel closeOnOpen />
          </div>

          <div>
            <div className="ov-section-label">AI Websites (Persistent Sessions · Zero APIs)</div>
            <div className="provider-grid">
              {DEFAULT_PROVIDERS.filter((p) => p.authNote !== 'local-hub').map((p) => {
                const logo = getProviderLogo(p.id);
                return (
                  <button
                    key={p.id}
                    className="provider-card"
                    onClick={() => {
                      window.forAll.createAiTab(p.id, {
                        separateAccount: newAcctMode,
                        accountLabel: newAcctMode ? `Account ${Date.now().toString().slice(-3)}` : undefined,
                      });
                      window.forAll.closeOverlay();
                    }}
                  >
                    <div className="provider-card-top">
                      <span
                        className={`provider-avatar ${logo ? 'has-logo' : ''} ${p.id === 'codex' ? 'has-logo-codex' : ''}`}
                        style={logo ? undefined : { background: p.accent }}
                      >
                        {logo ? <img src={logo} alt="" /> : p.name.slice(0, 1)}
                      </span>
                      <span className="provider-name">{p.name}</span>
                    </div>
                    <div className="provider-desc">{p.tagline}</div>
                    {p.authNote === 'google-blocked' ? (
                      <span className="provider-badge warn">Use Chrome for Google Sign-In</span>
                    ) : p.id === 'duckai' ? (
                      <span className="provider-badge">No login needed (free tier)</span>
                    ) : (
                      <span className="provider-badge">Use Email login (no Google SSO)</span>
                    )}
                  </button>
                );
              })}

              {state.customSites.map((s) => (
                <button
                  key={s.id}
                  className="provider-card"
                  onClick={() => {
                    window.forAll.createAiTab(s.id);
                    window.forAll.closeOverlay();
                  }}
                >
                  <div className="provider-card-top">
                    <span className="provider-avatar" style={{ background: s.accent }}>
                      {s.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="provider-name">{s.name}</span>
                  </div>
                  <div className="provider-desc">{s.url}</div>
                  <span className="provider-badge">Custom Site</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ── 3. Command Palette ── */
const CommandPaletteModal: React.FC<{ state: AppState }> = ({ state }) => {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const items = useMemo(() => {
    const list: Array<{ id: string; label: string; meta: string; run: () => void }> = [];

    for (const tab of state.topTabs) {
      if (tab.kind === 'single') {
        const inst = state.instances.find((i) => i.id === tab.instanceId);
        if (inst) {
          list.push({
            id: `tab-${tab.id}`,
            label: `Switch to ${inst.lastTitle || inst.name}`,
            meta: inst.hibernated ? 'Tab · Hibernated' : 'Tab',
            run: () => window.forAll.activateTopTab(tab.id),
          });
        }
      } else {
        list.push({
          id: `ws-${tab.id}`,
          label: `Workspace: ${tab.name}`,
          meta: tab.layout,
          run: () => window.forAll.activateTopTab(tab.id),
        });
      }
    }

    list.push(
      { id: 'act-opt', label: 'Open Token & Quality Prompt Optimizer', meta: state.settings.hotkeys.promptOptimizer, run: () => window.forAll.openOverlay({ mode: 'optimizer' }) },
      { id: 'act-scratch', label: 'Open Cross-AI Scratchpad / Answer Collector', meta: state.settings.hotkeys.scratchpad, run: () => window.forAll.openOverlay({ mode: 'scratchpad' }) },
      { id: 'act-hist', label: 'Open Clip & Snip History', meta: state.settings.hotkeys.history, run: () => window.forAll.openOverlay({ mode: 'history' }) },
      { id: 'act-snip', label: 'Snip Screen Region (with annotations)', meta: state.settings.hotkeys.snip, run: () => window.forAll.startSnip() },
      { id: 'act-vault', label: `Open File Container (${state.vaultFiles?.length || 0} files)`, meta: 'Files', run: () => window.forAll.openOverlay({ mode: 'vault' }) },
      { id: 'act-prompts', label: 'Open Prompt Library', meta: state.settings.hotkeys.prompts, run: () => window.forAll.openOverlay({ mode: 'prompts' }) },
      { id: 'mode-single', label: 'Switch to Individual Tab Mode', meta: state.settings.hotkeys.modeSingle, run: () => window.forAll.switchModeQuick('single') },
      { id: 'mode-dual', label: 'Open Dual Tile Split (2 panes)', meta: state.settings.hotkeys.modeDual, run: () => window.forAll.switchModeQuick('dual') },
      { id: 'mode-tcol', label: 'Open Triple Tile (3 Columns)', meta: state.settings.hotkeys.modeTriple, run: () => window.forAll.switchModeQuick('triple-cols') },
      { id: 'mode-tmain', label: 'Open Triple Tile (Main + 2 Stacked)', meta: 'Layout', run: () => window.forAll.switchModeQuick('triple-main-right') },
      { id: 'mode-quad', label: 'Open Quad Tile Split (2×2)', meta: state.settings.hotkeys.modeQuad, run: () => window.forAll.switchModeQuick('quad') },
      { id: 'act-tabbar', label: state.tabBarCollapsed ? 'Show Upper Tab Bar' : 'Hide Upper Tab Bar', meta: 'Layout', run: () => window.forAll.toggleTabBar() },
      { id: 'act-lowend', label: `${state.settings.lowEndMode ? 'Disable' : 'Enable'} Low-End PC Optimization Mode`, meta: 'Performance', run: () => window.forAll.updateSettings({ lowEndMode: !state.settings.lowEndMode }) },
      { id: 'act-anim', label: `${state.settings.animations ? 'Disable' : 'Enable'} Fluid Animations`, meta: 'Performance', run: () => window.forAll.updateSettings({ animations: !state.settings.animations }) },
      { id: 'act-mini', label: `${state.miniMode ? 'Exit' : 'Enter'} Mini Companion Window (Always on Top)`, meta: 'Window', run: () => window.forAll.toggleMiniMode() },
      { id: 'act-syncscroll', label: `${state.syncScrollActive ? 'Disable' : 'Enable'} Sync Scroll Across Split Panes`, meta: 'Layout', run: () => window.forAll.toggleSyncScroll() },
      { id: 'act-darkcss', label: 'Toggle Custom Dark CSS on Focused Pane', meta: 'Appearance', run: () => state.focusedInstanceId && window.forAll.toggleDarkCss(state.focusedInstanceId) },
      { id: 'act-qtheme', label: 'Open Quick Theme Switcher', meta: 'Appearance', run: () => window.forAll.openOverlay({ mode: 'overflow-capsule', capsuleTab: 'themes', anchorRight: 40, anchorTop: state.tabBarCollapsed ? 44 : 84 }) },
      { id: 'act-updates', label: `Check for OTA Updates (v${state.update?.currentVersion || ''})`, meta: 'Updates', run: () => window.forAll.openOverlay({ mode: 'settings', settingsTab: 'updates' }) },
      { id: 'act-exp-md', label: 'Export Scratchpad as Markdown (.md)', meta: 'Scratchpad', run: () => window.forAll.exportScratchpadMarkdown() },
      { id: 'act-backup', label: 'Run Local Backup Now', meta: 'Backup', run: () => window.forAll.runLocalBackupNow() },
      { id: 'act-hib', label: 'Hibernate Background Tabs (Free RAM)', meta: `${state.memory.totalAppMb} MB`, run: () => window.forAll.hibernateHiddenInstances() },
      { id: 'act-ide', label: 'Launch Antigravity IDE', meta: 'Local Tool', run: () => window.forAll.launchAntigravityIde(false) },
      { id: 'act-ide-dir', label: 'Open Folder in Antigravity IDE…', meta: 'Local Tool', run: () => window.forAll.launchAntigravityIde(true) },
      { id: 'act-agy-hub', label: 'Start / Open Antigravity Hub (localhost:4400)', meta: 'Local Hub', run: () => window.forAll.startAntigravityHub({ openTab: true }) },
      { id: 'act-codex-cli', label: 'Open Codex CLI in Terminal', meta: 'Local Tool', run: () => window.forAll.launchCodexCli(false) },
      { id: 'act-settings', label: 'Open Settings, Themes & Hotkeys', meta: 'Preferences', run: () => window.forAll.openOverlay({ mode: 'settings' }) }
    );

    for (const t of THEMES) {
      list.push({
        id: `theme-${t.id}`,
        label: `Theme: ${t.name}`,
        meta: 'Appearance',
        run: () => window.forAll.updateSettings({ theme: t.id }),
      });
    }

    for (const p of DEFAULT_PROVIDERS.filter((x) => x.authNote !== 'local-hub')) {
      list.push({
        id: `new-${p.id}`,
        label: `New Tab: ${p.name}`,
        meta: p.company,
        run: () => window.forAll.createAiTab(p.id),
      });
    }

    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (i) => i.label.toLowerCase().includes(q) || i.meta.toLowerCase().includes(q)
    );
  }, [state, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  const execute = (item: (typeof items)[number]) => {
    if (!['act-prompts', 'act-settings', 'act-snip', 'act-vault', 'act-opt', 'act-scratch', 'act-hist', 'act-qtheme', 'act-updates'].includes(item.id)) {
      window.forAll.closeOverlay();
    }
    item.run();
  };

  return (
    <div className="ov-backdrop" onClick={() => window.forAll.closeOverlay()}>
      <div className="ov-modal narrow" onClick={(e) => e.stopPropagation()}>
        <div className="ov-head">
          <input
            ref={inputRef}
            className="ov-input"
            placeholder="Jump to a tab, theme, optimizer, layout, or action..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => Math.min(items.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && items[activeIdx]) {
                e.preventDefault();
                execute(items[activeIdx]);
              }
            }}
          />
        </div>
        <div className="ov-body" style={{ gap: 4 }}>
          <div className="cmd-list">
            {items.map((item, idx) => (
              <button
                key={item.id}
                className={`cmd-item ${idx === activeIdx ? 'active' : ''}`}
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => execute(item)}
              >
                <span>{item.label}</span>
                <span className="cmd-meta">{item.meta}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ── 4. Prompt Library ── */
const PromptsModal: React.FC<{ state: AppState }> = ({ state }) => {
  const [cat, setCat] = useState<string>('All');
  const [fillText, setFillText] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCat, setNewCat] = useState('Custom');
  const [newTpl, setNewTpl] = useState('');
  const [newVarKey, setNewVarKey] = useState('');
  const [newVarVal, setNewVarVal] = useState('');

  const allPrompts = [...state.customPrompts, ...BUILTIN_PROMPTS];
  const filtered = cat === 'All' ? allPrompts : allPrompts.filter((p) => p.category === cat);
  const promptVars = state.settings.promptVars || {};

  return (
    <div className="ov-backdrop" onClick={() => window.forAll.closeOverlay()}>
      <div className="ov-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ov-head">
          <div className="ov-title">Prompt Library</div>
          <div className="ov-row">
            <button
              className="ov-btn"
              onClick={() => window.forAll.openOverlay({ mode: 'optimizer' })}
            >
              <IconSparkle size={13} /> Prompt Optimizer
            </button>
            <button className="ov-btn" onClick={() => setShowNew((v) => !v)}>
              <IconPlus size={13} /> New Prompt
            </button>
            <button className="ov-close" onClick={() => window.forAll.closeOverlay()}>
              <IconClose />
            </button>
          </div>
        </div>

        <div className="ov-body">
          {showNew && (
            <div className="prompt-card">
              <div className="ov-row">
                <input
                  className="ov-input"
                  placeholder="Title"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                />
                <select className="ov-select" value={newCat} onChange={(e) => setNewCat(e.target.value)}>
                  {PROMPT_CATEGORIES.filter((c) => c !== 'All').map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <textarea
                className="ov-textarea"
                placeholder="Template (use {{input}} as placeholder)..."
                value={newTpl}
                onChange={(e) => setNewTpl(e.target.value)}
              />
              <div className="ov-row" style={{ justifyContent: 'flex-end' }}>
                <button className="ov-btn" onClick={() => setShowNew(false)}>Cancel</button>
                <button
                  className="ov-btn primary"
                  onClick={() => {
                    if (!newTitle.trim() || !newTpl.trim()) return;
                    window.forAll.saveCustomPrompt({
                      title: newTitle.trim(),
                      category: newCat,
                      template: newTpl.trim(),
                      description: 'Saved custom template',
                    });
                    setNewTitle('');
                    setNewTpl('');
                    setShowNew(false);
                  }}
                >
                  Save Prompt
                </button>
              </div>
            </div>
          )}

          <input
            className="ov-input"
            placeholder="Optional text to substitute into {{input}}..."
            value={fillText}
            onChange={(e) => setFillText(e.target.value)}
          />

          <div className="prompt-card" style={{ gap: 8 }}>
            <div className="ov-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 11.5, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)' }}>
                <IconPromptVars size={14} /> Reusable Prompt Variables &amp; /slash Expansion
              </span>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Type <code>/</code> in Broadcast Bar or Scratchpad Notes
              </span>
            </div>
            <div className="var-chip-row">
              {Object.entries(promptVars).map(([k, v]) => (
                <span key={k} className="var-chip">
                  <code>{`{{${k}}}`}</code> = {v}
                  <button
                    type="button"
                    style={{ color: 'var(--text-muted)', fontSize: 12 }}
                    title={`Remove {{${k}}}`}
                    onClick={() => {
                      const next = { ...promptVars };
                      delete next[k];
                      window.forAll.updateSettings({ promptVars: next });
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
              <input
                className="ov-input"
                style={{ width: 92, height: 25, fontSize: 11.5 }}
                placeholder="var name"
                value={newVarKey}
                onChange={(e) => setNewVarKey(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''))}
              />
              <input
                className="ov-input"
                style={{ width: 120, height: 25, fontSize: 11.5 }}
                placeholder="value"
                value={newVarVal}
                onChange={(e) => setNewVarVal(e.target.value)}
              />
              <button
                type="button"
                className="ov-btn"
                style={{ height: 25, padding: '0 8px', fontSize: 11 }}
                onClick={() => {
                  if (!newVarKey.trim() || !newVarVal.trim()) return;
                  window.forAll.updateSettings({
                    promptVars: { ...promptVars, [newVarKey.trim()]: newVarVal.trim() },
                  });
                  setNewVarKey('');
                  setNewVarVal('');
                }}
              >
                + Var
              </button>
            </div>
          </div>

          <div className="cat-pills">
            {PROMPT_CATEGORIES.map((c) => (
              <button
                key={c}
                className={`cat-pill ${cat === c ? 'active' : ''}`}
                onClick={() => setCat(c)}
              >
                {c}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            {filtered.map((p) => {
              const filled = fillPromptTemplate(p.template, fillText, promptVars);
              return (
                <div key={p.id} className="prompt-card">
                  <div className="ov-row" style={{ justifyContent: 'space-between' }}>
                    <strong>{p.title}</strong>
                    <div className="ov-row" style={{ gap: 6 }}>
                      <code style={{ fontSize: 10.5, color: 'var(--accent)', fontFamily: 'var(--font-mono)' }}>
                        /{getSlashSlug(p)}
                      </code>
                      <span className="provider-badge">{p.category}</span>
                    </div>
                  </div>
                  <div className="prompt-card-preview">{p.template}</div>
                  <div className="ov-row" style={{ justifyContent: 'flex-end' }}>
                    {!p.builtin && (
                      <button className="ov-btn danger" onClick={() => window.forAll.deleteCustomPrompt(p.id)}>
                        Delete
                      </button>
                    )}
                    <button className="ov-btn" onClick={() => window.forAll.copyPrompt(filled)}>
                      Copy
                    </button>
                    <button className="ov-btn primary" onClick={() => window.forAll.pastePromptToActive(filled)}>
                      Paste into Active Pane
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ── 5. Slot Picker ── */
const SlotPickerModal: React.FC<{ state: AppState; workspaceId: string; slotIndex: number }> = ({
  state,
  workspaceId,
  slotIndex,
}) => {
  const ws = state.topTabs.find(
    (t): t is WorkspaceTopTab => t.id === workspaceId && t.kind === 'workspace'
  );
  if (!ws) return null;

  return (
    <div className="ov-backdrop center" onClick={() => window.forAll.closeOverlay()}>
      <div className="ov-modal narrow" onClick={(e) => e.stopPropagation()}>
        <div className="ov-head">
          <div className="ov-title">Assign Slot {slotIndex + 1} · {ws.name}</div>
          <button className="ov-close" onClick={() => window.forAll.closeOverlay()}>
            <IconClose />
          </button>
        </div>
        <div className="ov-body">
          <div>
            <div className="ov-section-label">Reuse an Open Instance (Zero Reload)</div>
            <div className="preset-row">
              {state.instances.map((inst) => {
                const alreadyAt = ws.slotInstanceIds.indexOf(inst.id);
                return (
                  <button
                    key={inst.id}
                    className="ov-btn"
                    onClick={() => {
                      if (alreadyAt >= 0 && alreadyAt !== slotIndex) {
                        window.forAll.swapSlots(ws.id, slotIndex, alreadyAt);
                      } else {
                        window.forAll.assignSlot(ws.id, slotIndex, inst.id);
                      }
                      window.forAll.closeOverlay();
                    }}
                  >
                    {(() => {
                      const logo = getProviderLogo(inst.providerId);
                      return (
                        <span
                          className={`provider-avatar ${logo ? 'has-logo' : ''} ${inst.providerId === 'codex' ? 'has-logo-codex' : ''}`}
                          style={{ width: 15, height: 15, fontSize: 9, background: logo ? undefined : inst.accent }}
                        >
                          {logo ? <img src={logo} alt="" /> : inst.name.slice(0, 1)}
                        </span>
                      );
                    })()}
                    {inst.name}
                    {alreadyAt >= 0 && alreadyAt !== slotIndex ? ` (Swap #${alreadyAt + 1})` : ''}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="ov-section-label">Or Open a New AI Directly in This Slot</div>
            <div className="provider-grid">
              {DEFAULT_PROVIDERS.filter((p) => p.authNote !== 'local-hub').map((p) => {
                const logo = getProviderLogo(p.id);
                return (
                  <button
                    key={p.id}
                    className="provider-card"
                    onClick={() => {
                      window.forAll.createAiTab(p.id, {
                        assignWorkspaceSlot: { workspaceId: ws.id, slotIndex },
                      });
                      window.forAll.closeOverlay();
                    }}
                  >
                    <div className="provider-card-top">
                      <span
                        className={`provider-avatar ${logo ? 'has-logo' : ''} ${p.id === 'codex' ? 'has-logo-codex' : ''}`}
                        style={logo ? undefined : { background: p.accent }}
                      >
                        {logo ? <img src={logo} alt="" /> : p.name.slice(0, 1)}
                      </span>
                      <span className="provider-name">{p.name}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ── 6. Mihon/Tachiyomi-style Tabbed Settings Modal ── */
type SettingsTab = 'appearance' | 'performance' | 'hotkeys' | 'optimizer' | 'workspaces' | 'updates';

const SettingsModal: React.FC<{ state: AppState }> = ({ state }) => {
  const osReducedMotion = useSystemReducedMotion();
  const animMode = resolveAnimationsMode(state.settings.animations, state.settings.animationsMode);
  const [tab, setTab] = useState<SettingsTab>(state.overlay.settingsTab || 'appearance');
  const [repoDraft, setRepoDraft] = useState(state.settings.updateRepo || 'Piedusty/For-All');

  useEffect(() => {
    if (state.overlay.settingsTab) setTab(state.overlay.settingsTab);
  }, [state.overlay.settingsTab]);
  const [recordingId, setRecordingId] = useState<HotkeyActionId | null>(null);
  const [hotkeyNotice, setHotkeyNotice] = useState('');
  const [siteName, setSiteName] = useState('');
  const [siteUrl, setSiteUrl] = useState('');
  const [presetName, setPresetName] = useState('');
  const [presetPrompt, setPresetPrompt] = useState('');
  const [renamingPresetId, setRenamingPresetId] = useState<string | null>(null);
  const [renamingPresetVal, setRenamingPresetVal] = useState('');
  const skipPresetBlurRef = useRef(false);

  useEffect(() => {
    window.forAll.setHotkeyRecording(recordingId !== null);
    if (!recordingId) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecordingId(null);
        setHotkeyNotice('');
        return;
      }
      const combo = comboFromParts({
        ctrl: e.ctrlKey || e.metaKey,
        shift: e.shiftKey,
        alt: e.altKey,
        key: e.key,
      });
      if (!combo) return;
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !/^F\d+$/i.test(e.key)) {
        setHotkeyNotice('Include Ctrl, Alt, or use a Function key (F1–F12).');
        return;
      }
      if (/^Ctrl\+(Tab|[1-9])$/i.test(combo)) {
        setHotkeyNotice(`${combo} is reserved for switching tabs.`);
        return;
      }
      const conflict = HOTKEY_ACTIONS.find(
        (a) =>
          a.id !== recordingId &&
          state.settings.hotkeys[a.id]?.toLowerCase() === combo.toLowerCase()
      );
      if (conflict) {
        setHotkeyNotice(`${combo} is already used by "${conflict.label}".`);
        return;
      }
      window.forAll.updateSettings({
        hotkeys: { ...state.settings.hotkeys, [recordingId]: combo },
      });
      setRecordingId(null);
      setHotkeyNotice(`Saved ${combo}`);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.forAll.setHotkeyRecording(false);
    };
  }, [recordingId, state.settings.hotkeys]);

  const activeWs = state.topTabs.find(
    (t): t is WorkspaceTopTab => t.id === state.activeTopTabId && t.kind === 'workspace'
  );

  const effectiveMode: 'light' | 'dark' =
    state.settings.themeAppearance === 'light'
      ? 'light'
      : state.settings.themeAppearance === 'dark'
        ? 'dark'
        : state.systemPrefersDark
          ? 'dark'
          : 'light';

  return (
    <div className="ov-backdrop center" onClick={() => window.forAll.closeOverlay()}>
      <div className="ov-modal settings-shell" onClick={(e) => e.stopPropagation()}>
        <div className="ov-head">
          <div className="ov-title">
            <IconForAll size={16} /> Settings
          </div>
          <button className="ov-close" onClick={() => window.forAll.closeOverlay()}>
            <IconClose />
          </button>
        </div>

        <div className="settings-layout">
          <nav className="settings-nav">
            <button
              className={`settings-nav-btn ${tab === 'appearance' ? 'active' : ''}`}
              onClick={() => setTab('appearance')}
            >
              <IconPalette /> Appearance
            </button>
            <button
              className={`settings-nav-btn ${tab === 'performance' ? 'active' : ''}`}
              onClick={() => setTab('performance')}
            >
              <IconZap /> Performance
            </button>
            <button
              className={`settings-nav-btn ${tab === 'hotkeys' ? 'active' : ''}`}
              onClick={() => setTab('hotkeys')}
            >
              <IconKeyboard /> Hotkeys
            </button>
            <button
              className={`settings-nav-btn ${tab === 'optimizer' ? 'active' : ''}`}
              onClick={() => setTab('optimizer')}
            >
              <IconSparkle /> Prompt Optimizer
            </button>
            <button
              className={`settings-nav-btn ${tab === 'workspaces' ? 'active' : ''}`}
              onClick={() => setTab('workspaces')}
            >
              <IconLayout mode="quad" size={14} /> Workspaces & Sites
            </button>
            <button
              className={`settings-nav-btn ${tab === 'updates' ? 'active' : ''}`}
              onClick={() => setTab('updates')}
            >
              <IconUpdate /> Updates
              {(state.update?.status === 'available' || state.update?.status === 'ready') && (
                <span className="nav-update-badge">New</span>
              )}
            </button>
          </nav>

          <div key={tab} className="settings-pane">
            {tab === 'appearance' && (
              <>
                <div>
                  <div className="settings-heading">Theme</div>
                  <div className="appearance-segment">
                    {(['system', 'light', 'dark'] as ThemeAppearance[]).map((ap) => {
                      const active = state.settings.themeAppearance === ap;
                      const label = ap === 'system' ? 'System' : ap === 'light' ? 'Light' : 'Dark';
                      return (
                        <button
                          key={ap}
                          className={`appearance-seg-btn ${active ? 'active' : ''}`}
                          onClick={() => window.forAll.updateSettings({ themeAppearance: ap })}
                        >
                          {active && <IconCheck size={13} />} {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="theme-carousel-wrap">
                  <div className="theme-carousel">
                    {THEMES.map((t) => {
                      const selected = state.settings.theme === t.id;
                      const p = effectiveMode === 'dark' ? t.dark : t.light;
                      return (
                        <button
                          key={t.id}
                          className={`theme-card-btn ${selected ? 'selected' : ''}`}
                          onClick={() => window.forAll.updateSettings({ theme: t.id })}
                        >
                          <div className="theme-mockup" style={{ background: p.stripBg }}>
                            <div
                              className="theme-mock-top"
                              style={{ background: effectiveMode === 'dark' ? '#d4d4d8' : '#71717a' }}
                            />
                            {selected && (
                              <span
                                className="theme-mock-check"
                                style={{ background: p.accent, color: p.accentInk }}
                              >
                                <IconCheck size={11} />
                              </span>
                            )}
                            <div className="theme-mock-mid" style={{ background: p.surfaceElevated }}>
                              <div className="theme-mock-pill">
                                <span style={{ background: t.swatchA }} />
                                <span style={{ background: t.swatchB }} />
                              </div>
                            </div>
                            <div className="theme-mock-bot" style={{ background: p.surfaceElevated }}>
                              <span className="theme-mock-dot" style={{ background: p.accent }} />
                              <span className="theme-mock-bar" style={{ background: p.textSecondary }} />
                            </div>
                          </div>
                          <span className="theme-card-name">{t.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="setting-row">
                  <div>
                    <div className="setting-title">Fluid Smooth Animations</div>
                    <div className="setting-desc">
                      Smooth spring transitions on tabs, logo hop, modals, toolbars &amp; toasts
                      {osReducedMotion && animMode === 'on' && !state.settings.lowEndMode
                        ? ' · Windows Reduced Motion is active (overridden by Always On)'
                        : osReducedMotion && animMode === 'system'
                          ? ' · Paused because Windows Visual Effects / Reduced Motion is off'
                          : ''}
                    </div>
                  </div>
                  <div className="appearance-segment compact" role="group" aria-label="Animation Mode">
                    {(
                      [
                        ['on', 'Always On'],
                        ['system', 'Follow OS'],
                        ['off', 'Off'],
                      ] as const
                    ).map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        className={`appearance-seg-btn ${animMode === m && !state.settings.lowEndMode ? 'active' : ''}`}
                        onClick={() =>
                          window.forAll.updateSettings({
                            animationsMode: m,
                            animations: m !== 'off',
                            ...(state.settings.lowEndMode && m !== 'off'
                              ? { lowEndMode: false }
                              : {}),
                          })
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="ov-section-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <IconPin size={12} /> Toolbar Tools (Pinned vs Sliding Capsule)
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {(ALL_TOOLBAR_TOOL_IDS as readonly ToolbarToolId[]).map((toolId) => {
                      const pinnedList = state.settings.toolbarPinnedIds?.length
                        ? state.settings.toolbarPinnedIds
                        : [...DEFAULT_TOOLBAR_PINNED_IDS];
                      const isPinned = pinnedList.includes(toolId);
                      const meta = TOOLBAR_TOOL_META[toolId];
                      return (
                        <div key={toolId} className="pin-tool-row">
                          <span style={{ fontSize: 12.5 }}>{meta.label}</span>
                          <button
                            type="button"
                            className={`pin-tool-btn ${isPinned ? 'pinned' : ''}`}
                            onClick={() => {
                              const next = isPinned
                                ? pinnedList.filter((x) => x !== toolId)
                                : [...pinnedList, toolId];
                              window.forAll.updateSettings({ toolbarPinnedIds: next });
                            }}
                          >
                            <IconPin size={11} />
                            {isPinned ? 'Pinned on Bar' : 'In Capsule'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {tab === 'performance' && (
              <>
                <div>
                  <div className="settings-heading">Low-End PC & Real RAM Optimization</div>
                  <div className="setting-row">
                    <div>
                      <div className="setting-title">Low-End PC Optimization Mode</div>
                      <div className="setting-desc">
                        Uses unified single-renderer chrome (zero extra overlay/toast processes), immediately sleeps hidden tabs, purges V8/Blink JS heaps &amp; HTTP/code caches on live views and main process, disables animations, slows RAM polling to 15s, sets auto-hibernate to 3m, and applies stronger Chromium engine limits on relaunch — keeps 100% of features
                      </div>
                    </div>
                    <Toggle
                      label="Low-End PC Optimization Mode"
                      on={state.settings.lowEndMode}
                      onToggle={() =>
                        window.forAll.updateSettings({ lowEndMode: !state.settings.lowEndMode })
                      }
                    />
                  </div>

                  {state.settings.lowEndMode && (
                    <div className="info-callout" style={{ margin: '8px 0' }}>
                      <div>
                        <strong>Active now:</strong> Single-renderer chrome · Live V8/Blink GC &amp; cache purge · Auto-hibernate 3m · Polling 15s · Animations OFF.
                      </div>
                      <div style={{ marginTop: 4 }}>
                        {state.lowEndActiveAtBoot ? (
                          <span>✓ Chromium engine flags active (low-end device mode, V8 heap cap 256 MB, 2-renderer limit, 32 MB disk cache, 1 raster thread, no smooth-scroll).</span>
                        ) : (
                          <span>Relaunch once to activate Chromium low-memory engine flags (V8 256 MB cap, 2-renderer limit, 32 MB cache cap, 1 raster thread).</span>
                        )}
                      </div>
                    </div>
                  )}

                  {!state.settings.lowEndMode && state.lowEndActiveAtBoot && (
                    <div className="info-callout" style={{ margin: '8px 0' }}>
                      Low-end Chromium flags are still active from boot — relaunch to return to normal mode.
                    </div>
                  )}

                  <div className="setting-row">
                    <div>
                      <div className="setting-title">Live Memory Telemetry</div>
                      <div className="setting-desc">
                        Private RAM: <strong>{state.memory.privateTotalMb || state.memory.totalAppMb} MB</strong> · Working set (incl. shared Chromium DLLs): {state.memory.totalAppMb} MB
                      </div>
                    </div>
                    <div className="ov-row">
                      <button
                        className="ov-btn primary"
                        onClick={() => window.forAll.optimizeMemoryNow()}
                      >
                        Optimize RAM Now
                      </button>
                      <Toggle
                        label="Show RAM Pill"
                        on={state.settings.showMemoryPill}
                        onToggle={() =>
                          window.forAll.updateSettings({
                            showMemoryPill: !state.settings.showMemoryPill,
                          })
                        }
                      />
                    </div>
                  </div>

                  <div className="setting-row">
                    <div>
                      <div className="setting-title">Keep Running in System Tray on Close</div>
                      <div className="setting-desc">
                        {state.traySupported
                          ? 'Tucks For All into the tray so your global snip hotkey works anytime (frees hidden overlay renderers)'
                          : 'Unavailable on ChromeOS Flex Crostini (Linux apps have no system tray here — closing quits safely so the window never disappears).'}
                      </div>
                    </div>
                    {state.traySupported ? (
                      <Toggle
                        label="Keep Running in Tray"
                        on={state.settings.minimizeToTray}
                        onToggle={() =>
                          window.forAll.updateSettings({
                            minimizeToTray: !state.settings.minimizeToTray,
                          })
                        }
                      />
                    ) : (
                      <span className="stat-chip">No Tray</span>
                    )}
                  </div>

                  <div className="setting-row">
                    <div>
                      <div className="setting-title">Fluid Smooth Animations</div>
                      <div className="setting-desc">
                        Controls spring transitions, logo hop &amp; tweens
                        {osReducedMotion && animMode === 'on' && !state.settings.lowEndMode
                          ? ' · Overriding Windows Reduced Motion'
                          : osReducedMotion && animMode === 'system'
                            ? ' · Paused by Windows Reduced Motion'
                            : ''}
                      </div>
                    </div>
                    <div className="appearance-segment compact" role="group" aria-label="Animation Mode">
                      {(
                        [
                          ['on', 'Always On'],
                          ['system', 'Follow OS'],
                          ['off', 'Off'],
                        ] as const
                      ).map(([m, label]) => (
                        <button
                          key={m}
                          type="button"
                          className={`appearance-seg-btn ${animMode === m && !state.settings.lowEndMode ? 'active' : ''}`}
                          onClick={() =>
                            window.forAll.updateSettings({
                              animationsMode: m,
                              animations: m !== 'off',
                              ...(state.settings.lowEndMode && m !== 'off'
                                ? { lowEndMode: false }
                                : {}),
                            })
                          }
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="setting-row">
                    <div>
                      <div className="setting-title">Auto-Hibernate Background Tabs</div>
                      <div className="setting-desc">Closes idle off-screen renderers to free RAM</div>
                    </div>
                    <select
                      className="ov-select"
                      value={state.settings.hibernateAfterMinutes}
                      onChange={(e) =>
                        window.forAll.updateSettings({
                          hibernateAfterMinutes: Number(e.target.value),
                        })
                      }
                    >
                      <option value={0}>Off</option>
                      <option value={3}>After 3 minutes</option>
                      <option value={5}>After 5 minutes</option>
                      <option value={10}>After 10 minutes</option>
                      <option value={15}>After 15 minutes</option>
                      <option value={30}>After 30 minutes</option>
                      <option value={60}>After 60 minutes</option>
                    </select>
                  </div>

                  <div style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
                    <div className="setting-title" style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                      <IconHibernateShield size={14} /> Auto-Hibernate Shield (Keep-Awake)
                    </div>
                    <div className="setting-desc" style={{ marginBottom: 8 }}>
                      Protected providers never sleep during auto-hibernate or manual RAM sweeps
                    </div>
                    <div className="shield-chip-grid">
                      {DEFAULT_PROVIDERS.map((p) => {
                        const list = state.settings.neverHibernateProviderIds || [];
                        const active = list.includes(p.id);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            className={`cat-pill ${active ? 'active' : ''}`}
                            onClick={() => {
                              const next = active
                                ? list.filter((x) => x !== p.id)
                                : [...list, p.id];
                              window.forAll.updateSettings({ neverHibernateProviderIds: next });
                            }}
                          >
                            {active ? '🛡 ' : ''}{p.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="setting-row">
                    <div>
                      <div className="setting-title">Software Rendering Fallback & Engine Flags</div>
                      <div className="setting-desc">
                        Enable software rendering if older integrated graphics flicker (relaunch applies engine flags too)
                      </div>
                    </div>
                    <div className="ov-row">
                      <Toggle
                        label="Software Rendering"
                        on={state.settings.softwareRendering}
                        onToggle={() =>
                          window.forAll.updateSettings({
                            softwareRendering: !state.settings.softwareRendering,
                          })
                        }
                      />
                      <button className="ov-btn" onClick={() => window.forAll.relaunchApp()}>
                        Relaunch Now
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}

            {tab === 'hotkeys' && (
              <>
                <div className="ov-row" style={{ justifyContent: 'space-between' }}>
                  <div className="settings-heading" style={{ marginBottom: 0 }}>
                    Custom Keyboard Shortcuts
                  </div>
                  <button
                    className="ov-btn"
                    onClick={() => {
                      window.forAll.updateSettings({ hotkeys: { ...DEFAULT_HOTKEYS } });
                      setHotkeyNotice('Restored default hotkeys.');
                    }}
                  >
                    Reset All
                  </button>
                </div>

                {hotkeyNotice && <div className="info-callout">{hotkeyNotice}</div>}

                <div className="setting-row">
                  <div>
                    <div className="setting-title">Global Background Screenshot Hotkey</div>
                    <div className="setting-desc">
                      Captures your full desktop/other apps with <strong>{state.settings.hotkeys.snip}</strong> even when For All is minimized or in the background
                      {' · '}
                      <strong style={{ color: state.settings.globalSnipHotkey ? (state.globalSnipRegistered ? 'var(--success)' : 'var(--warning)') : 'var(--text-muted)' }}>
                        {!state.settings.globalSnipHotkey
                          ? 'Disabled'
                          : state.globalSnipRegistered
                            ? 'Active globally'
                            : 'Paused or conflict with another app'}
                      </strong>
                    </div>
                  </div>
                  <Toggle
                    label="Global Snip Hotkey"
                    on={state.settings.globalSnipHotkey}
                    onToggle={() =>
                      window.forAll.updateSettings({
                        globalSnipHotkey: !state.settings.globalSnipHotkey,
                      })
                    }
                  />
                </div>

                <div>
                  {HOTKEY_ACTIONS.map((act) => {
                    const isRec = recordingId === act.id;
                    return (
                      <div key={act.id} className="hotkey-row">
                        <div>
                          <div className="setting-title">{act.label}</div>
                          <div className="setting-desc">{act.description}</div>
                        </div>
                        <div className="ov-row">
                          <button
                            className={`hotkey-pill ${isRec ? 'recording' : ''}`}
                            onClick={() => {
                              setHotkeyNotice('');
                              setRecordingId(isRec ? null : act.id);
                            }}
                          >
                            {isRec ? 'Press keys...' : state.settings.hotkeys[act.id]}
                          </button>
                          {state.settings.hotkeys[act.id] !== act.defaultCombo && (
                            <button
                              className="ov-btn"
                              onClick={() =>
                                window.forAll.updateSettings({
                                  hotkeys: {
                                    ...state.settings.hotkeys,
                                    [act.id]: act.defaultCombo,
                                  },
                                })
                              }
                            >
                              Reset
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {tab === 'optimizer' && (
              <>
                <div className="settings-heading">Token & Quality Prompt Optimizer (Zero API)</div>
                <div className="info-callout">
                  Write naturally in your own words. The Optimizer removes fluff to save tokens while sharpening structure for <strong>higher output quality</strong> — either instantaneously locally or by sending a quality-first rewriting prompt to your chosen logged-in AI.
                </div>
                <div className="setting-row">
                  <div>
                    <div className="setting-title">Default Optimizer AI</div>
                    <div className="setting-desc">Which logged-in AI website refines your prompts</div>
                  </div>
                  <select
                    className="ov-select"
                    value={state.settings.optimizerProviderId}
                    onChange={(e) =>
                      window.forAll.updateSettings({ optimizerProviderId: e.target.value })
                    }
                  >
                    {DEFAULT_PROVIDERS.filter((p) => p.authNote !== 'local-hub').map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}{p.id === 'gemini' ? ' (Chrome fallback)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="setting-row">
                  <div>
                    <div className="setting-title">Default Optimization Goal</div>
                    <div className="setting-desc">Quality First is recommended for best results</div>
                  </div>
                  <select
                    className="ov-select"
                    value={state.settings.optimizerMode}
                    onChange={(e) =>
                      window.forAll.updateSettings({
                        optimizerMode: e.target.value as OptimizerMode,
                      })
                    }
                  >
                    {OPTIMIZER_MODES.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <div className="ov-section-label">Optional Always-Append Rule</div>
                  <textarea
                    className="ov-textarea"
                    placeholder="e.g. Answer in crisp bullet points with verified code examples."
                    value={state.settings.optimizerCustomRule}
                    onChange={(e) =>
                      window.forAll.updateSettings({ optimizerCustomRule: e.target.value })
                    }
                  />
                </div>
                <div>
                  <button
                    className="ov-btn primary"
                    onClick={() => window.forAll.openOverlay({ mode: 'optimizer' })}
                  >
                    <IconSparkle size={13} /> Open Prompt Optimizer ({state.settings.hotkeys.promptOptimizer})
                  </button>
                </div>
              </>
            )}

            {tab === 'workspaces' && (
              <>
                <div className="settings-heading">Workspaces, Login & Sites</div>
                <div className="setting-row">
                  <div>
                    <div className="setting-title">Default Triple Tile Layout</div>
                    <div className="setting-desc">Used by {state.settings.hotkeys.modeTriple}</div>
                  </div>
                  <select
                    className="ov-select"
                    value={state.settings.defaultTripleLayout}
                    onChange={(e) =>
                      window.forAll.updateSettings({
                        defaultTripleLayout: e.target.value as 'triple-cols' | 'triple-main-right',
                      })
                    }
                  >
                    <option value="triple-cols">3 Equal Columns</option>
                    <option value="triple-main-right">1 Large Left + 2 Stacked Right</option>
                  </select>
                </div>
                <div className="setting-row">
                  <div>
                    <div className="setting-title">Open External Links in Internal Tabs</div>
                    <div className="setting-desc">Prevents links from opening your default browser</div>
                  </div>
                  <Toggle
                    label="Open External Links in Internal Tabs"
                    on={state.settings.openExternalLinksInTab}
                    onToggle={() =>
                      window.forAll.updateSettings({
                        openExternalLinksInTab: !state.settings.openExternalLinksInTab,
                      })
                    }
                  />
                </div>
                <div className="setting-row">
                  <div>
                    <div className="setting-title">Confirm Before Closing Split Workspace</div>
                    <div className="setting-desc">Shows a confirmation dialog when closing a multi-AI workspace tab</div>
                  </div>
                  <Toggle
                    label="Confirm Before Closing Split Workspace"
                    on={Boolean(state.settings.confirmCloseWorkspace)}
                    onToggle={() =>
                      window.forAll.updateSettings({
                        confirmCloseWorkspace: !state.settings.confirmCloseWorkspace,
                      })
                    }
                  />
                </div>

                {activeWs && (
                  <div>
                    <div className="ov-section-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <IconProfileDeck size={12} /> Save Active Workspace Profile (Layout + Zoom + Prompt)
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div className="ov-row">
                        <input
                          className="ov-input"
                          placeholder={`Profile name (e.g. ${activeWs.name})`}
                          value={presetName}
                          onChange={(e) => setPresetName(e.target.value)}
                        />
                        <button
                          className="ov-btn primary"
                          onClick={() => {
                            window.forAll.saveWorkspacePreset(
                              activeWs.id,
                              presetName || activeWs.name,
                              presetPrompt
                            );
                            setPresetName('');
                            setPresetPrompt('');
                          }}
                        >
                          <IconProfileDeck size={13} /> Save Profile
                        </button>
                      </div>
                      <input
                        className="ov-input"
                        style={{ height: 30, fontSize: 12 }}
                        placeholder="Optional pinned starter prompt (auto-copied when loading this profile)"
                        value={presetPrompt}
                        onChange={(e) => setPresetPrompt(e.target.value)}
                      />
                    </div>
                  </div>
                )}

                {state.presets.length > 0 && (
                  <div>
                    <div className="ov-section-label">Named Workspace Profiles</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {state.presets.map((preset) => (
                        <div key={preset.id} className="setting-row" style={{ padding: '7px 0' }}>
                          <div className="ov-row">
                            <IconLayout mode={preset.layout} size={14} />
                            <div>
                              {renamingPresetId === preset.id ? (
                                <input
                                  autoFocus
                                  className="ov-input"
                                  style={{ height: 26, width: 180 }}
                                  value={renamingPresetVal}
                                  onChange={(e) => setRenamingPresetVal(e.target.value)}
                                  onBlur={() => {
                                    if (skipPresetBlurRef.current) {
                                      skipPresetBlurRef.current = false;
                                      return;
                                    }
                                    if (renamingPresetVal.trim()) {
                                      window.forAll.renameWorkspacePreset(preset.id, renamingPresetVal.trim());
                                    }
                                    setRenamingPresetId(null);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      skipPresetBlurRef.current = true;
                                      if (renamingPresetVal.trim()) {
                                        window.forAll.renameWorkspacePreset(preset.id, renamingPresetVal.trim());
                                      }
                                      setRenamingPresetId(null);
                                    } else if (e.key === 'Escape') {
                                      skipPresetBlurRef.current = true;
                                      setRenamingPresetId(null);
                                    }
                                  }}
                                />
                              ) : (
                                <div className="setting-title">{preset.name}</div>
                              )}
                              <div className="setting-desc">
                                {preset.layout} · {preset.providerIds.filter(Boolean).join(', ')}
                              </div>
                            </div>
                          </div>
                          <div className="ov-row">
                            <button
                              className="ov-btn"
                              onClick={() => {
                                setRenamingPresetId(preset.id);
                                setRenamingPresetVal(preset.name);
                              }}
                            >
                              Rename
                            </button>
                            <button
                              className="ov-btn"
                              onClick={() => {
                                window.forAll.createWorkspace({ presetId: preset.id });
                                window.forAll.closeOverlay();
                              }}
                            >
                              Open
                            </button>
                            <button
                              className="ov-btn danger"
                              onClick={() => window.forAll.deleteWorkspacePreset(preset.id)}
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <div className="ov-section-label">Add Custom Website</div>
                  <div className="ov-row">
                    <input
                      className="ov-input"
                      placeholder="Name (e.g. HuggingChat)"
                      value={siteName}
                      onChange={(e) => setSiteName(e.target.value)}
                    />
                    <input
                      className="ov-input"
                      placeholder="URL (https://...)"
                      value={siteUrl}
                      onChange={(e) => setSiteUrl(e.target.value)}
                    />
                    <button
                      className="ov-btn primary"
                      onClick={() => {
                        if (!siteName.trim() || !siteUrl.trim()) return;
                        window.forAll.saveCustomSite({
                          name: siteName.trim(),
                          url: siteUrl.trim(),
                          accent: '#f3ad90',
                        });
                        setSiteName('');
                        setSiteUrl('');
                      }}
                    >
                      Add
                    </button>
                  </div>
                  {state.customSites.length > 0 && (
                    <div className="preset-row" style={{ marginTop: 8 }}>
                      {state.customSites.map((s) => (
                        <button
                          key={s.id}
                          className="ov-btn danger"
                          onClick={() => window.forAll.deleteCustomSite(s.id)}
                        >
                          Remove {s.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="ov-section-label">Local Coding Agents (Antigravity &amp; Codex)</div>
                  <LocalAgentsPanel />
                </div>

                <div>
                  <div className="ov-section-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <IconAutoBackup size={12} /> Local Auto-Backup &amp; Google Sign-In Fallback
                  </div>
                  <div className="setting-row" style={{ paddingTop: 0 }}>
                    <div>
                      <div className="setting-title">Daily Automatic Local Backup</div>
                      <div className="setting-desc">
                        Keeps last 7 daily JSON backups of prompts, sites, profiles &amp; notes (no cookies)
                        {state.lastBackupAt
                          ? ` · Last: ${new Date(state.lastBackupAt).toLocaleDateString()} (${state.backupCount || 0} saved)`
                          : ' · No backup yet'}
                      </div>
                    </div>
                    <Toggle
                      label="Daily Local Auto-Backup"
                      on={state.settings.autoBackupEnabled ?? true}
                      onToggle={() =>
                        window.forAll.updateSettings({
                          autoBackupEnabled: !(state.settings.autoBackupEnabled ?? true),
                        })
                      }
                    />
                  </div>
                  <div className="ov-row" style={{ flexWrap: 'wrap', marginTop: 8 }}>
                    <button className="ov-btn primary" onClick={() => window.forAll.runLocalBackupNow()}>
                      <IconAutoBackup size={13} /> Backup Now
                    </button>
                    <button className="ov-btn" onClick={() => window.forAll.openBackupsFolder()}>
                      Open Backups Folder
                    </button>
                    <button className="ov-btn" onClick={() => window.forAll.exportConfig()}>
                      Export JSON
                    </button>
                    <button className="ov-btn" onClick={() => window.forAll.importConfig()}>
                      Import JSON
                    </button>
                    <button
                      className="ov-btn"
                      onClick={() => window.forAll.openInChrome('https://gemini.google.com/app')}
                    >
                      <IconExternal size={13} /> Open Gemini in Chrome
                    </button>
                  </div>
                  <div style={{ marginTop: 8, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    Tip: Inside Claude, ChatGPT, DeepSeek & Perplexity, choose <strong>Continue with email</strong> (magic link/code) — Google blocks embedded desktop OAuth popups.
                  </div>
                </div>

                {state.instances.length > 0 && (
                  <div>
                    <div className="ov-section-label">Clear Session Cookies per Instance</div>
                    <div className="preset-row">
                      {state.instances.map((i) => (
                        <button
                          key={i.id}
                          className="ov-btn"
                          onClick={() => window.forAll.clearPartitionData(i.id)}
                        >
                          Clear {i.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {tab === 'updates' && (() => {
              const upd = state.update;
              const statusLabel =
                upd.status === 'checking'
                  ? 'Checking GitHub Releases…'
                  : upd.status === 'up-to-date'
                    ? 'You are on the latest version'
                    : upd.status === 'available'
                      ? `Update v${upd.latestVersion} available!`
                      : upd.status === 'downloading'
                        ? `Downloading update… ${upd.downloadProgress}%`
                        : upd.status === 'ready'
                          ? `v${upd.latestVersion} ready to install`
                          : upd.status === 'error'
                            ? `Check failed: ${upd.error || 'Network error'}`
                            : 'Click Check for Updates to query GitHub Releases';

              const statusTone =
                upd.status === 'available' || upd.status === 'ready'
                  ? 'good'
                  : upd.status === 'error'
                    ? 'warn'
                    : '';

              return (
                <>
                  <div className="settings-heading">Over-the-Air (OTA) Updates</div>

                  <div className="update-card">
                    <div className="ov-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 600 }}>
                          For All <span style={{ color: 'var(--accent)', fontFamily: 'var(--font-mono)' }}>v{upd.currentVersion}</span>
                        </div>
                        <div className={`setting-desc ${statusTone ? `update-status-${statusTone}` : ''}`}>
                          {statusLabel}
                          {upd.lastCheckedAt
                            ? ` · Checked ${new Date(upd.lastCheckedAt).toLocaleTimeString()}`
                            : ''}
                        </div>
                      </div>
                      <span className="provider-badge">
                        {upd.latestVersion ? `Latest: v${upd.latestVersion}` : upd.repo}
                      </span>
                    </div>

                    {upd.status === 'downloading' && (
                      <div className="update-progress" role="progressbar" aria-valuenow={upd.downloadProgress} aria-valuemin={0} aria-valuemax={100}>
                        <div className="update-progress-fill" style={{ width: `${upd.downloadProgress}%` }} />
                      </div>
                    )}

                    {upd.assetName && (
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        Package: <code style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>{upd.assetName}</code>
                        {upd.assetSizeBytes ? ` · ${(upd.assetSizeBytes / (1024 * 1024)).toFixed(1)} MB` : ''}
                      </div>
                    )}

                    {upd.status === 'available' && upd.installMethod === 'snap' && (
                      <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                        Installed via Ubuntu App Center (Snap). Update from App Center or run{' '}
                        <code style={{ fontFamily: 'var(--font-mono)' }}>sudo snap refresh for-all-workspace</code>.
                      </div>
                    )}

                    <div className="ov-row" style={{ flexWrap: 'wrap', gap: 8 }}>
                      <button
                        type="button"
                        className="ov-btn primary"
                        disabled={upd.status === 'checking' || upd.status === 'downloading'}
                        onClick={() => window.forAll.checkForUpdates(repoDraft)}
                      >
                        <IconUpdate size={13} />
                        {upd.status === 'checking' ? 'Checking…' : 'Check for Updates'}
                      </button>

                      {upd.status === 'available' && upd.assetDownloadUrl && (
                        <button
                          type="button"
                          className="ov-btn primary"
                          onClick={() => window.forAll.downloadUpdate()}
                        >
                          <IconMarkdownExport size={13} /> Download v{upd.latestVersion}
                        </button>
                      )}

                      {upd.status === 'ready' && (
                        <button
                          type="button"
                          className="ov-btn primary"
                          onClick={() => window.forAll.installUpdate()}
                        >
                          <IconCheck size={13} /> Install &amp; Restart
                        </button>
                      )}

                      <button
                        type="button"
                        className="ov-btn"
                        onClick={() => window.forAll.openReleasePage()}
                      >
                        <IconExternal size={13} /> Open Release Page
                      </button>
                    </div>
                  </div>

                  {upd.releaseNotes && (
                    <div>
                      <div className="ov-section-label">Release Notes ({upd.releaseName || `v${upd.latestVersion}`})</div>
                      <ReleaseNotesView markdown={upd.releaseNotes} />
                    </div>
                  )}

                  <div className="setting-row">
                    <div>
                      <div className="setting-title">Auto-Check for Updates on Startup</div>
                      <div className="setting-desc">
                        Quietly checks GitHub Releases 8s after launch and notifies you if a newer build exists
                      </div>
                    </div>
                    <Toggle
                      label="Auto-Check for Updates"
                      on={state.settings.autoCheckUpdates ?? true}
                      onToggle={() =>
                        window.forAll.updateSettings({
                          autoCheckUpdates: !(state.settings.autoCheckUpdates ?? true),
                        })
                      }
                    />
                  </div>

                  <div>
                    <div className="ov-section-label">Update Source Repository (GitHub owner/repo)</div>
                    <div className="ov-row">
                      <input
                        className="ov-input"
                        placeholder="Piedusty/For-All"
                        value={repoDraft}
                        onChange={(e) => setRepoDraft(e.target.value)}
                      />
                      <button
                        type="button"
                        className="ov-btn"
                        onClick={() =>
                          window.forAll.updateSettings({
                            updateRepo: repoDraft.trim() || 'Piedusty/For-All',
                          })
                        }
                      >
                        Save Source
                      </button>
                    </div>
                    <div style={{ marginTop: 6, fontSize: 11.5, color: 'var(--text-muted)' }}>
                      Windows downloads <code>For-All-Setup-*.exe</code> with SHA-256 verification when published. Linux updates <code>~/.local/opt/for-all</code> from <code>For-All-*-linux-x64.tar.gz</code> (or launches <code>.AppImage</code> / opens <code>.deb</code> folder; Snap updates via Ubuntu App Center). Previous downloaded update files are cleaned up automatically before new downloads and after install.
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ── 7. Clip & Snip History Strip ── */
const HistoryModal: React.FC<{ state: AppState }> = ({ state }) => {
  const [tab, setTab] = useState<'snips' | 'prompts'>('snips');

  return (
    <div className="ov-backdrop" onClick={() => window.forAll.closeOverlay()}>
      <div className="ov-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ov-head">
          <div className="ov-title">
            <IconHistory size={16} /> Clip & Snip History
          </div>
          <div className="ov-row">
            <button
              className={`cat-pill ${tab === 'snips' ? 'active' : ''}`}
              onClick={() => setTab('snips')}
            >
              Screenshots ({state.snipHistory.length}/10)
            </button>
            <button
              className={`cat-pill ${tab === 'prompts' ? 'active' : ''}`}
              onClick={() => setTab('prompts')}
            >
              Prompts ({state.recentPrompts.length})
            </button>
            <button className="ov-close" onClick={() => window.forAll.closeOverlay()}>
              <IconClose />
            </button>
          </div>
        </div>

        <div className="ov-body">
          {tab === 'snips' ? (
            state.snipHistory.length === 0 ? (
              <div className="info-callout">
                No screenshots yet. Press <strong>{state.settings.hotkeys.snip}</strong> anytime (even in the background) to capture & annotate a screenshot — your last 10 appear here.
              </div>
            ) : (
              <>
                <div className="ov-row" style={{ justifyContent: 'space-between' }}>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    Click Paste to send any saved screenshot straight into the active AI pane.
                  </span>
                  <button
                    className="ov-btn danger"
                    onClick={() => window.forAll.clearSnipHistory()}
                  >
                    Clear All
                  </button>
                </div>
                <div className="history-grid">
                  {state.snipHistory.map((item) => (
                    <div key={item.id} className="history-card">
                      <img className="history-thumb" src={item.thumbDataUrl} alt="" />
                      <div className="history-card-body">
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {item.width} × {item.height} · {new Date(item.createdAt).toLocaleTimeString()}
                        </div>
                        <div className="ov-row" style={{ flexWrap: 'wrap', gap: 5 }}>
                          <button
                            className="ov-btn primary"
                            style={{ height: 25, padding: '0 8px', fontSize: 11 }}
                            onClick={() => window.forAll.pasteSnipHistoryItem(item.id, true)}
                          >
                            Paste
                          </button>
                          <button
                            className="ov-btn"
                            style={{ height: 25, padding: '0 8px', fontSize: 11 }}
                            onClick={() => window.forAll.pasteSnipHistoryItem(item.id, false)}
                          >
                            Copy
                          </button>
                          <button
                            className="ov-btn"
                            style={{ height: 25, padding: '0 8px', fontSize: 11 }}
                            onClick={() => window.forAll.saveSnipHistoryItem(item.id)}
                          >
                            Save
                          </button>
                          <button
                            className="ov-btn danger"
                            style={{ height: 25, padding: '0 7px', fontSize: 11 }}
                            onClick={() => window.forAll.deleteSnipHistoryItem(item.id)}
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )
          ) : state.recentPrompts.length === 0 ? (
            <div className="info-callout">
              No recent prompts yet. Prompts you copy, optimize, or broadcast automatically appear here.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {state.recentPrompts.map((p, idx) => (
                <div key={idx} className="prompt-card">
                  <div className="prompt-card-preview">{p}</div>
                  <div className="ov-row" style={{ justifyContent: 'flex-end' }}>
                    <button className="ov-btn" onClick={() => window.forAll.copyPrompt(p)}>
                      Copy
                    </button>
                    <button className="ov-btn primary" onClick={() => window.forAll.pastePromptToActive(p)}>
                      Paste into Active Pane
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ── 8. Cross-AI Scratchpad / Answer Collector ── */
const ScratchpadModal: React.FC<{ state: AppState }> = ({ state }) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [diffMode, setDiffMode] = useState(false);
  const [synthAi, setSynthAi] = useState(
    state.settings.optimizerProviderId && state.settings.optimizerProviderId !== 'gemini'
      ? state.settings.optimizerProviderId
      : 'claude'
  );
  const [notes, setNotes] = useState(state.scratchpadNotes || '');
  const [manualTitle, setManualTitle] = useState('');
  const [manualBody, setManualBody] = useState('');

  const allPrompts = useMemo(
    () => [...state.customPrompts, ...BUILTIN_PROMPTS],
    [state.customPrompts]
  );
  const noteSlashMatches = useMemo(
    () => matchSlashPrompts(notes, allPrompts),
    [notes, allPrompts]
  );

  const compareCards = useMemo(() => {
    const picked = selectedIds.length >= 2
      ? state.scratchpadCards.filter((c) => selectedIds.includes(c.id))
      : state.scratchpadCards.slice(0, 3);
    return picked.slice(0, 3);
  }, [selectedIds, state.scratchpadCards]);

  const splitForDiff = (content: string): string[] => {
    const lines = content
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 1 && lines[0].length > 110) {
      return lines[0]
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter(Boolean);
    }
    return lines;
  };

  const sharedLineSet = useMemo(() => {
    if (compareCards.length < 2) return new Set<string>();
    const counts = new Map<string, number>();
    for (const c of compareCards) {
      const seen = new Set(splitForDiff(c.content).map((l) => l.toLowerCase()));
      for (const l of seen) counts.set(l, (counts.get(l) || 0) + 1);
    }
    const out = new Set<string>();
    for (const [line, cnt] of counts.entries()) {
      if (cnt >= 2) out.add(line);
    }
    return out;
  }, [compareCards]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div className="ov-backdrop" onClick={() => window.forAll.closeOverlay()}>
      <div className="ov-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ov-head">
          <div className="ov-title">
            <IconNote size={16} /> Cross-AI Scratchpad &amp; Answer Collector
          </div>
          <div className="ov-row">
            <button
              className={`ov-btn ${diffMode ? 'primary' : ''}`}
              disabled={state.scratchpadCards.length < 2}
              title="Compare 2–3 answers side by side locally"
              onClick={() => setDiffMode((v) => !v)}
            >
              <IconDiffView size={13} /> Diff
            </button>
            <button
              className="ov-btn"
              title="Export Scratchpad cards & notes as Markdown"
              onClick={() => window.forAll.exportScratchpadMarkdown()}
            >
              <IconMarkdownExport size={13} /> Export .md
            </button>
            <button
              className="ov-btn primary"
              onClick={() => window.forAll.captureClipboardToScratchpad()}
            >
              + Pin Clipboard
            </button>
            <button className="ov-close" onClick={() => window.forAll.closeOverlay()}>
              <IconClose />
            </button>
          </div>
        </div>

        <div className="ov-body">
          {diffMode && compareCards.length >= 2 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="ov-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <span className="ov-section-label" style={{ marginBottom: 0 }}>
                  Side-by-Side Answer Diff ({compareCards.length} cards · green = shared, amber = unique)
                </span>
                <button className="ov-btn" onClick={() => setDiffMode(false)}>
                  Close Diff
                </button>
              </div>
              <div className="diff-grid">
                {compareCards.map((c) => (
                  <div key={c.id} className="diff-col">
                    <div className="ov-row" style={{ gap: 6 }}>
                      <span
                        className="provider-badge"
                        style={{ borderColor: c.accent, color: c.accent }}
                      >
                        {c.sourceAi}
                      </span>
                      <strong style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {c.title}
                      </strong>
                    </div>
                    {splitForDiff(c.content).map((line, i) => {
                      const shared = sharedLineSet.has(line.toLowerCase());
                      return (
                        <div key={i} className={`diff-line ${shared ? 'shared' : 'unique'}`}>
                          {line}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="ov-row" style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Copy answers from ChatGPT, Claude, or Perplexity, click <strong>+ Pin Clipboard</strong>, then synthesize them in one AI.
            </span>
            <div className="ov-row">
              <select
                className="ov-select"
                value={synthAi}
                onChange={(e) => setSynthAi(e.target.value)}
              >
                {DEFAULT_PROVIDERS.filter((p) => p.id !== 'gemini' && p.authNote !== 'local-hub').map((p) => (
                  <option key={p.id} value={p.id}>
                    Synthesize in {p.name}
                  </option>
                ))}
              </select>
              <button
                className="ov-btn primary"
                disabled={state.scratchpadCards.length === 0}
                onClick={() => window.forAll.synthesizeScratchpad(synthAi, selectedIds)}
              >
                <IconSparkle size={13} /> Synthesize {selectedIds.length > 0 ? `(${selectedIds.length})` : 'All'}
              </button>
            </div>
          </div>

          <div className="prompt-card">
            <div className="ov-row">
              <input
                className="ov-input"
                placeholder="Quick note title (optional)"
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
              />
              <button
                className="ov-btn"
                onClick={() => {
                  if (!manualBody.trim()) return;
                  window.forAll.addScratchpadCard({
                    title: manualTitle.trim() || `Snippet · ${manualBody.trim().slice(0, 32)}`,
                    sourceAi: 'Manual',
                    accent: '#f3ad90',
                    content: manualBody.trim(),
                  });
                  setManualTitle('');
                  setManualBody('');
                }}
              >
                Pin Note
              </button>
            </div>
            <textarea
              className="ov-textarea"
              style={{ minHeight: 56 }}
              placeholder="Paste or type a snippet to collect..."
              value={manualBody}
              onChange={(e) => setManualBody(e.target.value)}
            />
          </div>

          {state.scratchpadCards.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {state.scratchpadCards.map((card) => {
                const isSel = selectedIds.includes(card.id);
                return (
                  <div
                    key={card.id}
                    className={`scratch-card ${isSel ? 'selected' : ''}`}
                    onClick={() => toggleSelect(card.id)}
                  >
                    <div className="ov-row" style={{ justifyContent: 'space-between' }}>
                      <div className="ov-row">
                        <input
                          type="checkbox"
                          checked={isSel}
                          onChange={() => {}}
                        />
                        <span
                          className="provider-badge"
                          style={{ borderColor: card.accent, color: card.accent }}
                        >
                          {card.sourceAi}
                        </span>
                        <strong style={{ fontSize: 12.5 }}>{card.title}</strong>
                      </div>
                      <div className="ov-row" onClick={(e) => e.stopPropagation()}>
                        <button className="ov-btn" onClick={() => window.forAll.copyPrompt(card.content)}>
                          Copy
                        </button>
                        <button className="ov-btn danger" onClick={() => window.forAll.deleteScratchpadCard(card.id)}>
                          Delete
                        </button>
                      </div>
                    </div>
                    <div className="prompt-card-preview">{card.content}</div>
                  </div>
                );
              })}
            </div>
          )}

          <div>
            <div className="ov-section-label">Freeform Scratchpad Notes (Auto-Saved · Type / for Prompts)</div>
            {noteSlashMatches.length > 0 && (
              <div className="slash-notes-strip">
                {noteSlashMatches.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="cat-pill active"
                    style={{ height: 22, padding: '0 8px', fontSize: 11, fontFamily: 'var(--font-mono)' }}
                    onClick={() => {
                      const next = expandSlashPrompt(notes, p, state.settings.promptVars);
                      setNotes(next);
                      window.forAll.updateScratchpadNotes(next);
                    }}
                  >
                    /{getSlashSlug(p)}
                  </button>
                ))}
              </div>
            )}
            <textarea
              className="ov-textarea"
              style={{ minHeight: 90 }}
              placeholder="Draft ideas, compare conclusions, or type /summarize to expand a prompt..."
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
                window.forAll.updateScratchpadNotes(e.target.value);
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

/* ── 9. Legacy Snip Fallback ── */
const SnipOverlay: React.FC<{ dataUrl: string }> = ({ dataUrl }) => {
  const [start, setStart] = useState<{ x: number; y: number } | null>(null);
  const [curr, setCurr] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const onUp = () => setDragging(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') window.forAll.closeOverlay();
    };
    window.addEventListener('mouseup', onUp);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const rect: Rect | null = useMemo(() => {
    if (!start || !curr) return null;
    const x = Math.min(start.x, curr.x);
    const y = Math.min(start.y, curr.y);
    const width = Math.abs(curr.x - start.x);
    const height = Math.abs(curr.y - start.y);
    if (width < 4 || height < 4) return null;
    return { x, y, width, height };
  }, [start, curr]);

  return (
    <div
      className="snip-root"
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).closest('.snip-toolbar')) return;
        setStart({ x: e.clientX, y: e.clientY });
        setCurr({ x: e.clientX, y: e.clientY });
        setDragging(true);
      }}
      onMouseMove={(e) => {
        if (!dragging) return;
        setCurr({ x: e.clientX, y: e.clientY });
      }}
      onMouseUp={() => setDragging(false)}
    >
      {dataUrl && <img className="snip-bg" src={dataUrl} alt="" />}
      {!rect && <div className="snip-mask" />}
      {!rect && <div className="snip-hint">Drag to select an area · Press Esc to cancel</div>}
      {rect && (
        <div
          className="snip-box"
          style={{
            left: rect.x,
            top: rect.y,
            width: rect.width,
            height: rect.height,
          }}
        >
          <span
            className="snip-dim-badge"
            style={{
              top: rect.y < 28 ? 6 : -24,
              left: rect.x + 96 > window.innerWidth ? 'auto' : rect.y < 28 ? 6 : 0,
              right: rect.x + 96 > window.innerWidth ? (rect.y < 28 ? 6 : 0) : 'auto',
            }}
          >
            {Math.round(rect.width)} × {Math.round(rect.height)}
          </span>
        </div>
      )}
      {rect && !dragging && (
        <div
          className="snip-toolbar"
          style={{
            left: Math.max(12, Math.min(window.innerWidth - 360, rect.x + rect.width - 340)),
            top:
              rect.y + rect.height + 54 <= window.innerHeight - 12
                ? rect.y + rect.height + 10
                : rect.y - 54 >= 12
                  ? rect.y - 54
                  : Math.max(12, window.innerHeight - 54),
          }}
        >
          <button className="ov-btn primary" onClick={() => window.forAll.commitSnip(rect, 'paste')}>
            Copy & Paste
          </button>
          <button className="ov-btn" onClick={() => window.forAll.commitSnip(rect, 'copy')}>
            Copy
          </button>
          <button className="ov-btn" onClick={() => window.forAll.commitSnip(rect, 'save')}>
            Save PNG
          </button>
          <button className="ov-btn" onClick={() => window.forAll.closeOverlay()}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
};
