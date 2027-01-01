import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Rect } from '../../shared/types';
import { resolveAnimationsMode, useSystemReducedMotion } from '../shared/useThemeVars';

type ToolId = 'crop' | 'arrow' | 'box' | 'pen' | 'blur' | 'text';

type Annotation =
  | { kind: 'arrow'; color: string; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'box'; color: string; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'pen'; color: string; points: Array<{ x: number; y: number }> }
  | { kind: 'blur'; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'text'; color: string; x: number; y: number; text: string };

const COLORS = ['#ff4d4f', '#facc15', '#22c55e', '#38bdf8', '#ffffff', '#111111'];

export const SnipWindowApp: React.FC = () => {
  const [frame, setFrame] = useState<{ dataUrl: string; width: number; height: number } | null>(null);
  const [cropStart, setCropStart] = useState<{ x: number; y: number } | null>(null);
  const [cropCurr, setCropCurr] = useState<{ x: number; y: number } | null>(null);
  const [cropping, setCropping] = useState(false);

  const [tool, setTool] = useState<ToolId>('crop');
  const [color, setColor] = useState('#ff4d4f');
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [draft, setDraft] = useState<Annotation | null>(null);
  const [textPos, setTextPos] = useState<{ x: number; y: number } | null>(null);
  const [textVal, setTextVal] = useState('');

  const imgRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const committingRef = useRef(false);
  const croppingRef = useRef(false);
  croppingRef.current = cropping;
  const draftRef = useRef<Annotation | null>(null);
  draftRef.current = draft;
  const [viewport, setViewport] = useState({
    width: window.innerWidth,
    height: window.innerHeight,
  });
  const [toolbarSize, setToolbarSize] = useState({ width: 620, height: 86 });

  useEffect(() => {
    const onResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    const onMove = (e: MouseEvent) => {
      if (croppingRef.current) {
        setCropCurr({ x: e.clientX, y: e.clientY });
        return;
      }
      const cur = draftRef.current;
      if (!cur) return;
      if (cur.kind === 'pen') {
        setDraft({ ...cur, points: [...cur.points, { x: e.clientX, y: e.clientY }] });
      } else if (cur.kind === 'arrow' || cur.kind === 'box' || cur.kind === 'blur') {
        setDraft({ ...cur, x2: e.clientX, y2: e.clientY });
      }
    };
    const onUp = () => {
      setCropping(false);
      const finished = draftRef.current;
      if (finished) {
        draftRef.current = null;
        setDraft(null);
        setAnnotations((list) => [...list, finished]);
      }
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  const osReduced = useSystemReducedMotion();
  const [animPrefs, setAnimPrefs] = useState<{ animations: boolean; animationsMode?: 'on' | 'system' | 'off'; lowEndMode: boolean }>({
    animations: true,
    animationsMode: 'on',
    lowEndMode: false,
  });

  useEffect(() => {
    window.forAll.getState?.().then((s) => {
      if (!s?.settings) return;
      setAnimPrefs({
        animations: s.settings.animations ?? true,
        animationsMode: s.settings.animationsMode,
        lowEndMode: s.settings.lowEndMode ?? false,
      });
    }).catch(() => {});
    const unState = window.forAll.onStateChanged?.((s) => {
      if (!s?.settings) return;
      setAnimPrefs({
        animations: s.settings.animations ?? true,
        animationsMode: s.settings.animationsMode,
        lowEndMode: s.settings.lowEndMode ?? false,
      });
    });
    return () => {
      unState?.();
    };
  }, []);

  useEffect(() => {
    const mode = resolveAnimationsMode(animPrefs.animations, animPrefs.animationsMode);
    const effectiveOn = !animPrefs.lowEndMode && (mode === 'on' || (mode === 'system' && !osReduced));
    const root = document.documentElement;
    root.setAttribute('data-anim-mode', mode);
    root.setAttribute('data-anim', effectiveOn ? 'on' : 'off');
    root.setAttribute('data-low-end', animPrefs.lowEndMode ? 'on' : 'off');
  }, [animPrefs, osReduced]);

  useEffect(() => {
    window.forAll.getSnipFrame().then((f) => {
      if (f) setFrame(f);
    });
    return window.forAll.onSnipFrame((f) => {
      committingRef.current = false;
      setFrame(f);
      setCropStart(null);
      setCropCurr(null);
      setAnnotations([]);
      setDraft(null);
      setTextPos(null);
      setTool('crop');
    });
  }, []);

  const rect = useMemo(
    () => (cropStart && cropCurr ? computeRect(cropStart, cropCurr, viewport.width, viewport.height) : null),
    [cropStart, cropCurr, viewport]
  );

  // Redraw annotation preview layer with crisp HiDPI scaling
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.round(viewport.width * dpr);
    canvas.height = Math.round(viewport.height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, viewport.width, viewport.height);

    const all = draft ? [...annotations, draft] : annotations;
    const img = imgRef.current;
    for (const a of all) {
      drawAnnotation(ctx, a, img, false, viewport.width, viewport.height);
    }
  }, [annotations, draft, frame, viewport]);

  useEffect(() => {
    if (textPos) setTimeout(() => textInputRef.current?.focus(), 20);
  }, [textPos]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (textPos) return;
      if (e.key === 'Escape') {
        window.forAll.cancelSnip();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        setAnnotations((prev) => prev.slice(0, -1));
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && rect) {
        e.preventDefault();
        exportAndCommit('copy');
      } else if (e.key === 'Enter' && rect) {
        exportAndCommit('paste');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rect, annotations, textPos, frame, textVal, color, viewport]);

  const exportAndCommit = async (action: 'copy' | 'paste' | 'save') => {
    if (!rect || committingRef.current) return;
    committingRef.current = true;
    const finalAnnotations: Annotation[] =
      textPos && textVal.trim()
        ? [...annotations, { kind: 'text', color, x: textPos.x, y: textPos.y, text: textVal.trim() }]
        : annotations;
    if (textPos) {
      setTextPos(null);
      setTextVal('');
    }
    // Map viewport CSS coordinates into captured frame coordinates so crops stay exact even if the overlay window size differs from display.bounds
    const frameW = frame?.width || viewport.width;
    const frameH = frame?.height || viewport.height;
    const frameScaleX = frameW / Math.max(1, viewport.width);
    const frameScaleY = frameH / Math.max(1, viewport.height);
    const cropInFrame: Rect = {
      x: rect.x * frameScaleX,
      y: rect.y * frameScaleY,
      width: rect.width * frameScaleX,
      height: rect.height * frameScaleY,
    };

    let annotatedDataUrl: string | undefined;
    if (finalAnnotations.length > 0 && imgRef.current && imgRef.current.complete) {
      const img = imgRef.current;
      const scaleX = img.naturalWidth / Math.max(1, viewport.width);
      const scaleY = img.naturalHeight / Math.max(1, viewport.height);

      const full = document.createElement('canvas');
      full.width = img.naturalWidth;
      full.height = img.naturalHeight;
      const fctx = full.getContext('2d');
      if (fctx) {
        fctx.drawImage(img, 0, 0);
        fctx.save();
        fctx.scale(scaleX, scaleY);
        for (const a of finalAnnotations) {
          drawAnnotation(fctx, a, img, true, viewport.width, viewport.height);
        }
        fctx.restore();

        const cropX = Math.max(0, Math.min(img.naturalWidth - 1, Math.round(rect.x * scaleX)));
        const cropY = Math.max(0, Math.min(img.naturalHeight - 1, Math.round(rect.y * scaleY)));
        const cropW = Math.max(1, Math.min(img.naturalWidth - cropX, Math.round(rect.width * scaleX)));
        const cropH = Math.max(1, Math.min(img.naturalHeight - cropY, Math.round(rect.height * scaleY)));
        const out = document.createElement('canvas');
        out.width = cropW;
        out.height = cropH;
        const octx = out.getContext('2d');
        if (octx) {
          octx.drawImage(full, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
          annotatedDataUrl = out.toDataURL('image/png');
        }
      }
    }
    try {
      await window.forAll.commitSnip(cropInFrame, action, annotatedDataUrl);
    } finally {
      committingRef.current = false;
    }
  };

  const commitText = () => {
    if (textPos && textVal.trim()) {
      setAnnotations((prev) => [
        ...prev,
        { kind: 'text', color, x: textPos.x, y: textPos.y, text: textVal.trim() },
      ]);
    }
    setTextPos(null);
    setTextVal('');
  };

  useLayoutEffect(() => {
    const el = toolbarRef.current;
    if (!el || !rect || cropping) return;
    const b = el.getBoundingClientRect();
    const w = Math.ceil(b.width);
    const h = Math.ceil(b.height);
    if (w > 0 && h > 0 && (Math.abs(w - toolbarSize.width) > 1 || Math.abs(h - toolbarSize.height) > 1)) {
      setToolbarSize({ width: w, height: h });
    }
  }, [rect, cropping, viewport, toolbarSize.width, toolbarSize.height]);

  const toolbarPos = useMemo(() => {
    if (!rect) return { left: 12, top: 12, maxWidth: Math.max(220, viewport.width - 24) };
    const maxWidth = Math.max(220, viewport.width - 24);
    const estW = Math.min(maxWidth, toolbarSize.width);
    const estH = toolbarSize.height;
    const left = Math.max(12, Math.min(viewport.width - estW - 12, rect.x + rect.width - estW));
    const belowTop = rect.y + rect.height + 10;
    const aboveTop = rect.y - estH - 10;
    const top =
      belowTop + estH <= viewport.height - 12
        ? belowTop
        : aboveTop >= 12
          ? aboveTop
          : Math.max(12, viewport.height - estH - 12);
    return { left, top, maxWidth };
  }, [rect, viewport, toolbarSize]);

  const sizeBadgeStyle = useMemo<React.CSSProperties>(() => {
    if (!rect) return {};
    const insideTop = rect.y < 28;
    const alignRight = rect.x + 96 > viewport.width;
    return {
      top: insideTop ? 6 : -26,
      left: alignRight ? 'auto' : insideTop ? 6 : 0,
      right: alignRight ? (insideTop ? 6 : 0) : 'auto',
    };
  }, [rect, viewport]);

  return (
    <div
      className="snip-canvas"
      style={{ cursor: tool === 'text' ? 'text' : 'crosshair' }}
      onContextMenu={(e) => {
        e.preventDefault();
        window.forAll.cancelSnip();
      }}
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).closest('.snip-toolbar-stack') || (e.target as HTMLElement).closest('.snip-text-input')) {
          return;
        }
        if (textPos) commitText();

        if (tool === 'crop' || !rect) {
          setCropStart({ x: e.clientX, y: e.clientY });
          setCropCurr({ x: e.clientX, y: e.clientY });
          setAnnotations([]);
          setCropping(true);
          return;
        }
        if (tool === 'text') {
          setTextPos({ x: e.clientX, y: e.clientY });
          setTextVal('');
          return;
        }
        if (tool === 'arrow') {
          setDraft({ kind: 'arrow', color, x1: e.clientX, y1: e.clientY, x2: e.clientX, y2: e.clientY });
        } else if (tool === 'box') {
          setDraft({ kind: 'box', color, x1: e.clientX, y1: e.clientY, x2: e.clientX, y2: e.clientY });
        } else if (tool === 'blur') {
          setDraft({ kind: 'blur', x1: e.clientX, y1: e.clientY, x2: e.clientX, y2: e.clientY });
        } else if (tool === 'pen') {
          setDraft({ kind: 'pen', color, points: [{ x: e.clientX, y: e.clientY }] });
        }
      }}
      onMouseMove={() => {
        // Window-level mousemove handles dragging cleanly all the way into screen corners/edges.
      }}
      onMouseUp={() => {
        // Window-level mouseup listener handles both inside and outside releases cleanly.
      }}
    >
      {frame?.dataUrl && <img ref={imgRef} className="snip-img" src={frame.dataUrl} alt="" />}
      <canvas ref={canvasRef} className="snip-draw-layer" />
      {!rect && <div className="snip-dim" />}
      {!rect && (
        <div className="snip-guide">
          Drag anywhere to capture · Annotate with arrows, blur & text · Enter pastes into AI · Esc cancels
        </div>
      )}
      {rect && (
        <div
          className="snip-rect"
          style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
        >
          <span className="snip-size" style={sizeBadgeStyle}>
            {Math.round(rect.width)} × {Math.round(rect.height)}
          </span>
        </div>
      )}

      {textPos && (
        <input
          ref={textInputRef}
          className="snip-text-input"
          style={{
            left: Math.max(8, Math.min(viewport.width - 170, textPos.x)),
            top: Math.max(8, Math.min(viewport.height - 42, textPos.y - 14)),
            color,
          }}
          placeholder="Label + Enter"
          value={textVal}
          onChange={(e) => setTextVal(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitText();
            if (e.key === 'Escape') {
              setTextPos(null);
              setTextVal('');
            }
          }}
        />
      )}

      {rect && !cropping && (
        <div ref={toolbarRef} className="snip-toolbar-stack" style={toolbarPos}>
          <div className="snip-bar">
            {(
              [
                ['crop', 'Crop', <svg key="i" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M4 1v11h11M1 4h11v11"/></svg>],
                ['arrow', 'Arrow', <svg key="i" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M3 13L13 3M7 3h6v6"/></svg>],
                ['box', 'Box', <svg key="i" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="2.5" y="2.5" width="11" height="11" rx="1"/></svg>],
                ['pen', 'Pen', <svg key="i" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M3 13l2.2-.5L13 4.7 11.3 3 3.5 10.8 3 13z"/></svg>],
                ['blur', 'Blur', <svg key="i" width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><rect x="2" y="2" width="3.5" height="3.5"/><rect x="6.5" y="2" width="3.5" height="3.5" opacity=".5"/><rect x="11" y="2" width="3" height="3.5"/><rect x="2" y="6.5" width="3.5" height="3.5" opacity=".5"/><rect x="6.5" y="6.5" width="3.5" height="3.5"/><rect x="11" y="6.5" width="3" height="3.5" opacity=".5"/><rect x="2" y="11" width="3.5" height="3"/><rect x="6.5" y="11" width="3.5" height="3" opacity=".5"/><rect x="11" y="11" width="3" height="3"/></svg>],
                ['text', 'Text', <svg key="i" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 3.5h10M8 3.5V13"/></svg>],
              ] as Array<[ToolId, string, React.ReactNode]>
            ).map(([id, label, icon]) => (
              <button
                key={id}
                className={`snip-tool ${tool === id ? 'active' : ''}`}
                style={{ gap: 4 }}
                onClick={() => {
                  if (textPos) commitText();
                  setTool(id);
                }}
              >
                {icon}
                {label}
              </button>
            ))}
            <span className="snip-sep" />
            {COLORS.map((c) => (
              <button
                key={c}
                className={`snip-swatch ${color === c ? 'active' : ''}`}
                style={{ background: c }}
                onClick={() => setColor(c)}
              />
            ))}
            <span className="snip-sep" />
            <button
              className="snip-tool"
              title="Undo (Ctrl+Z)"
              onClick={() => setAnnotations((prev) => prev.slice(0, -1))}
            >
              Undo
            </button>
          </div>

          <div className="snip-bar" style={{ justifyContent: 'flex-end' }}>
            <button className="snip-btn primary" onClick={() => exportAndCommit('paste')}>
              Paste into AI
            </button>
            <button className="snip-btn" onClick={() => exportAndCommit('copy')}>
              Copy
            </button>
            <button className="snip-btn" onClick={() => exportAndCommit('save')}>
              Save PNG
            </button>
            <button className="snip-btn" onClick={() => window.forAll.cancelSnip()}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

function drawAnnotation(
  ctx: CanvasRenderingContext2D,
  a: Annotation,
  img: HTMLImageElement | null,
  alreadyOnScaledCanvas = false,
  viewW = window.innerWidth,
  viewH = window.innerHeight
): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (a.kind === 'arrow') {
    const dx = a.x2 - a.x1;
    const dy = a.y2 - a.y1;
    if (dx * dx + dy * dy < 16) {
      ctx.restore();
      return;
    }
    const headLen = 14;
    const angle = Math.atan2(dy, dx);
    ctx.strokeStyle = a.color;
    ctx.fillStyle = a.color;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(a.x1, a.y1);
    ctx.lineTo(a.x2, a.y2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(a.x2, a.y2);
    ctx.lineTo(a.x2 - headLen * Math.cos(angle - Math.PI / 6), a.y2 - headLen * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(a.x2 - headLen * Math.cos(angle + Math.PI / 6), a.y2 - headLen * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
  } else if (a.kind === 'box') {
    ctx.strokeStyle = a.color;
    ctx.lineWidth = 3;
    ctx.strokeRect(
      Math.min(a.x1, a.x2),
      Math.min(a.y1, a.y2),
      Math.abs(a.x2 - a.x1),
      Math.abs(a.y2 - a.y1)
    );
  } else if (a.kind === 'pen') {
    if (a.points.length < 2) {
      ctx.restore();
      return;
    }
    ctx.strokeStyle = a.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(a.points[0].x, a.points[0].y);
    for (let i = 1; i < a.points.length; i++) {
      ctx.lineTo(a.points[i].x, a.points[i].y);
    }
    ctx.stroke();
  } else if (a.kind === 'blur') {
    const rx = Math.min(a.x1, a.x2);
    const ry = Math.min(a.y1, a.y2);
    const rw = Math.abs(a.x2 - a.x1);
    const rh = Math.abs(a.y2 - a.y1);
    if (rw > 4 && rh > 4 && img && img.complete) {
      const px = 10;
      const sx = img.naturalWidth / Math.max(1, viewW);
      const sy = img.naturalHeight / Math.max(1, viewH);
      const tmp = document.createElement('canvas');
      tmp.width = Math.max(2, Math.round(rw / px));
      tmp.height = Math.max(2, Math.round(rh / px));
      const tctx = tmp.getContext('2d');
      if (tctx) {
        const bx = Math.max(0, Math.min(img.naturalWidth - 1, rx * sx));
        const by = Math.max(0, Math.min(img.naturalHeight - 1, ry * sy));
        const bw = Math.max(1, Math.min(img.naturalWidth - bx, rw * sx));
        const bh = Math.max(1, Math.min(img.naturalHeight - by, rh * sy));
        tctx.drawImage(img, bx, by, bw, bh, 0, 0, tmp.width, tmp.height);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(tmp, 0, 0, tmp.width, tmp.height, rx, ry, rw, rh);
        ctx.imageSmoothingEnabled = true;
      }
      if (!alreadyOnScaledCanvas) {
        ctx.strokeStyle = 'rgba(255,255,255,0.55)';
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1.2;
        ctx.strokeRect(rx, ry, rw, rh);
      }
    }
  } else if (a.kind === 'text') {
    ctx.font = '700 18px "Segoe UI", system-ui, sans-serif';
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 4;
    ctx.fillStyle = a.color;
    ctx.fillText(a.text, a.x, a.y + 6);
  }

  ctx.restore();
}

function computeRect(
  a: { x: number; y: number },
  b: { x: number; y: number },
  maxW: number,
  maxH: number
): Rect | null {
  const ax = Math.max(0, Math.min(maxW, a.x));
  const ay = Math.max(0, Math.min(maxH, a.y));
  const bx = Math.max(0, Math.min(maxW, b.x));
  const by = Math.max(0, Math.min(maxH, b.y));
  const x = Math.min(ax, bx);
  const y = Math.min(ay, by);
  const width = Math.abs(bx - ax);
  const height = Math.abs(by - ay);
  if (width < 4 || height < 4) return null;
  return { x, y, width, height };
}
