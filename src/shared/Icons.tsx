import React from 'react';
import { LayoutMode } from '../../shared/types';

export const IconForAll: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M4.5 4.5L12 19.5L19.5 4.5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="square" strokeLinejoin="miter" />
    <path d="M7.6 10.6H16.4" stroke="currentColor" strokeWidth="2.4" strokeLinecap="square" />
  </svg>
);

export const IconPlus: React.FC<{ size?: number }> = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <path d="M12 5v14M5 12h14" />
  </svg>
);

export const IconClose: React.FC<{ size?: number }> = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

/* Step 2: Back (Option C — Slide-Through) */
export const IconBack: React.FC<{ size?: number }> = ({ size = 15 }) => (
  <svg className="fa-ico fa-ico-back" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M15 18l-6-6 6-6" />
  </svg>
);

/* Step 2: Forward (Option C — Slide-Through) */
export const IconForward: React.FC<{ size?: number }> = ({ size = 15 }) => (
  <svg className="fa-ico fa-ico-forward" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9 18l6-6-6-6" />
  </svg>
);

/* Step 2: Reload (Option C — Arc Redraw) */
export const IconReload: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-reload" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path className="reload-ring" pathLength="100" d="M21 12a9 9 0 1 1-2.64-6.36" />
    <path d="M21 3v6h-6" />
  </svg>
);

/* Step 2: Provider Home (Option A — Welcome Bounce) */
export const IconHome: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-home" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
  </svg>
);

/* Step 2: Snip Screen (Option A — Double Snip) */
export const IconScissors: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-scissors" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <g className="sc-top">
      <circle cx="6" cy="18" r="3" />
      <path d="M20 4L8.12 15.88" />
    </g>
    <g className="sc-bot">
      <circle cx="6" cy="6" r="3" />
      <path d="M8.12 8.12L12 12M14.47 14.48L20 20" />
    </g>
  </svg>
);

/* Step 2: Prompt Library (Option B — Shelf Lift) */
export const IconBook: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-book" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
    <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
  </svg>
);

/* Step 2: Command Palette (Option C — 90° Lock Turn) */
export const IconCommand: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-command" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M18 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3H6a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 3 3 0 0 0-3-3z" />
  </svg>
);

/* Step 2: Settings (Option C — Core Pulse Spin) */
export const IconSettings: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-settings" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle className="gear-core" cx="12" cy="12" r="3" />
    <path className="gear-outer" d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

/* Step 3: Broadcast Auto-Send (Option A — Signal Ripple) */
export const IconBroadcast: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-broadcast" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle className="bc-arc1" cx="9" cy="15" r="5" opacity="0" />
    <circle className="bc-arc2" cx="9" cy="15" r="8" opacity="0" />
    <path d="M22 2L11 13" />
    <path d="M22 2l-7 20-4-9-9-4 20-7z" />
  </svg>
);

export const IconExpand: React.FC<{ size?: number }> = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
  </svg>
);

export const IconMoon: React.FC<{ size?: number }> = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  </svg>
);

export const IconExternal: React.FC<{ size?: number }> = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3" />
  </svg>
);

export const IconVolume: React.FC<{ muted?: boolean; size?: number }> = ({ muted, size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M11 5L6 9H2v6h4l5 4V5z" />
    {muted ? (
      <path d="M23 9l-6 6M17 9l6 6" />
    ) : (
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
    )}
  </svg>
);

export const IconSwap: React.FC<{ size?: number }> = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M7 16V4m0 0L3 8m4-4l4 4M17 8v12m0 0l4-4m-4 4l-4-4" />
  </svg>
);

/* Step 2: Prompt Optimizer (Option B — Orbit Shimmer) */
export const IconSparkle: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-sparkle" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path className="spk-1" d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
    <g className="spk-2-wrap">
      <path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z" />
    </g>
  </svg>
);

export const IconCheck: React.FC<{ size?: number }> = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12.5l4.5 4.5L19 7" />
  </svg>
);

export const IconZap: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
  </svg>
);

export const IconKeyboard: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="5" width="20" height="14" rx="2" />
    <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M8 13h.01M12 13h.01M16 13h.01M7 16h10" />
  </svg>
);

/* Step 2: Themes (Option C — Color Cycle) */
export const IconPalette: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-palette" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="13.5" cy="6.5" r=".7" fill="currentColor" />
    <circle cx="17.5" cy="10.5" r=".7" fill="currentColor" />
    <circle cx="8.5" cy="7.5" r=".7" fill="currentColor" />
    <circle cx="6.5" cy="12.5" r=".7" fill="currentColor" />
    <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.65-.75 1.65-1.69 0-.44-.18-.84-.44-1.12-.29-.29-.44-.65-.44-1.12a1.64 1.64 0 0 1 1.67-1.67h2c3.05 0 5.55-2.5 5.55-5.55C21.97 6.01 17.46 2 12 2z" />
  </svg>
);

