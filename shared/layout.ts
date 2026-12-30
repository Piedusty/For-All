import { CHROME, DEFAULT_RATIOS } from './constants';
import {
  ComputedDivider,
  ComputedSlot,
  ComputedWorkspaceLayout,
  DividerId,
  LayoutMode,
  Rect,
  SplitRatios,
} from './types';

function clamp(n: number, min: number, max: number): number {
  if (max < min) return Math.round((min + max) / 2);
  return Math.max(min, Math.min(max, n));
}

function makeSlot(index: number, x: number, y: number, w: number, h: number): ComputedSlot {
  const rx = Math.round(x);
  const ry = Math.round(y);
  const rw = Math.max(40, Math.round(w));
  const rh = Math.max(40, Math.round(h));
  const hh = Math.min(CHROME.TILE_HEADER_HEIGHT, Math.max(0, rh - 20));
  return {
    index,
    outerRect: { x: rx, y: ry, width: rw, height: rh },
    headerRect: { x: rx, y: ry, width: rw, height: hh },
    webRect: { x: rx, y: ry + hh, width: rw, height: Math.max(20, rh - hh) },
  };
}

export function getChromeTopHeight(tabBarCollapsed = false): number {
  return (tabBarCollapsed ? 0 : CHROME.TAB_BAR_HEIGHT) + CHROME.TOOLBAR_HEIGHT;
}

export function getSingleViewportRect(
  contentW: number,
  contentH: number,
  findBarOpen = false,
  tabBarCollapsed = false
): Rect {
  const top = getChromeTopHeight(tabBarCollapsed) + (findBarOpen ? 40 : 0);
  return {
    x: 0,
    y: top,
    width: Math.max(100, Math.round(contentW)),
    height: Math.max(100, Math.round(contentH - top)),
  };
}

export function cloneDefaultRatios(): SplitRatios {
  return {
    dual: { ...DEFAULT_RATIOS.dual },
    'triple-cols': { ...DEFAULT_RATIOS['triple-cols'] },
    'triple-main-right': { ...DEFAULT_RATIOS['triple-main-right'] },
    quad: { ...DEFAULT_RATIOS.quad },
  };
}

