import { describe, expect, it } from 'vitest';
import {
    DEFAULT_WORKSPACE_BACKGROUND,
    DEFAULT_WORKSPACE_CUSTOMIZATION,
    MAX_CUSTOM_CSS_LENGTH,
    mergeWorkspaceCustomization,
    parseWorkspaceCustomization,
    sanitizeBackground,
    sanitizeCustomCss,
    sanitizeGradient,
    sanitizeImageUrl,
    sanitizePageLayouts,
    sanitizePanelItems,
} from '../src/lib/workspaceCustomization.js';
import {
    buildDefaultLayout,
    compactLayout,
    mergeLayoutWithDefaults,
    movePanel,
    resizePanel,
} from '../../client/src/lib/gridLayout.js';

describe('workspaceCustomization sanitization & schema', () => {
    it('sanitizes Custom CSS while preserving valid styles', () => {
        const input = [
            '@import url("https://evil.example/a.css");',
            '.card-nexus { border-radius: 20px; }',
            'body { width: expression(alert(1)); background: url(javascript:alert(1)); }',
            '</style><script>alert(1)</script>',
        ].join('\n');

        const result = sanitizeCustomCss(input);
        expect(result).toContain('.card-nexus { border-radius: 20px; }');
        expect(result.toLowerCase()).not.toContain('@import');
        expect(result.toLowerCase()).not.toContain('expression(');
        expect(result.toLowerCase()).not.toContain('javascript:');
        expect(result.toLowerCase()).not.toContain('</style');
    });

    it('caps Custom CSS at MAX_CUSTOM_CSS_LENGTH', () => {
        const oversized = 'a'.repeat(MAX_CUSTOM_CSS_LENGTH + 5000);
        expect(sanitizeCustomCss(oversized).length).toBe(MAX_CUSTOM_CSS_LENGTH);
    });

    it('validates wallpaper URLs and rejects unsafe schemes', () => {
        expect(sanitizeImageUrl('https://photos.example.com/bg.jpg')).toBe('https://photos.example.com/bg.jpg');
        expect(sanitizeImageUrl('http://192.168.1.50:2283/bg.png')).toBe('http://192.168.1.50:2283/bg.png');
        expect(sanitizeImageUrl('javascript:alert(1)')).toBe('');
        expect(sanitizeImageUrl('data:image/svg+xml,<svg/>')).toBe('');
        expect(sanitizeImageUrl('not a url')).toBe('');
    });

    it('validates CSS gradients and falls back on unsafe values', () => {
        const safe = 'linear-gradient(135deg, #0f172a 0%, #1e3a5f 100%)';
        expect(sanitizeGradient(safe)).toBe(safe);
        expect(sanitizeGradient('linear-gradient(url(https://evil.example/x.png))')).toBe(
            DEFAULT_WORKSPACE_BACKGROUND.gradient,
        );
        expect(sanitizeGradient('red; background: url(evil)')).toBe(
            DEFAULT_WORKSPACE_BACKGROUND.gradient,
        );
    });

    it('clamps background sliders and preserves manual 0s interval', () => {
        const bg = sanitizeBackground({
            mode: 'immich',
            intervalSeconds: 0,
            dimOpacity: 200,
            blurPx: -5,
            cardOpacity: 10,
            cardBlurPx: 99,
            disableOnMobile: true,
        });

        expect(bg.mode).toBe('immich');
        expect(bg.intervalSeconds).toBe(0);
        expect(bg.dimOpacity).toBe(85);
        expect(bg.blurPx).toBe(0);
        expect(bg.cardOpacity).toBe(50);
        expect(bg.cardBlurPx).toBe(20);
        expect(bg.disableOnMobile).toBe(true);
    });

    it('sanitizes panel items, clamps x + w <= 12, and drops invalid IDs', () => {
        const items = sanitizePanelItems([
            { id: 'calendar', x: 10, y: 0, w: 6, h: 4, collapsed: true },
            { id: 'calendar', x: 0, y: 1, w: 4, h: null }, // duplicate dropped
            { id: 'bad id!', x: 0, y: 0, w: 6, h: null }, // invalid id dropped
            { id: 'tasks', x: 0, y: 2, w: 1, h: 100, hidden: true },
        ]);

        expect(items).toEqual([
            { id: 'calendar', x: 6, y: 0, w: 6, h: 4, collapsed: true },
            { id: 'tasks', x: 0, y: 2, w: 2, h: 24, hidden: true },
        ]);
    });

    it('supports partial merges and resetting a single page layout to null', () => {
        const initial = parseWorkspaceCustomization({
            customCss: '.card-nexus { opacity: 0.9; }',
            background: { mode: 'gradient', dimOpacity: 40 },
            pageLayouts: {
                dashboard: [{ id: 'notes', x: 0, y: 0, w: 6, h: null }],
                tasks: [{ id: 'list', x: 0, y: 0, w: 12, h: null }],
            },
        });

        // Update one page without disturbing customCss, background, or other pages.
        const patched = mergeWorkspaceCustomization(initial, {
            pageLayout: {
                pageId: 'dashboard',
                items: [{ id: 'notes', x: 6, y: 0, w: 6, h: 5, collapsed: true }],
            },
        });
        expect(patched.customCss).toBe('.card-nexus { opacity: 0.9; }');
        expect(patched.background.mode).toBe('gradient');
        expect(patched.pageLayouts.dashboard).toEqual([
            { id: 'notes', x: 6, y: 0, w: 6, h: 5, collapsed: true },
        ]);
        expect(patched.pageLayouts.tasks).toHaveLength(1);

        // Reset one page via null removes only that page's custom layout.
        const resetOne = mergeWorkspaceCustomization(patched, {
            pageLayout: { pageId: 'dashboard', items: null },
        });
        expect(resetOne.pageLayouts.dashboard).toBeUndefined();
        expect(resetOne.pageLayouts.tasks).toHaveLength(1);

        // Full reset returns defaults cleanly.
        const fullReset = mergeWorkspaceCustomization(resetOne, { resetAll: true });
        expect(fullReset).toEqual(DEFAULT_WORKSPACE_CUSTOMIZATION);
    });

    it('rejects invalid page IDs in sanitizePageLayouts', () => {
        const layouts = sanitizePageLayouts({
            dashboard: [{ id: 'notes', x: 0, y: 0, w: 6, h: null }],
            '../bad': [{ id: 'notes', x: 0, y: 0, w: 6, h: null }],
        });
        expect(Object.keys(layouts)).toEqual(['dashboard']);
    });
});

