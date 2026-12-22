import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from './AuthContext';
import { useWebSocketUpdates } from '../hooks/useWebSocketUpdates';

export type BackgroundMode = 'none' | 'immich' | 'image' | 'gradient';
export type CustomizationSource = 'server' | 'device';

export interface WorkspaceBackground {
    mode: BackgroundMode;
    imageUrl: string;
    gradient: string;
    intervalSeconds: number;
    dimOpacity: number;
    blurPx: number;
    cardOpacity: number;
    cardBlurPx: number;
    disableOnMobile: boolean;
}

export interface PanelLayoutItem {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number | null;
    collapsed?: boolean;
    hidden?: boolean;
}

export interface WorkspaceCustomization {
    customCss: string;
    background: WorkspaceBackground;
    pageLayouts: Record<string, PanelLayoutItem[]>;
}

export const GRADIENT_PRESETS: ReadonlyArray<{ id: string; labelKey: string; value: string }> = [
    { id: 'twilight', labelKey: 'twilight', value: 'linear-gradient(135deg, #1e293b 0%, #3b1d4a 50%, #7c2d48 100%)' },
    { id: 'ocean', labelKey: 'ocean', value: 'linear-gradient(135deg, #0f172a 0%, #1e3a5f 52%, #0e7490 100%)' },
    { id: 'forest', labelKey: 'forest', value: 'linear-gradient(135deg, #0c1f1a 0%, #1b4332 55%, #2d6a4f 100%)' },
    { id: 'sunset', labelKey: 'sunset', value: 'linear-gradient(135deg, #431407 0%, #9a3412 50%, #be185d 100%)' },
    { id: 'warmPaper', labelKey: 'warmPaper', value: 'linear-gradient(135deg, #f7f2e9 0%, #f1e3d3 50%, #e7d4c0 100%)' },
    { id: 'aurora', labelKey: 'aurora', value: 'linear-gradient(135deg, #1e1b4b 0%, #312e81 45%, #0f766e 100%)' },
];

export const DEFAULT_BACKGROUND: WorkspaceBackground = {
    mode: 'none',
    imageUrl: '',
    gradient: GRADIENT_PRESETS[0].value,
    intervalSeconds: 120,
    dimOpacity: 35,
    blurPx: 0,
    cardOpacity: 86,
    cardBlurPx: 12,
    disableOnMobile: false,
};

export const DEFAULT_CUSTOMIZATION: WorkspaceCustomization = {
    customCss: '',
    background: { ...DEFAULT_BACKGROUND },
    pageLayouts: {},
};

const SOURCE_KEY = 'of_workspace_source';
const DEVICE_KEY = 'of_workspace_device';
const STYLE_ELEMENT_ID = 'openfamily-custom-css';

