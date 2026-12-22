/**
 * Server-side schema, defaults, and sanitization for Homarr-style workspace
 * customization: Custom CSS, app-wide background (Immich, custom image URL,
 * or gradient + card glassmorphism), and opt-in snap-to-grid panel layouts.
 */

export type BackgroundMode = 'none' | 'immich' | 'image' | 'gradient';

export interface WorkspaceBackground {
    mode: BackgroundMode;
    imageUrl: string;
    gradient: string;
    /** Seconds between Immich photo rotations; 0 keeps one photo until reload/manual next. */
    intervalSeconds: number;
    /** Darkening scrim over the background image (0–85%). */
    dimOpacity: number;
    /** Blur applied to the background photo (0–24px). */
    blurPx: number;
    /** Card surface opacity when a background is active (50–100%). */
    cardOpacity: number;
    /** Card backdrop-filter blur when a background is active (0–20px). */
    cardBlurPx: number;
    disableOnMobile: boolean;
}

export interface PanelLayoutItem {
    id: string;
    /** 0-based column start in a 12-column grid. */
    x: number;
    /** 0-based row start. */
    y: number;
    /** Column span (2–12). */
    w: number;
    /** Optional fixed row span (each row ~72px); null lets the panel size naturally. */
    h: number | null;
    collapsed?: boolean;
    hidden?: boolean;
}

export interface WorkspaceCustomization {
    customCss: string;
    background: WorkspaceBackground;
    pageLayouts: Record<string, PanelLayoutItem[]>;
}

export const MAX_CUSTOM_CSS_LENGTH = 50_000;
const MAX_IMAGE_URL_LENGTH = 2_048;
const MAX_GRADIENT_LENGTH = 500;
const MAX_PAGES = 30;
const MAX_PANELS_PER_PAGE = 40;

const ALLOWED_MODES: readonly BackgroundMode[] = ['none', 'immich', 'image', 'gradient'];
const PAGE_ID_RE = /^[a-z0-9-]{1,40}$/;
const PANEL_ID_RE = /^[a-z0-9_-]{1,50}$/;
const SAFE_GRADIENT_RE = /^(?:linear|radial|conic)-gradient\([^;{}<>\\]+\)$/i;

export const DEFAULT_WORKSPACE_BACKGROUND: WorkspaceBackground = {
    mode: 'none',
    imageUrl: '',
    gradient: 'linear-gradient(135deg, #1e293b 0%, #3b1d4a 50%, #7c2d48 100%)',
    intervalSeconds: 120,
    dimOpacity: 35,
    blurPx: 0,
    cardOpacity: 86,
    cardBlurPx: 12,
    disableOnMobile: false,
};

export const DEFAULT_WORKSPACE_CUSTOMIZATION: WorkspaceCustomization = {
    customCss: '',
    background: { ...DEFAULT_WORKSPACE_BACKGROUND },
    pageLayouts: {},
};

const clampInt = (value: unknown, min: number, max: number, fallback: number): number => {
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
};

/**
 * Strips external @import statements (keeping self-hosted deployments from
 * leaking requests to third-party hosts), legacy expression()/javascript: URLs,
 * and closing </style> tags.
 */
export function sanitizeCustomCss(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    let css = raw.slice(0, MAX_CUSTOM_CSS_LENGTH);
    // Strip @import rules (terminated by ; or newline).
    css = css.replace(/@import\b[^;\n]*(?:;|\n|$)/gi, '');
    // Strip </style to prevent breakout if ever serialized.
    css = css.replace(/<\/style/gi, '');
    // Strip legacy IE expression() and javascript: URIs.
    css = css.replace(/expression\s*\(/gi, '');
    css = css.replace(/javascript\s*:/gi, '');
    return css;
}

export function sanitizeImageUrl(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim().slice(0, MAX_IMAGE_URL_LENGTH);
    if (!trimmed) return '';
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
        return parsed.toString();
    } catch {
        return '';
    }
}