/* Step 2: Clip & Snip History (Option A — Rewind Sweep) */
export const IconHistory: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-history" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <g className="hist-arc">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </g>
    <path className="hist-hands" d="M12 7v5l3 2" />
  </svg>
);

/* Step 2: Cross-AI Scratchpad (Option A — Line-by-Line Write) */
export const IconNote: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-note" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <path d="M14 2v6h6" />
    <path className="note-l1" pathLength="100" d="M8 13h8" />
    <path className="note-l2" pathLength="100" d="M8 17h5" />
  </svg>
);

export const IconLock: React.FC<{ locked?: boolean; size?: number }> = ({ locked, size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="11" width="16" height="10" rx="2" />
    {locked ? (
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    ) : (
      <path d="M8 11V7a4 4 0 0 1 7.7-1.5" />
    )}
  </svg>
);

/* Step 2: Tiles / Layouts (Option A — Divider Snap) */
export const IconLayout: React.FC<{ mode: 'single' | LayoutMode; size?: number }> = ({ mode, size = 14 }) => {
  if (mode === 'single') {
    return (
      <svg className="fa-ico fa-ico-layout" width={size} height={size} viewBox="0 0 18 14" fill="none" stroke="currentColor" strokeWidth="1.6">
        <rect x="1.5" y="1.5" width="15" height="11" rx="2" />
      </svg>
    );
  }
  if (mode === 'dual') {
    return (
      <svg className="fa-ico fa-ico-layout" width={size} height={size} viewBox="0 0 18 14" fill="none" stroke="currentColor" strokeWidth="1.6">
        <rect x="1.5" y="1.5" width="15" height="11" rx="2" />
        <line className="tile-vx" x1="9" y1="1.5" x2="9" y2="12.5" />
      </svg>
    );
  }
  if (mode === 'triple-cols') {
    return (
      <svg className="fa-ico fa-ico-layout" width={size} height={size} viewBox="0 0 18 14" fill="none" stroke="currentColor" strokeWidth="1.6">
        <rect x="1.5" y="1.5" width="15" height="11" rx="2" />
        <line className="tile-vx" x1="6.5" y1="1.5" x2="6.5" y2="12.5" />
        <line className="tile-vx" x1="11.5" y1="1.5" x2="11.5" y2="12.5" />
      </svg>
    );
  }
  if (mode === 'triple-main-right') {
    return (
      <svg className="fa-ico fa-ico-layout" width={size} height={size} viewBox="0 0 18 14" fill="none" stroke="currentColor" strokeWidth="1.6">
        <rect x="1.5" y="1.5" width="15" height="11" rx="2" />
        <line className="tile-vx" x1="9.5" y1="1.5" x2="9.5" y2="12.5" />
        <line className="tile-vy" x1="9.5" y1="7" x2="16.5" y2="7" />
      </svg>
    );
  }
  return (
    <svg className="fa-ico fa-ico-layout" width={size} height={size} viewBox="0 0 18 14" fill="none" stroke="currentColor" strokeWidth="1.6">
      <rect x="1.5" y="1.5" width="15" height="11" rx="2" />
      <line className="tile-vx" x1="9" y1="1.5" x2="9" y2="12.5" />
      <line className="tile-vy" x1="1.5" y1="7" x2="16.5" y2="7" />
    </svg>
  );
};

/* ── Step 3 New Feature Icons (all chosen options) ── */

export const IconSendSelection: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-send-sel" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 7V5h6M4 17v2h6M4 11v2" opacity="0.7" />
    <g className="sel-arrow">
      <path d="M10 12h10M16 8l4 4-4 4" />
    </g>
  </svg>
);

export const IconDiffView: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-diff" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2.5" y="4" width="7.5" height="16" rx="1.8" />
    <path className="df-bar1" pathLength="100" d="M5 9h2.5" />
    <path className="df-bar2" pathLength="100" d="M5 13h2.5" />
    <line x1="12" y1="3" x2="12" y2="21" strokeDasharray="2 2" opacity="0.6" />
    <rect x="14" y="4" width="7.5" height="16" rx="1.8" />
    <path className="df-bar2" pathLength="100" d="M16.5 9H19" />
    <path className="df-bar3" pathLength="100" d="M16.5 15H19" />
  </svg>
);