export function sanitizeClientCss(raw: string): string {
    return raw
        .slice(0, 50_000)
        .replace(/@import\b[^;\n]*(?:;|\n|$)/gi, '')
        .replace(/<\/style/gi, '')
        .replace(/expression\s*\(/gi, '')
        .replace(/javascript\s*:/gi, '');
}

function normalizeCustomization(raw: unknown): WorkspaceCustomization {
    if (!raw || typeof raw !== 'object') {
        return { customCss: '', background: { ...DEFAULT_BACKGROUND }, pageLayouts: {} };
    }
    const obj = raw as Partial<WorkspaceCustomization>;
    const bg = obj.background && typeof obj.background === 'object' ? obj.background : {};
    return {
        customCss: typeof obj.customCss === 'string' ? sanitizeClientCss(obj.customCss) : '',
        background: {
            ...DEFAULT_BACKGROUND,
            ...bg,
        },
        pageLayouts: obj.pageLayouts && typeof obj.pageLayouts === 'object' ? { ...obj.pageLayouts } : {},
    };
}

function loadDeviceCustomization(): WorkspaceCustomization {
    try {
        const raw = localStorage.getItem(DEVICE_KEY);
        return raw ? normalizeCustomization(JSON.parse(raw)) : { customCss: '', background: { ...DEFAULT_BACKGROUND }, pageLayouts: {} };
    } catch {
        return { customCss: '', background: { ...DEFAULT_BACKGROUND }, pageLayouts: {} };
    }
}

function persistDeviceCustomization(config: WorkspaceCustomization): void {
    try {
        localStorage.setItem(DEVICE_KEY, JSON.stringify(config));
    } catch {
        /* private mode or quota exceeded */
    }
}

function isNoCssRequested(): boolean {
    try {
        const searchParams = new URLSearchParams(window.location.search);
        if (searchParams.get('nocss') === '1') return true;
        const hash = window.location.hash;
        const qIndex = hash.indexOf('?');
        if (qIndex >= 0) {
            return new URLSearchParams(hash.slice(qIndex + 1)).get('nocss') === '1';
        }
    } catch {
        /* ignore */
    }
    return false;
}

interface WorkspaceCustomizationContextValue {
    /** Whether this device follows the server/deployment customization or uses local device overrides. */
    source: CustomizationSource;
    setSource: (source: CustomizationSource, copyCurrentIfEmpty?: boolean) => void;
    serverConfig: WorkspaceCustomization;
    deviceConfig: WorkspaceCustomization;
    /** Active customization rendered on screen right now. */
    effective: WorkspaceCustomization;
    /** True when the signed-in user may save server/deployment-wide settings (parents). */
    canSaveServer: boolean;
    /** True when `?nocss=1` is present in the URL as a recovery escape hatch. */
    cssDisabledByUrl: boolean;
    /** True while an app-wide background is actively displayed (for translucent card styling). */
    hasActiveBackground: boolean;
    /** Monotonic counter incremented when the user clicks "Next photo". */
    photoNonce: number;
    triggerNextPhoto: () => void;

    saveCustomCss: (css: string, target: CustomizationSource) => Promise<void>;
    saveBackground: (background: WorkspaceBackground, target: CustomizationSource) => Promise<void>;
    savePageLayout: (pageId: string, items: PanelLayoutItem[] | null, target: CustomizationSource) => Promise<void>;
    resetAll: (target: CustomizationSource) => Promise<void>;

    /** Page board Edit Layout state (shared between Layout header button and active WorkspaceBoard). */
    editMode: boolean;
    setEditMode: (editing: boolean) => void;
    activeBoardPageId: string | null;
    registerBoard: (pageId: string) => () => void;
}

const WorkspaceCustomizationContext = createContext<WorkspaceCustomizationContextValue | undefined>(undefined);

export const WorkspaceCustomizationProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const { isAuthenticated, user } = useAuth();
    const location = useLocation();
    const canSaveServer = Boolean(user?.is_owner) || (user?.role ?? '').toLowerCase() !== 'enfant';

    const [source, setSourceState] = useState<CustomizationSource>(() => {
        try {
            return localStorage.getItem(SOURCE_KEY) === 'device' ? 'device' : 'server';
        } catch {
            return 'server';
        }
    });
    const [serverConfig, setServerConfig] = useState<WorkspaceCustomization>(() => normalizeCustomization(null));
    const [deviceConfig, setDeviceConfig] = useState<WorkspaceCustomization>(loadDeviceCustomization);
    const [photoNonce, setPhotoNonce] = useState(0);
    const [editMode, setEditMode] = useState(false);
    const [activeBoardPageId, setActiveBoardPageId] = useState<string | null>(null);
    const [isMobileViewport, setIsMobileViewport] = useState(() =>
        typeof window !== 'undefined' ? window.innerWidth < 768 : false,
    );

    const cssDisabledByUrl = useMemo(() => isNoCssRequested(), [location.search, location.hash]);

    useEffect(() => {
        const onResize = () => setIsMobileViewport(window.innerWidth < 768);
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);

    // Exit layout edit mode when navigating to another page.
    useEffect(() => {
        setEditMode(false);
    }, [location.pathname]);

    const loadServerConfig = useCallback(async () => {
        if (!isAuthenticated) {
            setServerConfig(normalizeCustomization(null));
            return;
        }
        try {
            const res = await api.get<{ success: boolean; data: WorkspaceCustomization }>('/api/auth/workspace-customization');
            if (res.success && res.data) {
                setServerConfig(normalizeCustomization(res.data));
            }
        } catch {
            /* graceful fallback to defaults (e.g. demo mode or older server) */
        }
    }, [isAuthenticated]);

    useEffect(() => {
        void loadServerConfig();
    }, [loadServerConfig]);

    useWebSocketUpdates('workspace', () => {
        void loadServerConfig();
    });

    const effective = source === 'device' ? deviceConfig : serverConfig;

    const hasActiveBackground = useMemo(() => {
        const bg = effective.background;
        if (bg.mode === 'none') return false;
        if (bg.disableOnMobile && isMobileViewport) return false;
        if (bg.mode === 'image' && !bg.imageUrl.trim()) return false;
        return true;
    }, [effective.background, isMobileViewport]);

    // Inject or remove Custom CSS <style> tag in <head>.
    useEffect(() => {
        const existing = document.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null;
        if (!isAuthenticated || cssDisabledByUrl || !effective.customCss.trim()) {
            existing?.remove();
            return;
        }
        const styleEl = existing ?? document.createElement('style');
        styleEl.id = STYLE_ELEMENT_ID;
        styleEl.textContent = sanitizeClientCss(effective.customCss);
        if (!existing) document.head.appendChild(styleEl);
        return () => {
            // Leave style mounted across soft updates; unmount cleanup happens when auth/css clears.
        };
    }, [isAuthenticated, cssDisabledByUrl, effective.customCss]);

    // Sync glassmorphism CSS variables onto <html> when an app-wide background is active.
    useEffect(() => {
        const root = document.documentElement;
        if (isAuthenticated && hasActiveBackground) {
            root.setAttribute('data-custom-bg', 'true');
            root.style.setProperty('--of-card-alpha', (effective.background.cardOpacity / 100).toFixed(2));
            root.style.setProperty('--of-card-blur', `${effective.background.cardBlurPx}px`);
        } else {
            root.removeAttribute('data-custom-bg');
            root.style.removeProperty('--of-card-alpha');
            root.style.removeProperty('--of-card-blur');
        }
    }, [isAuthenticated, hasActiveBackground, effective.background.cardOpacity, effective.background.cardBlurPx]);

    const setSource = useCallback((next: CustomizationSource, copyCurrentIfEmpty = false) => {
        if (next === 'device' && copyCurrentIfEmpty) {
            setDeviceConfig((prev) => {
                const isEmpty = !prev.customCss && prev.background.mode === 'none' && Object.keys(prev.pageLayouts).length === 0;
                if (!isEmpty) return prev;
                const copy = normalizeCustomization(serverConfig);
                persistDeviceCustomization(copy);
                return copy;
            });
        }
        setSourceState(next);
        try {
            localStorage.setItem(SOURCE_KEY, next);
        } catch {
            /* ignore */
        }
    }, [serverConfig]);

    const saveCustomCss = useCallback(async (css: string, target: CustomizationSource) => {
        const cleaned = sanitizeClientCss(css);
        if (target === 'device') {
            setDeviceConfig((prev) => {
                const next = { ...prev, customCss: cleaned };
                persistDeviceCustomization(next);
                return next;
            });
            setSource('device');
            return;
        }
        const res = await api.put<{ success: boolean; data: WorkspaceCustomization }>('/api/auth/workspace-customization', {
            customCss: cleaned,
        });
        if (res.success && res.data) {
            setServerConfig(normalizeCustomization(res.data));
        }
        setSource('server');
    }, [setSource]);

    const saveBackground = useCallback(async (background: WorkspaceBackground, target: CustomizationSource) => {
        if (target === 'device') {
            setDeviceConfig((prev) => {
                const next = { ...prev, background: { ...background } };
                persistDeviceCustomization(next);
                return next;
            });
            setSource('device');
            return;
        }
        const res = await api.put<{ success: boolean; data: WorkspaceCustomization }>('/api/auth/workspace-customization', {
            background,
        });
        if (res.success && res.data) {
            setServerConfig(normalizeCustomization(res.data));
        }
        setSource('server');
    }, [setSource]);

    const savePageLayout = useCallback(async (pageId: string, items: PanelLayoutItem[] | null, target: CustomizationSource) => {
        if (target === 'device') {
            setDeviceConfig((prev) => {
                const nextLayouts = { ...prev.pageLayouts };
                if (!items || items.length === 0) delete nextLayouts[pageId];
                else nextLayouts[pageId] = items;
                const next = { ...prev, pageLayouts: nextLayouts };
                persistDeviceCustomization(next);
                return next;
            });
            setSource('device');
            return;
        }
        const res = await api.put<{ success: boolean; data: WorkspaceCustomization }>('/api/auth/workspace-customization', {
            pageLayout: { pageId, items },
        });
        if (res.success && res.data) {
            setServerConfig(normalizeCustomization(res.data));
        }
        setSource('server');
    }, [setSource]);

    const resetAll = useCallback(async (target: CustomizationSource) => {
        const blank = normalizeCustomization(null);
        if (target === 'device') {
            setDeviceConfig(blank);
            persistDeviceCustomization(blank);
            return;
        }
        const res = await api.put<{ success: boolean; data: WorkspaceCustomization }>('/api/auth/workspace-customization', blank);
        if (res.success && res.data) {
            setServerConfig(normalizeCustomization(res.data));
        }
    }, []);

    const triggerNextPhoto = useCallback(() => {
        setPhotoNonce((n) => n + 1);
    }, []);

    const boardRef = useRef<string | null>(null);
    const registerBoard = useCallback((pageId: string) => {
        boardRef.current = pageId;
        setActiveBoardPageId(pageId);
        return () => {
            if (boardRef.current === pageId) {
                boardRef.current = null;
                setActiveBoardPageId(null);
            }
        };
    }, []);

    return (
        <WorkspaceCustomizationContext.Provider
            value={{
                source,
                setSource,
                serverConfig,
                deviceConfig,
                effective,
                canSaveServer,
                cssDisabledByUrl,
                hasActiveBackground,
                photoNonce,
                triggerNextPhoto,
                saveCustomCss,
                saveBackground,
                savePageLayout,
                resetAll,
                editMode,
                setEditMode,
                activeBoardPageId,
                registerBoard,
            }}
        >
            {children}
        </WorkspaceCustomizationContext.Provider>
    );
};

export const useWorkspaceCustomization = () => {
    const ctx = useContext(WorkspaceCustomizationContext);
    if (!ctx) throw new Error('useWorkspaceCustomization must be used within WorkspaceCustomizationProvider');
    return ctx;
};
