import React, { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ALL_TOOLBAR_TOOL_IDS, DEFAULT_TOOLBAR_PINNED_IDS, LAYOUT_SLOT_COUNT } from '../../shared/constants';
import { computeWorkspaceLayout, getSingleViewportRect } from '../../shared/layout';
import { BUILTIN_PROMPTS, expandSlashPrompt, getSlashSlug, matchSlashPrompts } from '../../shared/prompts';
import { DEFAULT_PROVIDERS } from '../../shared/providers';
import {
  AiInstance,
  AppState,
  SplitRatios,
  ToolbarToolId,
  WorkspaceTopTab,
} from '../../shared/types';
import {
  IconAudioEQ,
  IconBack,
  IconBook,
  IconBroadcast,
  IconChevronOverflow,
  IconClose,
  IconCommand,
  IconDarkCss,
  IconExpand,
  IconExternal,
  IconForAll,
  IconForward,
  IconHistory,
  IconHome,
  IconLayout,
  IconLock,
  IconMiniCompanion,
  IconMoon,
  IconNote,
  IconPlus,
  IconQuickTheme,
  IconReload,
  IconScissors,
  IconSettings,
  IconSparkle,
  IconSwap,
  IconSyncScroll,
  IconVault,
  IconVolume,
} from '../shared/Icons';
import { getProviderLogo } from '../shared/providerLogos';
import { useThemeVars } from '../shared/useThemeVars';

const LazyOverlayApp = lazy(() =>
  import('../overlay/OverlayApp').then((m) => ({ default: m.OverlayApp }))
);

const DragShieldInline: React.FC<{ cursor: string }> = ({ cursor }) => {
  const lastSentRef = useRef(0);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastSentRef.current < 16) return;
      lastSentRef.current = now;
      window.forAll.moveDividerDrag(e.clientX, e.clientY);
    };
    const finish = () => window.forAll.finishDividerDrag();
    window.addEventListener('pointermove', onMove);
    window.addEventListener('mouseup', finish);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('mouseup', finish);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
    };
  }, []);

  return (
    <div
      className="drag-shield"
      style={{ cursor }}
      onPointerUp={() => window.forAll.finishDividerDrag()}
      onMouseUp={() => window.forAll.finishDividerDrag()}
      onPointerCancel={() => window.forAll.finishDividerDrag()}
    />
  );
};