describe('gridLayout snap-to-grid engine', () => {
    it('flows default panels left-to-right across 12 columns', () => {
        const layout = buildDefaultLayout([
            { id: 'a', defaultW: 6 },
            { id: 'b', defaultW: 6 },
            { id: 'c', defaultW: 12 },
        ]);

        expect(layout.find((i) => i.id === 'a')).toMatchObject({ x: 0, y: 0, w: 6 });
        expect(layout.find((i) => i.id === 'b')).toMatchObject({ x: 6, y: 0, w: 6 });
        expect(layout.find((i) => i.id === 'c')).toMatchObject({ x: 0, y: 3, w: 12 });
    });

    it('resolves collisions when moving or resizing panels', () => {
        const base = buildDefaultLayout([
            { id: 'a', defaultW: 6, defaultH: 3 },
            { id: 'b', defaultW: 6, defaultH: 3 },
        ]);

        // Move panel 'b' directly onto panel 'a' -> 'a' must shift below 'b'.
        const moved = movePanel(base, 'b', 0, 0);
        const aAfterMove = moved.find((i) => i.id === 'a')!;
        const bAfterMove = moved.find((i) => i.id === 'b')!;
        expect(bAfterMove).toMatchObject({ x: 0, y: 0 });
        expect(aAfterMove.y).toBeGreaterThanOrEqual(bAfterMove.y + 3);

        // Resize panel 'a' wider than remaining space -> x clamps so x + w <= 12.
        const resized = resizePanel(base, 'b', 10, 5, 3);
        const bResized = resized.find((i) => i.id === 'b')!;
        expect(bResized.w).toBe(10);
        expect(bResized.x + bResized.w).toBeLessThanOrEqual(12);
        expect(bResized.h).toBe(5);
    });

    it('merges saved layouts with newly added panels and drops stale ones', () => {
        const merged = mergeLayoutWithDefaults(
            [
                { id: 'a', defaultW: 6 },
                { id: 'c', defaultW: 6 },
            ],
            [
                { id: 'a', x: 0, y: 0, w: 8, h: null, collapsed: true },
                { id: 'removed', x: 0, y: 2, w: 6, h: null },
            ],
        );

        expect(merged.map((i) => i.id)).toEqual(['a', 'c']);
        expect(merged.find((i) => i.id === 'a')).toMatchObject({ w: 8, collapsed: true });
    });

    it('compacts gaps left by hidden panels without touching hidden items', () => {
        const compacted = compactLayout([
            { id: 'a', x: 0, y: 0, w: 12, h: 3, hidden: true },
            { id: 'b', x: 0, y: 5, w: 12, h: 3 },
        ]);

        expect(compacted.find((i) => i.id === 'b')?.y).toBe(0);
        expect(compacted.find((i) => i.id === 'a')?.hidden).toBe(true);
    });
});