export function sanitizeGradient(raw: unknown): string {
    if (typeof raw !== 'string') return DEFAULT_WORKSPACE_BACKGROUND.gradient;
    const trimmed = raw.trim().slice(0, MAX_GRADIENT_LENGTH);
    if (!trimmed) return DEFAULT_WORKSPACE_BACKGROUND.gradient;
    if (/url\s*\(|expression\s*\(|javascript\s*:/i.test(trimmed)) {
        return DEFAULT_WORKSPACE_BACKGROUND.gradient;
    }
    return SAFE_GRADIENT_RE.test(trimmed) ? trimmed : DEFAULT_WORKSPACE_BACKGROUND.gradient;
}

export function sanitizeBackground(raw: unknown, base: WorkspaceBackground = DEFAULT_WORKSPACE_BACKGROUND): WorkspaceBackground {
    if (!raw || typeof raw !== 'object') return { ...base };
    const src = raw as Record<string, unknown>;
    const mode = typeof src.mode === 'string' && (ALLOWED_MODES as readonly string[]).includes(src.mode)
        ? (src.mode as BackgroundMode)
        : base.mode;
    const rawInterval = src.intervalSeconds !== undefined ? Number(src.intervalSeconds) : base.intervalSeconds;
    const intervalSeconds = rawInterval === 0 ? 0 : clampInt(rawInterval, 15, 3600, base.intervalSeconds);
    return {
        mode,
        imageUrl: src.imageUrl !== undefined ? sanitizeImageUrl(src.imageUrl) : base.imageUrl,
        gradient: src.gradient !== undefined ? sanitizeGradient(src.gradient) : base.gradient,
        intervalSeconds,
        dimOpacity: src.dimOpacity !== undefined ? clampInt(src.dimOpacity, 0, 85, base.dimOpacity) : base.dimOpacity,
        blurPx: src.blurPx !== undefined ? clampInt(src.blurPx, 0, 24, base.blurPx) : base.blurPx,
        cardOpacity: src.cardOpacity !== undefined ? clampInt(src.cardOpacity, 50, 100, base.cardOpacity) : base.cardOpacity,
        cardBlurPx: src.cardBlurPx !== undefined ? clampInt(src.cardBlurPx, 0, 20, base.cardBlurPx) : base.cardBlurPx,
        disableOnMobile: src.disableOnMobile !== undefined ? Boolean(src.disableOnMobile) : base.disableOnMobile,
    };
}

export function sanitizePanelItems(raw: unknown): PanelLayoutItem[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const items: PanelLayoutItem[] = [];
    for (const entry of raw) {
        if (!entry || typeof entry !== 'object') continue;
        const e = entry as Record<string, unknown>;
        const id = typeof e.id === 'string' ? e.id.trim() : '';
        if (!PANEL_ID_RE.test(id) || seen.has(id)) continue;
        seen.add(id);
        const w = clampInt(e.w, 2, 12, 12);
        const x = clampInt(e.x, 0, 12 - w, 0);
        const y = clampInt(e.y, 0, 200, items.length);
        const h = e.h === null || e.h === undefined || e.h === '' ? null : clampInt(e.h, 2, 24, 4);
        items.push({
            id,
            x,
            y,
            w,
            h,
            ...(e.collapsed ? { collapsed: true } : {}),
            ...(e.hidden ? { hidden: true } : {}),
        });
        if (items.length >= MAX_PANELS_PER_PAGE) break;
    }
    return items;
}

export function sanitizePageLayouts(raw: unknown): Record<string, PanelLayoutItem[]> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: Record<string, PanelLayoutItem[]> = {};
    let count = 0;
    for (const [pageId, value] of Object.entries(raw as Record<string, unknown>)) {
        if (!PAGE_ID_RE.test(pageId)) continue;
        if (value === null) continue; // Explicit removal
        const items = sanitizePanelItems(value);
        if (items.length > 0) {
            out[pageId] = items;
            count++;
            if (count >= MAX_PAGES) break;
        }
    }
    return out;
}

export function parseWorkspaceCustomization(raw: unknown): WorkspaceCustomization {
    let parsed: unknown = raw;
    if (typeof raw === 'string') {
        if (!raw.trim()) return { ...DEFAULT_WORKSPACE_CUSTOMIZATION, background: { ...DEFAULT_WORKSPACE_BACKGROUND }, pageLayouts: {} };
        try {
            parsed = JSON.parse(raw);
        } catch {
            return { ...DEFAULT_WORKSPACE_CUSTOMIZATION, background: { ...DEFAULT_WORKSPACE_BACKGROUND }, pageLayouts: {} };
        }
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ...DEFAULT_WORKSPACE_CUSTOMIZATION, background: { ...DEFAULT_WORKSPACE_BACKGROUND }, pageLayouts: {} };
    }
    const obj = parsed as Record<string, unknown>;
    return {
        customCss: sanitizeCustomCss(obj.customCss),
        background: sanitizeBackground(obj.background),
        pageLayouts: sanitizePageLayouts(obj.pageLayouts),
    };
}

/**
 * Applies a partial update to an existing WorkspaceCustomization. Supports
 * updating `customCss`, `background`, `pageLayouts`, or a single page via
 * `pageLayout: { pageId, items }` (where `items: null` resets that page).
 */
export function mergeWorkspaceCustomization(
    current: WorkspaceCustomization,
    patch: Record<string, unknown>,
): WorkspaceCustomization {
    if (patch.resetAll === true) {
        return {
            customCss: '',
            background: { ...DEFAULT_WORKSPACE_BACKGROUND },
            pageLayouts: {},
        };
    }

    const next: WorkspaceCustomization = {
        customCss: patch.customCss !== undefined ? sanitizeCustomCss(patch.customCss) : current.customCss,
        background: patch.background !== undefined ? sanitizeBackground(patch.background, current.background) : { ...current.background },
        pageLayouts: patch.pageLayouts !== undefined ? sanitizePageLayouts(patch.pageLayouts) : { ...current.pageLayouts },
    };

    if (patch.pageLayout && typeof patch.pageLayout === 'object' && !Array.isArray(patch.pageLayout)) {
        const pl = patch.pageLayout as { pageId?: unknown; items?: unknown };
        if (typeof pl.pageId === 'string' && PAGE_ID_RE.test(pl.pageId)) {
            if (pl.items === null || (Array.isArray(pl.items) && pl.items.length === 0)) {
                delete next.pageLayouts[pl.pageId];
            } else {
                const sanitized = sanitizePanelItems(pl.items);
                if (sanitized.length > 0) {
                    next.pageLayouts[pl.pageId] = sanitized;
                }
            }
        }
    }

    return next;
}