export function computeWorkspaceLayout(
  contentW: number,
  contentH: number,
  layout: LayoutMode,
  ratios: SplitRatios,
  broadcastOpen: boolean,
  findBarOpen = false,
  tabBarCollapsed = false
): ComputedWorkspaceLayout {
  const top = getChromeTopHeight(tabBarCollapsed) + (findBarOpen ? 40 : 0);
  const bottomReserve = broadcastOpen ? CHROME.BROADCAST_BAR_HEIGHT : 0;
  const usableW = Math.max(200, Math.round(contentW));
  const usableH = Math.max(180, Math.round(contentH - top - bottomReserve));
  const g = CHROME.GUTTER_PX;

  const slots: ComputedSlot[] = [];
  const dividers: ComputedDivider[] = [];

  if (layout === 'dual') {
    const availW = Math.max(80, usableW - g);
    const minW = Math.min(CHROME.MIN_PANE_W, Math.floor(availW * 0.35));
    const x1 = clamp(Math.round(availW * ratios.dual.x), minW, availW - minW);

    slots.push(makeSlot(0, 0, top, x1, usableH));
    slots.push(makeSlot(1, x1 + g, top, availW - x1, usableH));
    dividers.push({
      id: 'dual-x',
      axis: 'x',
      rect: { x: x1, y: top, width: g, height: usableH },
      cursor: 'col-resize',
    });
  } else if (layout === 'triple-cols') {
    const availW = Math.max(120, usableW - g * 2);
    const minW = Math.min(CHROME.MIN_TRIPLE_COL_W, Math.floor(availW * 0.25));
    const rawX1 = Math.round(availW * ratios['triple-cols'].x1);
    const rawX2 = Math.round(availW * ratios['triple-cols'].x2);
    const x1 = clamp(rawX1, minW, availW - minW * 2);
    const x2 = clamp(rawX2, x1 + minW, availW - minW);

    slots.push(makeSlot(0, 0, top, x1, usableH));
    slots.push(makeSlot(1, x1 + g, top, x2 - x1, usableH));
    slots.push(makeSlot(2, x2 + g * 2, top, availW - x2, usableH));

    dividers.push(
      {
        id: 'triple-x1',
        axis: 'x',
        rect: { x: x1, y: top, width: g, height: usableH },
        cursor: 'col-resize',
      },
      {
        id: 'triple-x2',
        axis: 'x',
        rect: { x: x2 + g, y: top, width: g, height: usableH },
        cursor: 'col-resize',
      }
    );
  } else if (layout === 'triple-main-right') {
    const availW = Math.max(80, usableW - g);
    const availH = Math.max(80, usableH - g);
    const minW = Math.min(CHROME.MIN_PANE_W, Math.floor(availW * 0.35));
    const minH = Math.min(CHROME.MIN_PANE_H, Math.floor(availH * 0.35));
    const x1 = clamp(Math.round(availW * ratios['triple-main-right'].x), minW, availW - minW);
    const y1 = clamp(Math.round(availH * ratios['triple-main-right'].yRight), minH, availH - minH);
    const rightX = x1 + g;
    const rightW = availW - x1;

    slots.push(makeSlot(0, 0, top, x1, usableH));
    slots.push(makeSlot(1, rightX, top, rightW, y1));
    slots.push(makeSlot(2, rightX, top + y1 + g, rightW, availH - y1));

    dividers.push(
      {
        id: 'triple-main-x',
        axis: 'x',
        rect: { x: x1, y: top, width: g, height: usableH },
        cursor: 'col-resize',
      },
      {
        id: 'triple-right-y',
        axis: 'y',
        rect: { x: rightX, y: top + y1, width: rightW, height: g },
        cursor: 'row-resize',
      }
    );
  } else {
    // quad 2x2 with linked crosshair
    const availW = Math.max(80, usableW - g);
    const availH = Math.max(80, usableH - g);
    const minW = Math.min(CHROME.MIN_PANE_W, Math.floor(availW * 0.35));
    const minH = Math.min(CHROME.MIN_PANE_H, Math.floor(availH * 0.35));
    const x1 = clamp(Math.round(availW * ratios.quad.x), minW, availW - minW);
    const y1 = clamp(Math.round(availH * ratios.quad.y), minH, availH - minH);
    const rightW = availW - x1;
    const botH = availH - y1;
    const cs = CHROME.CROSSHAIR_SIZE;

    slots.push(makeSlot(0, 0, top, x1, y1));
    slots.push(makeSlot(1, x1 + g, top, rightW, y1));
    slots.push(makeSlot(2, 0, top + y1 + g, x1, botH));
    slots.push(makeSlot(3, x1 + g, top + y1 + g, rightW, botH));

    dividers.push(
      {
        id: 'quad-x',
        axis: 'x',
        rect: { x: x1, y: top, width: g, height: usableH },
        cursor: 'col-resize',
      },
      {
        id: 'quad-y',
        axis: 'y',
        rect: { x: 0, y: top + y1, width: usableW, height: g },
        cursor: 'row-resize',
      },
      {
        id: 'quad-cross',
        axis: 'xy',
        rect: {
          x: Math.round(x1 + g / 2 - cs / 2),
          y: Math.round(top + y1 + g / 2 - cs / 2),
          width: cs,
          height: cs,
        },
        cursor: 'move',
      }
    );
  }

  return { slots, dividers };
}

