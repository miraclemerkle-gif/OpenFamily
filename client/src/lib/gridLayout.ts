import type { PanelLayoutItem } from '../contexts/WorkspaceCustomizationContext';

export interface PanelDefaults {
    id: string;
    defaultW?: number;
    defaultX?: number;
    defaultY?: number;
    defaultH?: number | null;
    minW?: number;
}

export const GRID_COLS = 12;
export const GRID_ROW_HEIGHT = 72;

const effectiveHeight = (item: PanelLayoutItem): number =>
    item.collapsed ? 1 : (item.h ?? 3);

const overlaps = (a: PanelLayoutItem, b: PanelLayoutItem): boolean => {
    if (a.id === b.id || a.hidden || b.hidden) return false;
    const ax2 = a.x + a.w;
    const bx2 = b.x + b.w;
    const ay2 = a.y + effectiveHeight(a);
    const by2 = b.y + effectiveHeight(b);
    return a.x < bx2 && ax2 > b.x && a.y < by2 && ay2 > b.y;
};

/** Builds default grid positions by flowing panels left-to-right across 12 columns. */
export function buildDefaultLayout(defs: PanelDefaults[]): PanelLayoutItem[] {
    const items: PanelLayoutItem[] = [];
    let cursorX = 0;
    let cursorY = 0;
    let rowMaxH = 0;

    for (const def of defs) {
        const w = Math.min(GRID_COLS, Math.max(2, def.defaultW ?? GRID_COLS));
        const h = def.defaultH ?? null;
        const unitH = h ?? 3;

        if (def.defaultX !== undefined && def.defaultY !== undefined) {
            const x = Math.min(GRID_COLS - w, Math.max(0, def.defaultX));
            items.push({ id: def.id, x, y: def.defaultY, w, h });
            cursorY = Math.max(cursorY, def.defaultY + unitH);
            cursorX = 0;
            rowMaxH = 0;
            continue;
        }

        if (cursorX + w > GRID_COLS) {
            cursorX = 0;
            cursorY += Math.max(1, rowMaxH);
            rowMaxH = 0;
        }
        items.push({ id: def.id, x: cursorX, y: cursorY, w, h });
        cursorX += w;
        rowMaxH = Math.max(rowMaxH, unitH);
        if (cursorX >= GRID_COLS) {
            cursorX = 0;
            cursorY += Math.max(1, rowMaxH);
            rowMaxH = 0;
        }
    }
    return compactLayout(items);
}

/** Merges saved layout items with the page's current panels so new panels appear and removed ones drop cleanly. */
export function mergeLayoutWithDefaults(
    defs: PanelDefaults[],
    saved: PanelLayoutItem[] | undefined,
): PanelLayoutItem[] {
    if (!saved || saved.length === 0) return buildDefaultLayout(defs);
    const savedById = new Map(saved.map((item) => [item.id, item]));
    const kept: PanelLayoutItem[] = [];
    let maxY = 0;

    for (const def of defs) {
        const existing = savedById.get(def.id);
        if (existing) {
            const minW = Math.min(GRID_COLS, Math.max(2, def.minW ?? 3));
            const w = Math.min(GRID_COLS, Math.max(minW, existing.w));
            const x = Math.min(GRID_COLS - w, Math.max(0, existing.x));
            const item: PanelLayoutItem = {
                id: def.id,
                x,
                y: Math.max(0, existing.y),
                w,
                h: existing.h ?? null,
                ...(existing.collapsed ? { collapsed: true } : {}),
                ...(existing.hidden ? { hidden: true } : {}),
            };
            kept.push(item);
            if (!item.hidden) maxY = Math.max(maxY, item.y + effectiveHeight(item));
        }
    }

    for (const def of defs) {
        if (savedById.has(def.id)) continue;
        const w = Math.min(GRID_COLS, Math.max(2, def.defaultW ?? GRID_COLS));
        const item: PanelLayoutItem = { id: def.id, x: 0, y: maxY, w, h: def.defaultH ?? null };
        kept.push(item);
        maxY += effectiveHeight(item);
    }

    return compactLayout(kept);
}

/** Pulls visible panels upward into available free space without introducing overlaps. */
export function compactLayout(items: PanelLayoutItem[]): PanelLayoutItem[] {
    const cloned = items.map((item) => ({ ...item }));
    const visible = cloned
        .filter((i) => !i.hidden)
        .sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));

    const placed: PanelLayoutItem[] = [];
    for (const item of visible) {
        // Move up as far as possible without colliding with already-placed panels.
        while (item.y > 0) {
            item.y -= 1;
            if (placed.some((other) => overlaps(item, other))) {
                item.y += 1;
                break;
            }
        }
        // Push down if still colliding (e.g. after a direct move/resize).
        while (placed.some((other) => overlaps(item, other))) {
            item.y += 1;
        }
        placed.push(item);
    }

    const hidden = cloned.filter((i) => i.hidden);
    return [...placed, ...hidden];
}

/** Moves one panel to (targetX, targetY) and pushes any colliding panels downward cleanly. */
export function movePanel(
    items: PanelLayoutItem[],
    id: string,
    targetX: number,
    targetY: number,
): PanelLayoutItem[] {
    const cloned = items.map((item) => ({ ...item }));
    const moving = cloned.find((i) => i.id === id);
    if (!moving) return cloned;

    moving.x = Math.min(GRID_COLS - moving.w, Math.max(0, Math.round(targetX)));
    moving.y = Math.max(0, Math.round(targetY));

    // Resolve direct collisions with the moved panel by nudging collided items below it.
    const queue = [moving];
    const visited = new Set<string>([moving.id]);
    while (queue.length > 0) {
        const current = queue.shift()!;
        for (const other of cloned) {
            if (other.id === current.id || other.hidden) continue;
            if (overlaps(current, other)) {
                other.y = current.y + effectiveHeight(current);
                if (!visited.has(other.id)) {
                    visited.add(other.id);
                    queue.push(other);
                }
            }
        }
    }

    // Re-compact while keeping `moving` anchored at or near its chosen position.
    const anchored = cloned
        .filter((i) => !i.hidden)
        .sort((a, b) => {
            if (a.id === id && b.y >= a.y) return -1;
            if (b.id === id && a.y >= b.y) return 1;
            return a.y !== b.y ? a.y - b.y : a.x - b.x;
        });

    const placed: PanelLayoutItem[] = [];
    for (const item of anchored) {
        if (item.id !== id) {
            while (item.y > 0) {
                item.y -= 1;
                if (placed.some((o) => overlaps(item, o)) || overlaps(item, moving)) {
                    item.y += 1;
                    break;
                }
            }
        }
        while (placed.some((o) => overlaps(item, o))) {
            item.y += 1;
        }
        placed.push(item);
    }

    return [...placed, ...cloned.filter((i) => i.hidden)];
}

/** Resizes a panel's width (columns) and optional fixed row height, resolving collisions cleanly. */
export function resizePanel(
    items: PanelLayoutItem[],
    id: string,
    nextW: number,
    nextH: number | null,
    minW = 3,
): PanelLayoutItem[] {
    const cloned = items.map((item) => ({ ...item }));
    const target = cloned.find((i) => i.id === id);
    if (!target) return cloned;

    const clampedMin = Math.min(GRID_COLS, Math.max(2, minW));
    target.w = Math.min(GRID_COLS, Math.max(clampedMin, Math.round(nextW)));
    if (target.x + target.w > GRID_COLS) {
        target.x = GRID_COLS - target.w;
    }
    target.h = nextH === null ? null : Math.min(24, Math.max(2, Math.round(nextH)));
    return movePanel(cloned, id, target.x, target.y);
}