export const IconSyncScroll: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-sync" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <g className="scr-l"><path d="M7 5v14M4 8l3-3 3 3M4 16l3 3 3-3" /></g>
    <circle className="scr-dot" cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
    <g className="scr-r"><path d="M17 5v14M14 8l3-3 3 3M14 16l3 3 3-3" /></g>
  </svg>
);

export const IconQuickTheme: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-qtheme" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="4.5" />
    <g className="qt-ray-g">
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4" />
    </g>
  </svg>
);

export const IconPin: React.FC<{ size?: number }> = ({ size = 13 }) => (
  <svg className="fa-ico fa-ico-pin" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <ellipse className="pin-ring" cx="12" cy="20.5" rx="4" ry="1.4" opacity="0" />
    <path d="M12 17v5M9 3h6l-1 7 3.5 3.5V15H6.5v-1.5L10 10 9 3z" />
  </svg>
);

export const IconProfileDeck: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-profile" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="7" y="3" width="14" height="14" rx="2" opacity="0.55" />
    <rect x="3" y="7" width="14" height="14" rx="2" />
    <path d="M8 7v6l2-1.4L12 13V7" />
  </svg>
);

export const IconHibernateShield: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-shield" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path className="shd-out" pathLength="100" d="M12 2.8l7.5 3.2v5.8c0 4.6-3.1 8.5-7.5 9.8-4.4-1.3-7.5-5.2-7.5-9.8V6L12 2.8z" />
    <path className="shd-in" d="M14.2 13.8a3.2 3.2 0 1 1-3.6-4.9 2.6 2.6 0 0 0 3.6 4.9z" />
  </svg>
);

export const IconMiniCompanion: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-pip" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="4" width="18" height="15" rx="2.2" />
    <rect className="pip-mini" x="12" y="11" width="6.5" height="5.5" rx="1" fill="currentColor" fillOpacity="0.24" />
  </svg>
);

export const IconMarkdownExport: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-export" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2.5H6a2 2 0 0 0-2 2V11M14 2.5l5.5 5.5v3M14 2.5V8h5.5" opacity="0.85" />
    <g className="exp-arr"><path d="M12 10v8M8.5 14.5L12 18l3.5-3.5" /></g>
    <path className="exp-tray" d="M4 18.5v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2" />
  </svg>
);

export const IconAutoBackup: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-backup" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <g className="bkp-ring">
      <path d="M21 12a9 9 0 1 1-3-6.7" />
      <path d="M21 3v5h-5" />
    </g>
    <path className="bkp-chk" pathLength="100" d="M8.5 12.2l2.3 2.3 4.8-4.8" />
  </svg>
);

export const IconPromptVars: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-vars" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path className="var-l" d="M8 4.5C6.2 4.5 5.5 5.6 5.5 7.4V10c0 1-.8 2-2 2 1.2 0 2 1 2 2v2.6c0 1.8.7 2.9 2.5 2.9" />
    <path className="var-s" d="M13.5 7.5l-3 9" />
    <path className="var-r" d="M16 4.5c1.8 0 2.5 1.1 2.5 2.9V10c0 1 .8 2 2 2-1.2 0-2 1-2 2v2.6c0 1.8-.7 2.9-2.5 2.9" />
  </svg>
);

export const IconAudioEQ: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-eq" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M11 5L6 9H3v6h3l5 4V5z" />
    <line className="eq1" x1="15" y1="9" x2="15" y2="15" />
    <line className="eq2" x1="18" y1="7" x2="18" y2="17" />
    <line className="eq3" x1="21" y1="10" x2="21" y2="14" />
  </svg>
);

export const IconDarkCss: React.FC<{ size?: number }> = ({ size = 13 }) => (
  <svg className="fa-ico fa-ico-darkcss" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none" />
  </svg>
);

/* Step 4: Preview 3 — Sliding Icon Capsule trigger chevron */
export const IconChevronOverflow: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-chev-overflow" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M15 6l-6 6 6 6" />
  </svg>
);

export const IconUpdate: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-backup" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <g className="bkp-ring">
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <path d="M21 3v6h-6" />
    </g>
    <path d="M12 8v5M9.5 11.5L12 14l2.5-2.5" />
  </svg>
);

/* File Container / Vault icon (default Option A: Folder Peek — user can pick A/B/C/D) */
export const IconVault: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg className="fa-ico fa-ico-vault" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect className="vlt-doc" x="7" y="6" width="10" height="8" rx="1.2" opacity="0.9" />
    <path className="vlt-back" d="M3 8a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H3V8z" />
    <path className="vlt-front" d="M3 10h18l-1.4 8.2A2 2 0 0 1 17.6 20H6.4a2 2 0 0 1-2-1.8L3 10z" fill="var(--toolbar-bg, none)" />
  </svg>
);