export function updateRatiosForPointer(
  ratios: SplitRatios,
  dividerId: DividerId,
  localX: number,
  localY: number,
  contentW: number,
  contentH: number,
  broadcastOpen: boolean,
  findBarOpen = false,
  tabBarCollapsed = false
): SplitRatios {
  const top = getChromeTopHeight(tabBarCollapsed) + (findBarOpen ? 40 : 0);
  const bottomReserve = broadcastOpen ? CHROME.BROADCAST_BAR_HEIGHT : 0;
  const usableW = Math.max(200, contentW);
  const usableH = Math.max(180, contentH - top - bottomReserve);
  const g = CHROME.GUTTER_PX;

  const next: SplitRatios = {
    dual: { ...ratios.dual },
    'triple-cols': { ...ratios['triple-cols'] },
    'triple-main-right': { ...ratios['triple-main-right'] },
    quad: { ...ratios.quad },
  };

  if (dividerId === 'dual-x') {
    const availW = Math.max(80, usableW - g);
    const minRatio = Math.min(0.35, CHROME.MIN_PANE_W / availW);
    next.dual.x = clampRatio((localX - g / 2) / availW, minRatio, 1 - minRatio);
  } else if (dividerId === 'triple-x1') {
    const availW = Math.max(120, usableW - g * 2);
    const minRatio = Math.min(0.25, CHROME.MIN_TRIPLE_COL_W / availW);
    const maxR = Math.max(minRatio, next['triple-cols'].x2 - minRatio);
    next['triple-cols'].x1 = clampRatio((localX - g / 2) / availW, minRatio, maxR);
  } else if (dividerId === 'triple-x2') {
    const availW = Math.max(120, usableW - g * 2);
    const minRatio = Math.min(0.25, CHROME.MIN_TRIPLE_COL_W / availW);
    const minR = Math.min(1 - minRatio, next['triple-cols'].x1 + minRatio);
    next['triple-cols'].x2 = clampRatio((localX - g * 1.5) / availW, minR, 1 - minRatio);
  } else if (dividerId === 'triple-main-x') {
    const availW = Math.max(80, usableW - g);
    const minRatio = Math.min(0.35, CHROME.MIN_PANE_W / availW);
    next['triple-main-right'].x = clampRatio((localX - g / 2) / availW, minRatio, 1 - minRatio);
  } else if (dividerId === 'triple-right-y') {
    const availH = Math.max(80, usableH - g);
    const minRatio = Math.min(0.35, CHROME.MIN_PANE_H / availH);
    next['triple-main-right'].yRight = clampRatio((localY - top - g / 2) / availH, minRatio, 1 - minRatio);
  } else if (dividerId === 'quad-x') {
    const availW = Math.max(80, usableW - g);
    const minRatio = Math.min(0.35, CHROME.MIN_PANE_W / availW);
    next.quad.x = clampRatio((localX - g / 2) / availW, minRatio, 1 - minRatio);
  } else if (dividerId === 'quad-y') {
    const availH = Math.max(80, usableH - g);
    const minRatio = Math.min(0.35, CHROME.MIN_PANE_H / availH);
    next.quad.y = clampRatio((localY - top - g / 2) / availH, minRatio, 1 - minRatio);
  } else if (dividerId === 'quad-cross') {
    const availW = Math.max(80, usableW - g);
    const availH = Math.max(80, usableH - g);
    const minWR = Math.min(0.35, CHROME.MIN_PANE_W / availW);
    const minHR = Math.min(0.35, CHROME.MIN_PANE_H / availH);
    next.quad.x = clampRatio((localX - g / 2) / availW, minWR, 1 - minWR);
    next.quad.y = clampRatio((localY - top - g / 2) / availH, minHR, 1 - minHR);
  }

  return next;
}

function clampRatio(v: number, min: number, max: number): number {
  if (max < min) return 0.5;
  return Math.max(min, Math.min(max, v));
}

export function resetDividerRatio(ratios: SplitRatios, dividerId: DividerId): SplitRatios {
  const next: SplitRatios = {
    dual: { ...ratios.dual },
    'triple-cols': { ...ratios['triple-cols'] },
    'triple-main-right': { ...ratios['triple-main-right'] },
    quad: { ...ratios.quad },
  };
  switch (dividerId) {
    case 'dual-x':
      next.dual.x = DEFAULT_RATIOS.dual.x;
      break;
    case 'triple-x1':
    case 'triple-x2':
      next['triple-cols'] = { ...DEFAULT_RATIOS['triple-cols'] };
      break;
    case 'triple-main-x':
      next['triple-main-right'].x = DEFAULT_RATIOS['triple-main-right'].x;
      break;
    case 'triple-right-y':
      next['triple-main-right'].yRight = DEFAULT_RATIOS['triple-main-right'].yRight;
      break;
    case 'quad-x':
      next.quad.x = DEFAULT_RATIOS.quad.x;
      break;
    case 'quad-y':
      next.quad.y = DEFAULT_RATIOS.quad.y;
      break;
    case 'quad-cross':
      next.quad = { ...DEFAULT_RATIOS.quad };
      break;
  }
  return next;
}