export const ShellApp: React.FC = () => {
  const [state, setState] = useState<AppState | null>(null);
  const [size, setSize] = useState({ width: 1300, height: 700 });
  const [liveRatios, setLiveRatios] = useState<{ workspaceId: string; ratios: SplitRatios } | null>(null);
  const [urlDraft, setUrlDraft] = useState('');
  const [urlFocused, setUrlFocused] = useState(false);
  const [broadcastDraft, setBroadcastDraft] = useState('');
  const [findDraft, setFindDraft] = useState('');
  const [dragTabIdx, setDragTabIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [editingWsId, setEditingWsId] = useState<string | null>(null);
  const [editingWsName, setEditingWsName] = useState('');
  const [brokenFavicons, setBrokenFavicons] = useState<Record<string, boolean>>({});
  const [optimizingMem, setOptimizingMem] = useState(false);
  const [memFlashText, setMemFlashText] = useState<string | null>(null);
  const [zoomFlashPct, setZoomFlashPct] = useState<number | null>(null);
  const memFlashTimerRef = useRef<number | null>(null);
  const zoomFlashTimerRef = useRef<number | null>(null);
  const prevZoomRef = useRef<{ id: string; factor: number; kind: string } | null>(null);
  const findRef = useRef<HTMLInputElement>(null);
  const skipRenameBlurRef = useRef(false);
  const tabStripRef = useRef<HTMLDivElement>(null);
  const tabsScrollRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const brandDockRef = useRef<HTMLDivElement>(null);
  const brandBtnRef = useRef<HTMLButtonElement>(null);
  const brandGlyphRef = useRef<HTMLSpanElement>(null);
  const navGroupRef = useRef<HTMLDivElement>(null);
  const urlBarRef = useRef<HTMLFormElement>(null);
  const overflowBtnRef = useRef<HTMLButtonElement>(null);
  const barAnimsRef = useRef<Animation[]>([]);
  const barAnimTimerRef = useRef<number | null>(null);
  const prevTabBarCollapsedRef = useRef<boolean | null>(null);
  const [barAnimating, setBarAnimating] = useState(false);

  useEffect(() => {
    let gotLiveState = false;
    let gotLiveSize = false;
    window.forAll.getState().then((s) => {
      if (!gotLiveState) setState(s);
    });
    window.forAll.getContentSize().then((sz) => {
      if (!gotLiveSize) setSize(sz);
    });
    const unState = window.forAll.onStateChanged((next) => {
      gotLiveState = true;
      setState(next);
      setLiveRatios(null);
    });
    const unMem = window.forAll.onMemoryUpdated((mem) => {
      setState((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          memory: mem,
          instances: prev.instances.map((i) => ({
            ...i,
            memoryMb: mem.byInstanceId[i.id],
          })),
        };
      });
    });
    const unSize = window.forAll.onContentResized((sz) => {
      gotLiveSize = true;
      setSize(sz);
    });
    const unRatios = window.forAll.onLiveRatios(setLiveRatios);
    const unUpdate = window.forAll.onUpdateChanged((upd) => {
      setState((prev) => (prev ? { ...prev, update: upd } : prev));
    });
    return () => {
      unState();
      unMem();
      unSize();
      unRatios();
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

  const activeTab = useMemo(() => {
    if (!state) return undefined;
    return state.topTabs.find((t) => t.id === state.activeTopTabId) || state.topTabs[0];
  }, [state]);

  const instanceMap = useMemo(() => {
    const map = new Map<string, AiInstance>();
    if (!state) return map;
    for (const i of state.instances) map.set(i.id, i);
    return map;
  }, [state]);

  const focusedInst = useMemo(() => {
    if (!state) return undefined;
    if (state.focusedInstanceId) {
      const f = instanceMap.get(state.focusedInstanceId);
      if (f) return f;
    }
    if (activeTab?.kind === 'single') return instanceMap.get(activeTab.instanceId);
    if (activeTab?.kind === 'workspace') {
      const firstId = activeTab.slotInstanceIds.find(Boolean);
      return firstId ? instanceMap.get(firstId) : undefined;
    }
    return undefined;
  }, [state, activeTab, instanceMap]);

  useEffect(() => {
    if (!urlFocused && focusedInst) {
      setUrlDraft(focusedInst.url);
    }
  }, [focusedInst?.url, focusedInst?.id, urlFocused]);

  useEffect(() => {
    if (!focusedInst) {
      prevZoomRef.current = null;
      return;
    }
    const factor = focusedInst.zoomFactor || 1;
    const kind = activeTab?.kind || '';
    const prev = prevZoomRef.current;
    prevZoomRef.current = { id: focusedInst.id, factor, kind };
    if (
      kind === 'single' &&
      prev &&
      prev.kind === 'single' &&
      prev.id === focusedInst.id &&
      prev.factor !== factor
    ) {
      setZoomFlashPct(Math.round(factor * 100));
      if (zoomFlashTimerRef.current) window.clearTimeout(zoomFlashTimerRef.current);
      zoomFlashTimerRef.current = window.setTimeout(() => {
        setZoomFlashPct(null);
        zoomFlashTimerRef.current = null;
      }, 1500);
    }
  }, [focusedInst?.id, focusedInst?.zoomFactor, activeTab?.kind]);

  useEffect(() => {
    return () => {
      if (zoomFlashTimerRef.current) window.clearTimeout(zoomFlashTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (state?.findBarOpen) {
      setTimeout(() => findRef.current?.focus(), 30);
    }
  }, [state?.findBarOpen]);

  const workspaceLayout = useMemo(() => {
    if (!state || !activeTab || activeTab.kind !== 'workspace') return null;
    const ratios =
      liveRatios && liveRatios.workspaceId === activeTab.id
        ? liveRatios.ratios
        : activeTab.ratios;
    return computeWorkspaceLayout(
      size.width,
      size.height,
      activeTab.layout,
      ratios,
      state.broadcastOpen,
      state.findBarOpen,
      state.tabBarCollapsed
    );
  }, [state, activeTab, size, liveRatios]);

  const singleRect = useMemo(
    () =>
      getSingleViewportRect(
        size.width,
        size.height,
        state?.findBarOpen,
        state?.tabBarCollapsed
      ),
    [size, state?.findBarOpen, state?.tabBarCollapsed]
  );

  useEffect(() => {
    return () => {
      if (memFlashTimerRef.current) window.clearTimeout(memFlashTimerRef.current);
      if (barAnimTimerRef.current) window.clearTimeout(barAnimTimerRef.current);
      for (const a of barAnimsRef.current) a.cancel();
      barAnimsRef.current = [];
    };
  }, []);

  useLayoutEffect(() => {
    if (!state) return;
    const collapsed = state.tabBarCollapsed;
    const prev = prevTabBarCollapsedRef.current;
    prevTabBarCollapsedRef.current = collapsed;
    if (prev === null || prev === collapsed) return;

    for (const a of barAnimsRef.current) a.cancel();
    barAnimsRef.current = [];
    if (barAnimTimerRef.current) {
      window.clearTimeout(barAnimTimerRef.current);
      barAnimTimerRef.current = null;
    }

    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animMode =
      state.settings.animationsMode === 'on' ||
      state.settings.animationsMode === 'system' ||
      state.settings.animationsMode === 'off'
        ? state.settings.animationsMode
        : state.settings.animations === false
          ? 'off'
          : 'on';
    const animEnabled =
      !state.settings.lowEndMode &&
      (animMode === 'on' || (animMode === 'system' && !prefersReduced));

    if (!animEnabled) {
      setBarAnimating(false);
      return;
    }

    setBarAnimating(true);
    const easeFluid = 'cubic-bezier(0.22, 1, 0.36, 1)';
    const easeSpring = 'cubic-bezier(0.34, 1.36, 0.64, 1)';
    const barUp = collapsed;
    const started: Animation[] = [];
    const play = (
      el: Element | null | undefined,
      frames: Keyframe[],
      timing: KeyframeAnimationOptions
    ) => {
      if (!el || typeof el.animate !== 'function') return;
      started.push(el.animate(frames, timing));
    };

    play(
      tabStripRef.current,
      [
        { transform: barUp ? 'translateY(0px)' : 'translateY(-40px)', opacity: barUp ? 1 : 0 },
        { transform: barUp ? 'translateY(-40px)' : 'translateY(0px)', opacity: barUp ? 0 : 1 },
      ],
      { duration: 245, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }
    );

    play(
      tabsScrollRef.current,
      [{ opacity: barUp ? 1 : 0 }, { opacity: barUp ? 0 : 1 }],
      { duration: 150, easing: 'ease-out' }
    );

    play(
      toolbarRef.current,
      [
        { transform: barUp ? 'translateY(0px)' : 'translateY(-40px)' },
        { transform: barUp ? 'translateY(-40px)' : 'translateY(0px)' },
      ],
      { duration: 260, easing: easeFluid }
    );

    play(
      brandDockRef.current,
      [
        { width: barUp ? '0px' : '28px', marginRight: barUp ? '-6px' : '0px' },
        { width: barUp ? '28px' : '0px', marginRight: barUp ? '0px' : '-6px' },
      ],
      { duration: 320, delay: 40, easing: easeSpring, fill: 'both' }
    );

    const navBtns = navGroupRef.current
      ? Array.from(navGroupRef.current.querySelectorAll('.tb-btn'))
      : [];
    navBtns.forEach((btn, idx) => {
      play(
        btn,
        barUp
          ? [
              { transform: 'translateX(-8px) scale(0.96)', offset: 0 },
              { transform: 'translateX(4px) scale(1.04)', offset: 0.6 },
              { transform: 'translateX(0px) scale(1)', offset: 1 },
            ]
          : [
              { transform: 'translateX(6px) scale(0.97)', offset: 0 },
              { transform: 'translateX(-3px) scale(1.03)', offset: 0.6 },
              { transform: 'translateX(0px) scale(1)', offset: 1 },
            ],
        { duration: 245, delay: 45 + idx * 32, easing: easeSpring, fill: 'backwards' }
      );
    });

    play(
      urlBarRef.current,
      barUp
        ? [
            { transform: 'translateX(-4px)', offset: 0 },
            { transform: 'translateX(3px)', offset: 0.65 },
            { transform: 'translateX(0px)', offset: 1 },
          ]
        : [
            { transform: 'translateX(4px)', offset: 0 },
            { transform: 'translateX(-2px)', offset: 0.65 },
            { transform: 'translateX(0px)', offset: 1 },
          ],
      { duration: 230, delay: 165, easing: easeSpring, fill: 'backwards' }
    );

    // Brand mark hops down into the toolbar with Spring Tuck overshoot (and hops back up on restore)
    play(
      brandBtnRef.current,
      barUp
        ? [
            { transform: 'translateY(0px) scale(1)', offset: 0 },
            { transform: 'translateY(-3px) scale(0.9)', offset: 0.14 },
            { transform: 'translateY(16px) scale(1.12)', offset: 0.44 },
            { transform: 'translateY(-8px) scale(0.96)', offset: 0.78 },
            { transform: 'translateY(-4px) scale(1)', offset: 1 },
          ]
        : [
            { transform: 'translateY(-4px) scale(1)', offset: 0 },
            { transform: 'translateY(12px) scale(0.9)', offset: 0.3 },
            { transform: 'translateY(-4px) scale(1.08)', offset: 0.72 },
            { transform: 'translateY(0px) scale(1)', offset: 1 },
          ],
      { duration: 390, delay: 14, easing: 'ease-out', fill: 'both' }
    );

    // Inner glyph flips 180° over the X axis into "A" as it lands (and flips back to "∀" on restore)
    play(
      brandGlyphRef.current,
      barUp
        ? [
            { transform: 'perspective(220px) rotateX(0deg)', offset: 0 },
            { transform: 'perspective(220px) rotateX(0deg)', offset: 0.16 },
            { transform: 'perspective(220px) rotateX(104deg)', offset: 0.48 },
            { transform: 'perspective(220px) rotateX(198deg)', offset: 0.8 },
            { transform: 'perspective(220px) rotateX(180deg)', offset: 1 },
          ]
        : [
            { transform: 'perspective(220px) rotateX(180deg)', offset: 0 },
            { transform: 'perspective(220px) rotateX(90deg)', offset: 0.4 },
            { transform: 'perspective(220px) rotateX(-16deg)', offset: 0.78 },
            { transform: 'perspective(220px) rotateX(0deg)', offset: 1 },
          ],
      { duration: 390, delay: 14, easing: 'ease-out', fill: 'both' }
    );

    barAnimsRef.current = started;
    barAnimTimerRef.current = window.setTimeout(() => {
      barAnimTimerRef.current = null;
      for (const a of barAnimsRef.current) a.cancel();
      barAnimsRef.current = [];
      setBarAnimating(false);
    }, 430);
  }, [state?.tabBarCollapsed, state?.settings.animations, state?.settings.animationsMode, state?.settings.lowEndMode]);

  const handleOptimizeMemory = async () => {
    if (optimizingMem) return;
    setOptimizingMem(true);
    setMemFlashText(null);
    try {
      const res = await window.forAll.optimizeMemoryNow();
      setMemFlashText(
        res.freedMb > 0 ? `−${res.freedMb} MB` : 'Cleaned'
      );
      if (memFlashTimerRef.current) window.clearTimeout(memFlashTimerRef.current);
      memFlashTimerRef.current = window.setTimeout(() => {
        setMemFlashText(null);
        memFlashTimerRef.current = null;
      }, 2400);
    } finally {
      setOptimizingMem(false);
    }
  };

  const allPrompts = useMemo(
    () => (state ? [...state.customPrompts, ...BUILTIN_PROMPTS] : []),
    [state?.customPrompts]
  );

  const slashMatches = useMemo(
    () => matchSlashPrompts(broadcastDraft, allPrompts),
    [broadcastDraft, allPrompts]
  );

  const backgroundAudioInst = useMemo(() => {
    if (!state) return undefined;
    const vis = new Set<string>();
    if (activeTab?.kind === 'single') vis.add(activeTab.instanceId);
    else if (activeTab?.kind === 'workspace') {
      for (const id of activeTab.slotInstanceIds.slice(0, LAYOUT_SLOT_COUNT[activeTab.layout])) {
        if (id) vis.add(id);
      }
    }
    return state.instances.find((i) => i.audioPlaying && !vis.has(i.id));
  }, [state, activeTab]);

  const isDragShield = Boolean(state && state.overlay.mode === 'drag-shield');
  const overlayOpen = Boolean(state && state.overlay.mode !== 'none' && !isDragShield);

  useEffect(() => {
    document.documentElement.classList.toggle('overlay-open', overlayOpen);
    return () => {
      document.documentElement.classList.remove('overlay-open');
    };
  }, [overlayOpen]);

  if (!state) return null;

  const isWs = activeTab?.kind === 'workspace';
  const activeWs = isWs ? (activeTab as WorkspaceTopTab) : null;
  const visibleCount = activeWs ? LAYOUT_SLOT_COUNT[activeWs.layout] : 0;
  const visibleIds = activeWs
    ? activeWs.slotInstanceIds.slice(0, visibleCount).filter((x): x is string => Boolean(x))
    : focusedInst
      ? [focusedInst.id]
      : [];

  const handleBroadcastSend = async () => {
    const clean = broadcastDraft.trim();
    if (!clean) return;
    const targets = state.broadcastTargets.filter((id) => visibleIds.includes(id));
    await window.forAll.broadcastPaste(
      clean,
      targets.length ? targets : visibleIds,
      state.settings.broadcastAutoSend
    );
  };

  const pinnedIds = (state.settings.toolbarPinnedIds?.length
    ? state.settings.toolbarPinnedIds
    : [...DEFAULT_TOOLBAR_PINNED_IDS]
  ).filter((id): id is ToolbarToolId =>
    (ALL_TOOLBAR_TOOL_IDS as readonly string[]).includes(id)
  );

  const toggleOverflowCapsule = () => {
    if (state.overlay.mode === 'overflow-capsule') {
      window.forAll.closeOverlay();
      return;
    }
    const r = overflowBtnRef.current?.getBoundingClientRect();
    const anchorRight = r ? Math.max(8, Math.round(window.innerWidth - r.right)) : 40;
    const anchorTop = r ? Math.round(r.bottom + 6) : state.tabBarCollapsed ? 44 : 84;
    window.forAll.openOverlay({
      mode: 'overflow-capsule',
      anchorRight,
      anchorTop,
      capsuleTab: 'tools',
    });
  };

  const renderPinnedToolBtn = (toolId: ToolbarToolId) => {
    switch (toolId) {
      case 'optimizer':
        return (
          <button
            key={toolId}
            className="tb-btn"
            title={`Prompt Optimizer (${state.settings.hotkeys.promptOptimizer})`}
            onClick={() => window.forAll.openOverlay({ mode: 'optimizer' })}
          >
            <IconSparkle />
          </button>
        );
      case 'scratchpad':
        return (
          <button
            key={toolId}
            className="tb-btn"
            title={`Cross-AI Scratchpad (${state.settings.hotkeys.scratchpad})`}
            onClick={() => window.forAll.openOverlay({ mode: 'scratchpad' })}
          >
            <IconNote />
          </button>
        );
      case 'history':
        return (
          <button
            key={toolId}
            className="tb-btn"
            title={`Clip & Snip History (${state.settings.hotkeys.history})`}
            onClick={() => window.forAll.openOverlay({ mode: 'history' })}
          >
            <IconHistory />
          </button>
        );
      case 'prompts':
        return (
          <button
            key={toolId}
            className="tb-btn"
            title={`Prompt Library (${state.settings.hotkeys.prompts})`}
            onClick={() => window.forAll.openOverlay({ mode: 'prompts' })}
          >
            <IconBook />
          </button>
        );
      case 'snip':
        return (
          <button
            key={toolId}
            className="tb-btn"
            title={`Snip Screen (${state.settings.hotkeys.snip})`}
            onClick={() => window.forAll.startSnip()}
          >
            <IconScissors />
          </button>
        );
      case 'vault':
        return (
          <button
            key={toolId}
            className={`tb-btn ${state.overlay.mode === 'vault' ? 'active' : ''}`}
            title="File Container — store & paste documents to any AI"
            onClick={() => window.forAll.openOverlay({ mode: 'vault' })}
          >
            <IconVault />
          </button>
        );
      case 'commandPalette':
        return (
          <button
            key={toolId}
            className="tb-btn"
            title={`Command Palette (${state.settings.hotkeys.commandPalette})`}
            onClick={() => window.forAll.openOverlay({ mode: 'command-palette' })}
          >
            <IconCommand />
          </button>
        );
      case 'quickTheme':
        return (
          <button
            key={toolId}
            className="tb-btn"
            title="Quick Theme Switcher"
            onClick={() => {
              const r = overflowBtnRef.current?.getBoundingClientRect();
              window.forAll.openOverlay({
                mode: 'overflow-capsule',
                anchorRight: r ? Math.max(8, Math.round(window.innerWidth - r.right)) : 40,
                anchorTop: r ? Math.round(r.bottom + 6) : state.tabBarCollapsed ? 44 : 84,
                capsuleTab: 'themes',
              });
            }}
          >
            <IconQuickTheme />
          </button>
        );
      case 'miniCompanion':
        return (
          <button
            key={toolId}
            className={`tb-btn ${state.miniMode ? 'active' : ''}`}
            title={state.miniMode ? 'Expand from Mini Companion' : 'Mini Companion Mode (Always on Top)'}
            onClick={() => window.forAll.toggleMiniMode()}
          >
            <IconMiniCompanion />
          </button>
        );
    }
  };

  const renderWinControls = (compact = false) => (
    <div className={`win-controls ${compact ? 'win-controls-toolbar' : ''}`}>
      <button
        className="win-btn"
        title="Minimize"
        onClick={() => window.forAll.minimizeWindow()}
      >
        <svg width="11" height="11" viewBox="0 0 12 12">
          <rect x="1" y="5.5" width="10" height="1.2" fill="currentColor" />
        </svg>
      </button>
      <button
        className="win-btn"
        title={state.isMaximized ? 'Restore' : 'Maximize'}
        onClick={() => window.forAll.toggleMaximizeWindow()}
      >
        {state.isMaximized ? (
          <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2">
            <rect x="3" y="1.5" width="7.5" height="7.5" />
            <path d="M1.5 4v6.5H8" />
          </svg>
        ) : (
          <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2">
            <rect x="1.5" y="1.5" width="9" height="9" />
          </svg>
        )}
      </button>
      <button
        className="win-btn close"
        title="Close For All"
        onClick={() => window.forAll.closeWindow()}
      >
        <IconClose size={12} />
      </button>
    </div>
  );

  const privTotal = state.memory.privateTotalMb || state.memory.totalAppMb;
  const tabsMb = Object.values(state.memory.byInstanceId || {}).reduce((a, b) => a + (b || 0), 0);
  const coreAndUiMb = Math.max(0, privTotal - tabsMb);

  const renderToast = (variant: 'toolbar' | 'float') => {
    if (!state.toast) return null;
    const { toast } = state;
    return (
      <div
        className={`${variant === 'toolbar' ? 'toolbar-toast' : 'float-toast'} ${toast.tone}`}
        role="status"
        aria-live="polite"
      >
        <span className="float-toast-dot" />
        <span className="float-toast-msg">{toast.message}</span>
        {toast.actionLabel && toast.actionUrl && (
          <button
            type="button"
            className="float-toast-action"
            onClick={() => {
              if (toast.actionUrl === 'internal:updates') {
                window.forAll.openOverlay({ mode: 'settings', settingsTab: 'updates' });
              } else {
                window.forAll.openInChrome(toast.actionUrl!);
              }
              window.forAll.dismissToast();
            }}
          >
            {toast.actionLabel}
          </button>
        )}
        <button
          type="button"
          className="float-toast-close"
          title="Dismiss"
          onClick={() => window.forAll.dismissToast()}
        >
          <IconClose size={11} />
        </button>
      </div>
    );
  };

  return (
    <div
      className={`shell-root ${state.tabBarCollapsed ? 'tab-bar-collapsed' : ''} ${state.miniMode ? 'mini-mode' : ''} ${overlayOpen ? 'overlay-open' : ''} ${barAnimating ? 'is-bar-animating' : ''}`}
    >
      {/* ── Unclipped App Icon (∀ hops into toolbar & flips to A when hiding the upper bar) ── */}
      <button
        ref={brandBtnRef}
        type="button"
        className="brand-mark"
        aria-label={state.tabBarCollapsed ? 'Show tab bar' : 'Hide tab bar'}
        aria-pressed={state.tabBarCollapsed}
        title={state.tabBarCollapsed ? 'Show Tab Bar' : 'Hide Tab Bar (click again to restore)'}
        onClick={() => window.forAll.toggleTabBar()}
      >
        <span ref={brandGlyphRef} className="brand-mark-glyph">
          <IconForAll size={16} />
        </span>
      </button>

      {/* ── Top Browser-Style Tab Strip (warm espresso silhouette) ── */}
      <div
        ref={tabStripRef}
        className={`tab-strip ${state.useSystemFrame ? 'system-frame' : ''}`}
        onDoubleClick={(e) => {
          if (state.useSystemFrame) return;
          if ((e.target as HTMLElement).classList.contains('tab-strip') || (e.target as HTMLElement).classList.contains('tabs-scroll')) {
            window.forAll.toggleMaximizeWindow();
          }
        }}
      >
        <div className="brand-mark-spacer" aria-hidden="true" />

        <div ref={tabsScrollRef} className="tabs-scroll">
          {state.topTabs.map((tab, idx) => {
            const isActive = activeTab?.id === tab.id;
            const nextIsActive = state.topTabs[idx + 1]?.id === activeTab?.id;
            const showSep = !isActive && !nextIsActive && idx < state.topTabs.length - 1;

            if (tab.kind === 'single') {
              const inst = instanceMap.get(tab.instanceId);
              if (!inst) return null;
              return (
                <div
                  key={tab.id}
                  className={`tab-wrap ${isActive ? 'is-active' : ''} ${dragOverIdx === idx ? 'drag-over' : ''}`}
                  draggable
                  onDragStart={() => setDragTabIdx(idx)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverIdx(idx);
                  }}
                  onDragLeave={() => setDragOverIdx(null)}
                  onDrop={() => {
                    if (dragTabIdx !== null && dragTabIdx !== idx) {
                      window.forAll.reorderTopTabs(dragTabIdx, idx);
                    }
                    setDragTabIdx(null);
                    setDragOverIdx(null);
                  }}
                  onDragEnd={() => {
                    setDragTabIdx(null);
                    setDragOverIdx(null);
                  }}
                >
                  <div
                    className="tab-item"
                    title={`${inst.lastTitle}${inst.memoryMb ? ` · ${inst.memoryMb} MB` : ''}${inst.hibernated ? ' (Hibernated)' : ''}`}
                    onClick={() => window.forAll.activateTopTab(tab.id)}
                    onMouseDown={(e) => {
                      if (e.button === 1) {
                        e.preventDefault();
                        window.forAll.closeTopTab(tab.id);
                      }
                    }}
                  >
                    {(() => {
                      const fallbackLogo = getProviderLogo(inst.providerId);
                      const imgSrc =
                        inst.faviconUrl && !brokenFavicons[inst.faviconUrl]
                          ? inst.faviconUrl
                          : fallbackLogo;
                      return (
                        <div
                          className={`tab-icon ${imgSrc && imgSrc === fallbackLogo ? 'has-logo' : ''} ${inst.providerId === 'codex' ? 'has-logo-codex' : ''}`}
                          style={{
                            background: imgSrc ? undefined : inst.accent,
                          }}
                        >
                          {imgSrc ? (
                            <img
                              src={imgSrc}
                              alt=""
                              onError={() => {
                                if (inst.faviconUrl && imgSrc === inst.faviconUrl) {
                                  setBrokenFavicons((prev) => ({
                                    ...prev,
                                    [inst.faviconUrl!]: true,
                                  }));
                                }
                              }}
                            />
                          ) : (
                            inst.name.slice(0, 1).toUpperCase()
                          )}
                        </div>
                      );
                    })()}
                    <span className="tab-title">{inst.lastTitle || inst.name}</span>
                    {inst.hibernated && <span className="tab-sleep-dot" title="Hibernated (click to wake)" />}
                    {inst.audioPlaying && (
                      <button
                        className="tab-close"
                        title={inst.muted ? 'Unmute' : 'Mute'}
                        onClick={(e) => {
                          e.stopPropagation();
                          window.forAll.navAction(inst.id, 'toggleMute');
                        }}
                      >
                        <IconVolume muted={inst.muted} size={12} />
                      </button>
                    )}
                    <button
                      className="tab-close"
                      title="Close tab (Ctrl+W)"
                      onClick={(e) => {
                        e.stopPropagation();
                        window.forAll.closeTopTab(tab.id);
                      }}
                    >
                      <IconClose size={11} />
                    </button>
                  </div>
                  {showSep && <span className="tab-sep" />}
                </div>
              );
            }

            // Workspace tab
            const slotColors = tab.slotInstanceIds
              .slice(0, LAYOUT_SLOT_COUNT[tab.layout])
              .map((id) => (id ? instanceMap.get(id)?.accent : undefined))
              .filter(Boolean) as string[];

            return (
              <div
                key={tab.id}
                className={`tab-wrap workspace-tab ${isActive ? 'is-active' : ''} ${dragOverIdx === idx ? 'drag-over' : ''}`}
                draggable
                onDragStart={() => setDragTabIdx(idx)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverIdx(idx);
                }}
                onDragLeave={() => setDragOverIdx(null)}
                onDrop={() => {
                  if (dragTabIdx !== null && dragTabIdx !== idx) {
                    window.forAll.reorderTopTabs(dragTabIdx, idx);
                  }
                  setDragTabIdx(null);
                  setDragOverIdx(null);
                }}
                onDragEnd={() => {
                  setDragTabIdx(null);
                  setDragOverIdx(null);
                }}
              >
                <div
                  className="tab-item"
                  title={`Split Workspace: ${tab.name}`}
                  onClick={() => window.forAll.activateTopTab(tab.id)}
                  onMouseDown={(e) => {
                    if (e.button === 1) {
                      e.preventDefault();
                      window.forAll.closeTopTab(tab.id);
                    }
                  }}
                >
                  <span className="tab-ws-badge">
                    <IconLayout mode={tab.layout} size={14} />
                    {tab.locked && <IconLock locked size={11} />}
                  </span>
                  {editingWsId === tab.id ? (
                    <input
                      autoFocus
                      className="url-input"
                      style={{ fontSize: 12, padding: '0 4px', background: 'var(--input-bg)', borderRadius: 5 }}
                      value={editingWsName}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setEditingWsName(e.target.value)}
                      onBlur={() => {
                        if (skipRenameBlurRef.current) {
                          skipRenameBlurRef.current = false;
                          return;
                        }
                        if (editingWsName.trim()) {
                          window.forAll.renameWorkspace(tab.id, editingWsName.trim());
                        }
                        setEditingWsId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          skipRenameBlurRef.current = true;
                          if (editingWsName.trim()) {
                            window.forAll.renameWorkspace(tab.id, editingWsName.trim());
                          }
                          setEditingWsId(null);
                        } else if (e.key === 'Escape') {
                          skipRenameBlurRef.current = true;
                          setEditingWsId(null);
                        }
                      }}
                    />
                  ) : (
                    <span
                      className="tab-title"
                      title="Double-click to rename workspace"
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setEditingWsId(tab.id);
                        setEditingWsName(tab.name);
                      }}
                    >
                      {tab.name}
                    </span>
                  )}
                  <span className="tab-ws-dots">
                    {slotColors.slice(0, 4).map((c, i) => (
                      <span key={i} className="tab-ws-dot" style={{ background: c }} />
                    ))}
                  </span>
                  <button
                    className="tab-close"
                    title="Close workspace tab"
                    onClick={(e) => {
                      e.stopPropagation();
                      window.forAll.closeTopTab(tab.id);
                    }}
                  >
                    <IconClose size={11} />
                  </button>
                </div>
                {showSep && <span className="tab-sep" />}
              </div>
            );
          })}

          <button
            className="tab-add-btn"
            title="New AI Tab or Workspace (Ctrl+T)"
            onClick={() => window.forAll.openOverlay({ mode: 'launcher' })}
          >
            <IconPlus size={15} />
          </button>
        </div>

        {!state.useSystemFrame && (
          <>
            <div className="drag-spacer" />
            {renderWinControls(false)}
          </>
        )}
      </div>

      {/* ── Compact Toolbar ── */}
      <div ref={toolbarRef} className="toolbar">
        <div ref={brandDockRef} className="tb-brand-dock" aria-hidden="true" />
        <div ref={navGroupRef} className="tb-group">
          <button
            className="tb-btn"
            disabled={!focusedInst || !focusedInst.canGoBack}
            title="Back"
            onClick={() => focusedInst && window.forAll.navAction(focusedInst.id, 'back')}
          >
            <IconBack />
          </button>
          <button
            className="tb-btn"
            disabled={!focusedInst || !focusedInst.canGoForward}
            title="Forward"
            onClick={() => focusedInst && window.forAll.navAction(focusedInst.id, 'forward')}
          >
            <IconForward />
          </button>
          <button
            className="tb-btn"
            disabled={!focusedInst}
            title="Reload (Ctrl+R)"
            onClick={() => focusedInst && window.forAll.navAction(focusedInst.id, 'reload')}
          >
            <IconReload />
          </button>
          <button
            className="tb-btn"
            disabled={!focusedInst}
            title="Provider Home"
            onClick={() => focusedInst && window.forAll.navAction(focusedInst.id, 'home')}
          >
            <IconHome />
          </button>
        </div>

        <form
          ref={urlBarRef}
          className="url-bar"
          onSubmit={(e) => {
            e.preventDefault();
            if (focusedInst && urlDraft.trim()) {
              window.forAll.navigateToUrl(focusedInst.id, urlDraft.trim());
              (document.activeElement as HTMLElement)?.blur();
            }
          }}
        >
          <span
            className="url-dot"
            style={{ background: focusedInst?.accent || 'var(--text-muted)' }}
          />
          <input
            className="url-input"
            value={urlDraft}
            placeholder={focusedInst ? focusedInst.url : 'Open an AI tab or workspace...'}
            onFocus={() => setUrlFocused(true)}
            onBlur={() => setUrlFocused(false)}
            onChange={(e) => setUrlDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                if (focusedInst) setUrlDraft(focusedInst.url);
                (e.currentTarget as HTMLElement).blur();
              }
            }}
          />
          {focusedInst && (focusedInst.providerId === 'gemini' || focusedInst.googleLoginBlocked) && (
            <button
              type="button"
              className="url-chrome-btn"
              title="Open in Chrome Window (required for Google Sign-In)"
              onClick={() => window.forAll.openInChrome(focusedInst.url)}
            >
              Open in Chrome
            </button>
          )}
        </form>

        {/* Single / Dual / Triple / Quad Quick Switch */}
        <div className="mode-switch" title="Switch View Mode (Ctrl+Shift+1..4)">
          <button
            className={`mode-btn ${!isWs ? 'active' : ''}`}
            title="Individual Tab Mode (Ctrl+Shift+1)"
            onClick={() => window.forAll.switchModeQuick('single')}
          >
            <IconLayout mode="single" size={13} />
          </button>
          <button
            className={`mode-btn ${activeWs?.layout === 'dual' ? 'active' : ''}`}
            title="Dual Tile (Ctrl+Shift+2)"
            onClick={() => window.forAll.switchModeQuick('dual')}
          >
            <IconLayout mode="dual" size={13} />
          </button>
          <button
            className={`mode-btn ${activeWs?.layout === 'triple-cols' ? 'active' : ''}`}
            title="Triple Tile — 3 Columns (Ctrl+Shift+3)"
            onClick={() => window.forAll.switchModeQuick('triple-cols')}
          >
            <IconLayout mode="triple-cols" size={13} />
          </button>
          <button
            className={`mode-btn ${activeWs?.layout === 'triple-main-right' ? 'active' : ''}`}
            title="Triple Tile — Main + 2 Stacked"
            onClick={() => window.forAll.switchModeQuick('triple-main-right')}
          >
            <IconLayout mode="triple-main-right" size={13} />
          </button>
          <button
            className={`mode-btn ${activeWs?.layout === 'quad' ? 'active' : ''}`}
            title="Quad Tile — 2×2 (Ctrl+Shift+4)"
            onClick={() => window.forAll.switchModeQuick('quad')}
          >
            <IconLayout mode="quad" size={13} />
          </button>
        </div>

        <div className="tb-group">
          {isWs && activeWs && (
            <>
              <button
                className={`tb-btn ${activeWs.locked ? 'active' : ''}`}
                title={activeWs.locked ? 'Unlock Workspace Dividers' : 'Lock Workspace Dividers'}
                onClick={() => window.forAll.toggleWorkspaceLock(activeWs.id)}
              >
                <IconLock locked={activeWs.locked} size={13} />
              </button>
              <button
                className={`tb-btn ${state.syncScrollActive ? 'active' : ''}`}
                title={state.syncScrollActive ? 'Disable Sync Scroll' : 'Sync Scroll Across Split Panes'}
                onClick={() => window.forAll.toggleSyncScroll()}
              >
                <IconSyncScroll />
              </button>
              <button
                className={`tb-btn ${state.broadcastOpen ? 'active' : ''}`}
                title={`Broadcast Prompt Bar (${state.settings.hotkeys.broadcast})`}
                onClick={() => window.forAll.toggleBroadcastBar()}
              >
                <IconBroadcast />
              </button>
            </>
          )}
          {pinnedIds.map((id) => renderPinnedToolBtn(id))}
          <button
            ref={overflowBtnRef}
            className={`tb-btn tb-overflow-trig ${state.overlay.mode === 'overflow-capsule' ? 'active' : ''}`}
            aria-expanded={state.overlay.mode === 'overflow-capsule'}
            title="More Tools (Scratchpad, Library, History, Commands, Themes, Mini)"
            onClick={toggleOverflowCapsule}
          >
            <IconChevronOverflow />
          </button>
          {backgroundAudioInst && (
            <button
              type="button"
              className={`tb-btn audio-bg-badge ${backgroundAudioInst.muted ? '' : 'active'}`}
              title={`Playing in background: ${backgroundAudioInst.lastTitle || backgroundAudioInst.name} — click to switch`}
              onClick={() => window.forAll.promoteInstanceToSingle(backgroundAudioInst.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                window.forAll.navAction(backgroundAudioInst.id, 'toggleMute');
              }}
            >
              <IconAudioEQ size={13} />
            </button>
          )}
          {activeTab?.kind === 'single' && zoomFlashPct !== null && (
            <span className="zoom-flash-pill" aria-live="polite">
              {zoomFlashPct}%
            </span>
          )}
          {state.settings.showMemoryPill && state.memory.totalAppMb > 0 && (
            <button
              type="button"
              className={`mem-pill ${privTotal > 1500 ? 'warn' : ''} ${optimizingMem ? 'optimizing' : ''} ${memFlashText ? 'cleaned' : ''}`}
              disabled={optimizingMem}
              aria-busy={optimizingMem}
              title={`RAM: ${privTotal} MB (Core + UI: ${coreAndUiMb} MB · AI Tabs: ${tabsMb} MB · Working set: ${state.memory.totalAppMb} MB) — click to sleep hidden tabs, purge V8/Blink heaps & clear caches`}
              onClick={handleOptimizeMemory}
            >
              {optimizingMem
                ? 'Optimizing…'
                : memFlashText
                  ? memFlashText
                  : `${privTotal} MB`}
            </button>
          )}
          {state.miniMode && (
            <button
              type="button"
              className="tb-btn tb-mini-exit active"
              title="Expand back from Mini Companion Mode"
              onClick={() => window.forAll.toggleMiniMode(false)}
            >
              <IconExpand size={13} />
            </button>
          )}
          <button
            className="tb-btn tb-settings-btn"
            title={
              state.update?.status === 'available' || state.update?.status === 'ready'
                ? `Settings, Themes & Update v${state.update.latestVersion} available!`
                : 'Settings, Themes & Updates'
            }
            onClick={() => window.forAll.openOverlay({ mode: 'settings' })}
          >
            <IconSettings />
            {(state.update?.status === 'available' || state.update?.status === 'ready') && (
              <span className="tb-update-dot" aria-label="Update available" />
            )}
          </button>
        </div>
        {!state.useSystemFrame && state.tabBarCollapsed && renderWinControls(true)}
        {!overlayOpen && renderToast('toolbar')}
      </div>

      {focusedInst?.isLoading && <div className="loading-bar" />}

      {/* ── Find Bar (always mounted for buttery open + close animation!) ── */}
      <form
        className={`find-bar ${state.findBarOpen ? 'is-open' : 'is-closed'}`}
        onSubmit={(e) => {
          e.preventDefault();
          if (focusedInst && findDraft) {
            window.forAll.findInPage(focusedInst.id, findDraft, true);
          }
        }}
      >
        <input
          ref={findRef}
          className="find-input"
          placeholder="Find in active pane..."
          value={findDraft}
          onChange={(e) => {
            setFindDraft(e.target.value);
            if (focusedInst) {
              if (e.target.value) window.forAll.findInPage(focusedInst.id, e.target.value, true);
              else window.forAll.stopFindInPage(focusedInst.id);
            }
          }}
        />
        <button
          type="button"
          className="tb-btn"
          onClick={() => focusedInst && findDraft && window.forAll.findInPage(focusedInst.id, findDraft, false)}
        >
          Prev
        </button>
        <button
          type="button"
          className="tb-btn"
          onClick={() => focusedInst && findDraft && window.forAll.findInPage(focusedInst.id, findDraft, true)}
        >
          Next
        </button>
        <button
          type="button"
          className="tb-btn"
          onClick={() => {
            if (focusedInst) window.forAll.stopFindInPage(focusedInst.id);
            window.forAll.toggleFindBar(false);
          }}
        >
          <IconClose />
        </button>
      </form>

      {/* ── Empty State (no tabs open) ── */}
      {!activeTab && (
        <div className="shell-empty-state">
          <IconForAll size={44} />
          <div style={{ fontSize: 18, fontWeight: 600 }}>For All</div>
          <div style={{ color: 'var(--text-secondary)', maxWidth: 420, textAlign: 'center' }}>
            Open any AI website in its own persistent session, or launch a Dual, Triple, or Quad split workspace.
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              className="primary-btn"
              onClick={() => window.forAll.openOverlay({ mode: 'launcher' })}
            >
              <IconPlus size={14} /> Open AI Tab
            </button>
            <button
              className="slot-pick-chip"
              onClick={() => window.forAll.createWorkspace({ layout: 'dual' })}
            >
              <IconLayout mode="dual" /> Dual Split
            </button>
            <button
              className="slot-pick-chip"
              onClick={() => window.forAll.createWorkspace({ layout: 'quad' })}
            >
              <IconLayout mode="quad" /> Quad Split
            </button>
          </div>
        </div>
      )}

      {/* ── Single Tab Hibernated Fallback ── */}
      {activeTab?.kind === 'single' && (() => {
        const inst = instanceMap.get(activeTab.instanceId);
        if (!inst?.hibernated) return null;
        return (
          <div
            className="hibernated-banner"
            style={{
              left: singleRect.x,
              top: singleRect.y,
              width: singleRect.width,
              height: singleRect.height,
            }}
          >
            <IconMoon size={28} />
            <div style={{ fontSize: 15, fontWeight: 600 }}>{inst.name} is hibernated to save RAM</div>
            <button className="primary-btn" onClick={() => window.forAll.wakeInstance(inst.id)}>
              Wake Tab
            </button>
          </div>
        );
      })()}

      {/* ── Split Workspace Headers, Empty Slots & Draggable Dividers ── */}
      {activeWs && workspaceLayout && (
        <>
          {workspaceLayout.slots.map((slot) => {
            const instId = activeWs.slotInstanceIds[slot.index];
            const inst = instId ? instanceMap.get(instId) : undefined;
            const isFocused = Boolean(inst && state.focusedInstanceId === inst.id);

            return (
              <React.Fragment key={`slot-${slot.index}`}>
                <div
                  className={`tile-header ${isFocused ? 'focused' : ''}`}
                  style={{
                    left: slot.headerRect.x,
                    top: slot.headerRect.y,
                    width: slot.headerRect.width,
                    height: slot.headerRect.height,
                  }}
                  onClick={() => inst && window.forAll.focusInstance(inst.id)}
                >
                  <span
                    className="tile-dot"
                    style={{ background: inst?.accent || 'var(--text-muted)' }}
                  />
                  <span className="tile-title">
                    {inst ? inst.lastTitle || inst.name : `Empty Slot ${slot.index + 1}`}
                  </span>
                  {inst && slot.headerRect.width >= 310 && (
                    <span className="tile-zoom-pill" onClick={(e) => e.stopPropagation()}>
                      <button
                        className="tile-zoom-btn"
                        title="Zoom out"
                        onClick={() => window.forAll.navAction(inst.id, 'zoomOut')}
                      >
                        −
                      </button>
                      <button
                        className="tile-zoom-val"
                        title="Reset zoom to 100%"
                        onClick={() => window.forAll.navAction(inst.id, 'zoomReset')}
                      >
                        {Math.round((inst.zoomFactor || 1) * 100)}%
                      </button>
                      <button
                        className="tile-zoom-btn"
                        title="Zoom in"
                        onClick={() => window.forAll.navAction(inst.id, 'zoomIn')}
                      >
                        +
                      </button>
                    </span>
                  )}
                  {inst?.memoryMb ? <span className="tile-mem">{inst.memoryMb}M</span> : null}
                  {inst?.providerId === 'gemini' && (
                    <button
                      className="tile-action"
                      title="Open Gemini in Chrome Window"
                      onClick={(e) => {
                        e.stopPropagation();
                        window.forAll.openInChrome(inst.url);
                      }}
                    >
                      <IconExternal size={12} />
                    </button>
                  )}
                  <button
                    className="tile-action"
                    title="Choose or swap AI for this slot"
                    onClick={(e) => {
                      e.stopPropagation();
                      window.forAll.openOverlay({
                        mode: 'slot-picker',
                        workspaceId: activeWs.id,
                        slotIndex: slot.index,
                      });
                    }}
                  >
                    <IconSwap size={12} />
                  </button>
                  {inst && (
                    <>
                      <button
                        className="tile-action"
                        title="Reload pane"
                        onClick={(e) => {
                          e.stopPropagation();
                          window.forAll.navAction(inst.id, 'reload');
                        }}
                      >
                        <IconReload size={11} />
                      </button>
                      <button
                        className="tile-action"
                        title="Open in Individual Tab Mode"
                        onClick={(e) => {
                          e.stopPropagation();
                          window.forAll.promoteInstanceToSingle(inst.id);
                        }}
                      >
                        <IconExpand size={11} />
                      </button>
                      <button
                        className={`tile-action ${inst.darkCss ? 'active' : ''}`}
                        title={inst.darkCss ? 'Disable Dark CSS override' : 'Force Dark CSS override'}
                        onClick={(e) => {
                          e.stopPropagation();
                          window.forAll.toggleDarkCss(inst.id);
                        }}
                      >
                        <IconDarkCss size={11} />
                      </button>
                      <button
                        className="tile-action"
                        title="Hibernate pane to save RAM"
                        onClick={(e) => {
                          e.stopPropagation();
                          window.forAll.hibernateInstance(inst.id);
                        }}
                      >
                        <IconMoon size={11} />
                      </button>
                      <button
                        className="tile-action"
                        title="Remove from slot"
                        onClick={(e) => {
                          e.stopPropagation();
                          window.forAll.assignSlot(activeWs.id, slot.index, null);
                        }}
                      >
                        <IconClose size={11} />
                      </button>
                    </>
                  )}
                </div>

                {!inst && (
                  <div
                    className="empty-slot-card"
                    style={{
                      left: slot.webRect.x,
                      top: slot.webRect.y,
                      width: slot.webRect.width,
                      height: slot.webRect.height,
                    }}
                  >
                    <div className="empty-slot-title">Assign an AI to Slot {slot.index + 1}</div>
                    <div className="empty-slot-grid">
                      {state.instances
                        .filter((x) => !activeWs.slotInstanceIds.slice(0, visibleCount).includes(x.id))
                        .slice(0, 4)
                        .map((openInst) => (
                          <button
                            key={openInst.id}
                            className="slot-pick-chip"
                            onClick={() => window.forAll.assignSlot(activeWs.id, slot.index, openInst.id)}
                          >
                            <span className="tile-dot" style={{ background: openInst.accent }} />
                            Reuse {openInst.name}
                          </button>
                        ))}
                      {DEFAULT_PROVIDERS.slice(0, 5).map((p) => (
                        <button
                          key={p.id}
                          className="slot-pick-chip"
                          onClick={() =>
                            window.forAll.createAiTab(p.id, {
                              assignWorkspaceSlot: { workspaceId: activeWs.id, slotIndex: slot.index },
                            })
                          }
                        >
                          <span className="tile-dot" style={{ background: p.accent }} />
                          {p.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {inst?.hibernated && (
                  <div
                    className="hibernated-banner"
                    style={{
                      left: slot.webRect.x,
                      top: slot.webRect.y,
                      width: slot.webRect.width,
                      height: slot.webRect.height,
                    }}
                  >
                    <IconMoon size={22} />
                    <span>{inst.name} is hibernated</span>
                    <button
                      className="primary-btn"
                      onClick={() => window.forAll.wakeInstance(inst.id)}
                    >
                      Wake Pane
                    </button>
                  </div>
                )}
              </React.Fragment>
            );
          })}

          {/* Physical 6px gutters exposed between native WebContentsViews */}
          {workspaceLayout.dividers.map((div) =>
            div.axis === 'xy' ? (
              <div
                key={div.id}
                className={`divider-crosshair ${activeWs.locked ? 'is-locked' : ''}`}
                title={activeWs.locked ? 'Layout locked — unlock in toolbar to resize' : 'Drag to resize all 4 panes · Double-click to reset'}
                style={{
                  left: div.rect.x,
                  top: div.rect.y,
                  width: div.rect.width,
                  height: div.rect.height,
                  cursor: activeWs.locked ? 'default' : div.cursor,
                }}
                onPointerDown={(e) => {
                  if (activeWs.locked) return;
                  e.preventDefault();
                  window.forAll.startDividerDrag(div.id, div.cursor);
                }}
                onDoubleClick={() => !activeWs.locked && window.forAll.resetDivider(activeWs.id, div.id)}
              />
            ) : (
              <div
                key={div.id}
                className={`divider-gutter axis-${div.axis} ${activeWs.locked ? 'is-locked' : ''}`}
                title={activeWs.locked ? 'Layout locked — unlock in toolbar to resize' : 'Drag to resize · Double-click to reset'}
                style={{
                  left: div.rect.x,
                  top: div.rect.y,
                  width: div.rect.width,
                  height: div.rect.height,
                  cursor: activeWs.locked ? 'default' : div.cursor,
                }}
                onPointerDown={(e) => {
                  if (activeWs.locked) return;
                  e.preventDefault();
                  window.forAll.startDividerDrag(div.id, div.cursor);
                }}
                onDoubleClick={() => !activeWs.locked && window.forAll.resetDivider(activeWs.id, div.id)}
              />
            )
          )}
        </>
      )}

      {/* ── Broadcast Prompt Bar (always mounted for buttery open + close animation!) ── */}
      <div className={`broadcast-bar ${isWs && state.broadcastOpen ? 'is-open' : 'is-closed'}`}>
        <div className="broadcast-targets">
          {visibleIds.map((id) => {
            const inst = instanceMap.get(id);
            if (!inst) return null;
            const on = state.broadcastTargets.includes(id);
            return (
              <button
                key={id}
                className={`broadcast-chip ${on ? 'on' : ''}`}
                onClick={() => {
                  const next = on
                    ? state.broadcastTargets.filter((x) => x !== id)
                    : [...state.broadcastTargets, id];
                  window.forAll.setBroadcastTargets(next);
                }}
              >
                <span className="tile-dot" style={{ background: inst.accent }} />
                {inst.name}
              </button>
            );
          })}
        </div>
        <div className="broadcast-input-wrap">
          {isWs && state.broadcastOpen && slashMatches.length > 0 && (
            <div className="slash-suggest-strip">
              {slashMatches.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="slash-chip"
                  title={p.description}
                  onClick={() =>
                    setBroadcastDraft(expandSlashPrompt(broadcastDraft, p, state.settings.promptVars))
                  }
                >
                  /{getSlashSlug(p)}
                </button>
              ))}
            </div>
          )}
          <input
            className="broadcast-input"
            placeholder="Type one prompt (or /slash template) → pastes into selected panes..."
            value={broadcastDraft}
            onChange={(e) => setBroadcastDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Tab' && slashMatches.length > 0) {
                e.preventDefault();
                setBroadcastDraft(
                  expandSlashPrompt(broadcastDraft, slashMatches[0], state.settings.promptVars)
                );
                return;
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleBroadcastSend();
              }
            }}
          />
        </div>
        <button
          type="button"
          className={`broadcast-chip ${state.settings.broadcastAutoSend ? 'on' : ''}`}
          title="When ON, presses Enter automatically after pasting into each pane"
          onClick={() =>
            window.forAll.updateSettings({
              broadcastAutoSend: !state.settings.broadcastAutoSend,
            })
          }
        >
          Auto-Send: {state.settings.broadcastAutoSend ? 'On' : 'Off'}
        </button>
        <button className="primary-btn" onClick={handleBroadcastSend}>
          <IconBroadcast size={12} /> {state.settings.broadcastAutoSend ? 'Paste & Send' : 'Paste to Selected'}
        </button>
        <button
          className="tb-btn"
          title="Close Broadcast Bar"
          onClick={() => window.forAll.toggleBroadcastBar(false)}
        >
          <IconClose />
        </button>
      </div>

      {/* Inline zero-flicker drag shield (never mounts LazyOverlayApp or flashes a backdrop on divider click) */}
      {isDragShield && <DragShieldInline cursor={state.overlay.cursor || 'col-resize'} />}

      {/* Lazy-loaded Overlay / Vault / Settings / Capsule inside the same renderer process (saves ~230 MB PSS!) */}
      {overlayOpen && (
        <Suspense fallback={null}>
          <LazyOverlayApp hostState={state} />
        </Suspense>
      )}
      {overlayOpen && renderToast('float')}
    </div>
  );
};
