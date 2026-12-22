import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
    AlertTriangle,
    Check,
    Code2,
    Globe,
    Image as ImageIcon,
    Laptop,
    Loader2,
    Paintbrush,
    RefreshCw,
    RotateCcw,
    Sparkles,
    Trash2,
} from 'lucide-react';
import { Button, Card, CardContent, Input } from '../ui';
import { api } from '../../lib/api';
import {
    DEFAULT_BACKGROUND,
    GRADIENT_PRESETS,
    useWorkspaceCustomization,
    type BackgroundMode,
    type CustomizationSource,
    type WorkspaceBackground,
} from '../../contexts/WorkspaceCustomizationContext';

const INTERVAL_OPTIONS = [
    { value: 30, labelKey: '30s' },
    { value: 60, labelKey: '1m' },
    { value: 120, labelKey: '2m' },
    { value: 300, labelKey: '5m' },
    { value: 900, labelKey: '15m' },
    { value: 0, labelKey: 'manual' },
] as const;

const CSS_SNIPPETS = [
    {
        id: 'glass',
        titleKey: 'glassCards',
        code: `/* Frosted glass panels */\n.card-nexus {\n  backdrop-filter: blur(14px);\n  border-color: rgb(var(--border) / 0.55);\n}`,
    },
    {
        id: 'compact',
        titleKey: 'compactHeader',
        code: `/* Tighter top bar */\n[data-workspace-header] > div {\n  height: 3.25rem;\n}`,
    },
    {
        id: 'accent',
        titleKey: 'customAccent',
        code: `/* Custom primary RGB colour */\n:root {\n  --primary: 99 102 241;\n  --ring: 99 102 241;\n}`,
    },
];

const WorkspaceCustomizationCard: React.FC = () => {
    const { t } = useTranslation(['settings', 'common']);
    const {
        source,
        setSource,
        effective,
        canSaveServer,
        cssDisabledByUrl,
        triggerNextPhoto,
        saveCustomCss,
        saveBackground,
        resetAll,
    } = useWorkspaceCustomization();

    const [bgDraft, setBgDraft] = useState<WorkspaceBackground>(effective.background);
    const [cssDraft, setCssDraft] = useState(effective.customCss);
    const [immichConnected, setImmichConnected] = useState<boolean | null>(null);
    const [savingTarget, setSavingTarget] = useState<string | null>(null);
    const [statusMessage, setStatusMessage] = useState<{ ok: boolean; text: string } | null>(null);

    // Sync local draft whenever source switches or server broadcasts an update.
    useEffect(() => {
        setBgDraft(effective.background);
    }, [effective.background, source]);

    useEffect(() => {
        setCssDraft(effective.customCss);
    }, [effective.customCss, source]);

    // Check whether Immich is configured so we can guide users if not.
    useEffect(() => {
        let cancelled = false;
        api.get<{ success: boolean; data: Array<{ service?: string; provider?: string; enabled?: boolean }> }>('/api/integrations')
            .then((res) => {
                if (cancelled) return;
                const list = Array.isArray(res.data) ? res.data : [];
                const found = list.some((i) => (i.service === 'immich' || i.provider === 'immich') && i.enabled !== false);
                setImmichConnected(found);
            })
            .catch(() => {
                if (!cancelled) setImmichConnected(null);
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const flashStatus = (ok: boolean, text: string) => {
        setStatusMessage({ ok, text });
    };

    const handleSaveBackground = async (target: CustomizationSource) => {
        setSavingTarget(`bg-${target}`);
        setStatusMessage(null);
        try {
            await saveBackground(bgDraft, target);
            flashStatus(
                true,
                target === 'server'
                    ? t('settings:workspace.savedServer')
                    : t('settings:workspace.savedDevice'),
            );
        } catch {
            flashStatus(false, t('settings:workspace.saveError'));
        } finally {
            setSavingTarget(null);
        }
    };

    const handleSaveCss = async (target: CustomizationSource) => {
        setSavingTarget(`css-${target}`);
        setStatusMessage(null);
        try {
            await saveCustomCss(cssDraft, target);
            flashStatus(
                true,
                target === 'server'
                    ? t('settings:workspace.savedServer')
                    : t('settings:workspace.savedDevice'),
            );
        } catch {
            flashStatus(false, t('settings:workspace.saveError'));
        } finally {
            setSavingTarget(null);
        }
    };

    const handleResetScope = async (target: CustomizationSource) => {
        if (!confirm(t('settings:workspace.confirmReset'))) return;
        setSavingTarget(`reset-${target}`);
        setStatusMessage(null);
        try {
            await resetAll(target);
            setBgDraft({ ...DEFAULT_BACKGROUND });
            setCssDraft('');
            flashStatus(true, t('settings:workspace.resetDone'));
        } catch {
            flashStatus(false, t('settings:workspace.saveError'));
        } finally {
            setSavingTarget(null);
        }
    };

    const bgModes: Array<{ value: BackgroundMode; label: string }> = [
        { value: 'none', label: t('settings:workspace.bg.modes.none') },
        { value: 'immich', label: t('settings:workspace.bg.modes.immich') },
        { value: 'image', label: t('settings:workspace.bg.modes.image') },
        { value: 'gradient', label: t('settings:workspace.bg.modes.gradient') },
    ];

    const slider = (
        label: string,
        value: number,
        min: number,
        max: number,
        unit: string,
        onChange: (n: number) => void,
    ) => (
        <label className="block space-y-1">
            <div className="flex items-center justify-between text-micro">
                <span className="font-medium text-foreground">{label}</span>
                <span className="tabular-nums text-muted-foreground">{value}{unit}</span>
            </div>
            <input
                type="range"
                min={min}
                max={max}
                value={value}
                onChange={(e) => onChange(Number(e.target.value))}
                className="w-full accent-primary"
            />
        </label>
    );

    return (
        <Card>
            <CardContent className="p-6">
                <div className="flex items-start gap-4">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-card bg-primary-soft text-primary">
                        <Paintbrush className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-6">
                        <div>
                            <h3 className="text-caption font-semibold text-foreground">{t('settings:workspace.title')}</h3>
                            <p className="mt-1 text-micro text-muted-foreground">{t('settings:workspace.subtitle')}</p>
                        </div>

                        {statusMessage && (
                            <div
                                className={`flex items-center gap-2 rounded-input border px-3 py-2 text-caption ${
                                    statusMessage.ok
                                        ? 'border-success/30 bg-success/10 text-success'
                                        : 'border-danger/30 bg-danger/10 text-danger'
                                }`}
                            >
                                {statusMessage.ok ? <Check className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
                                <span>{statusMessage.text}</span>
                            </div>
                        )}

                        {/* Scope selector: follow server / deployment vs local device override */}
                        <div className="space-y-2">
                            <p className="text-micro font-medium text-muted-foreground">{t('settings:workspace.scope.label')}</p>
                            <div className="inline-flex flex-wrap gap-1 rounded-input border border-border bg-surface-2 p-1">
                                <button
                                    type="button"
                                    onClick={() => setSource('server')}
                                    className={`flex items-center gap-1.5 rounded-input px-3 py-1.5 text-caption font-medium transition-colors ${
                                        source === 'server'
                                            ? 'bg-card text-foreground shadow-surface'
                                            : 'text-muted-foreground hover:text-foreground'
                                    }`}
                                >
                                    <Globe className="h-4 w-4" />
                                    {t('settings:workspace.scope.server')}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setSource('device', true)}
                                    className={`flex items-center gap-1.5 rounded-input px-3 py-1.5 text-caption font-medium transition-colors ${
                                        source === 'device'
                                            ? 'bg-card text-foreground shadow-surface'
                                            : 'text-muted-foreground hover:text-foreground'
                                    }`}
                                >
                                    <Laptop className="h-4 w-4" />
                                    {t('settings:workspace.scope.device')}
                                </button>
                            </div>
                            <p className="text-micro text-muted-foreground">
                                {source === 'server'
                                    ? t('settings:workspace.scope.serverHint')
                                    : t('settings:workspace.scope.deviceHint')}
                            </p>
                        </div>

                        {/* App-wide Background section */}
                        <section className="space-y-4 border-t border-border pt-5">
                            <div className="flex items-center gap-2">
                                <ImageIcon className="h-4 w-4 text-primary" />
                                <h4 className="text-body-sm font-semibold text-foreground">{t('settings:workspace.bg.title')}</h4>
                            </div>

                            <div className="inline-flex flex-wrap gap-1 rounded-input border border-border bg-surface-2 p-1">
                                {bgModes.map((m) => (
                                    <button
                                        key={m.value}
                                        type="button"
                                        onClick={() => setBgDraft((prev) => ({ ...prev, mode: m.value }))}
                                        className={`rounded-input px-3 py-1.5 text-caption font-medium transition-colors ${
                                            bgDraft.mode === m.value
                                                ? 'bg-card text-foreground shadow-surface'
                                                : 'text-muted-foreground hover:text-foreground'
                                        }`}
                                    >
                                        {m.label}
                                    </button>
                                ))}
                            </div>

                            {bgDraft.mode === 'immich' && (
                                <div className="space-y-3 rounded-input border border-border bg-surface-2/40 p-3.5">
                                    {immichConnected === false && (
                                        <p className="text-micro text-muted-foreground">
                                            {t('settings:workspace.bg.immichNotConnected')}{' '}
                                            <Link to="/integrations" className="font-medium text-primary hover:underline">
                                                {t('settings:workspace.bg.openIntegrations')}
                                            </Link>
                                        </p>
                                    )}
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div>
                                            <p className="mb-1.5 text-micro font-medium text-foreground">
                                                {t('settings:workspace.bg.intervalLabel')}
                                            </p>
                                            <div className="inline-flex flex-wrap gap-1 rounded-input border border-border bg-surface-2 p-1">
                                                {INTERVAL_OPTIONS.map((opt) => (
                                                    <button
                                                        key={opt.value}
                                                        type="button"
                                                        onClick={() => setBgDraft((prev) => ({ ...prev, intervalSeconds: opt.value }))}
                                                        className={`rounded-input px-2.5 py-1 text-micro font-medium transition-colors ${
                                                            bgDraft.intervalSeconds === opt.value
                                                                ? 'bg-card text-foreground shadow-surface'
                                                                : 'text-muted-foreground hover:text-foreground'
                                                        }`}
                                                    >
                                                        {t(`settings:workspace.bg.intervals.${opt.labelKey}`)}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                        <Button
                                            type="button"
                                            variant="secondary"
                                            size="sm"
                                            onClick={triggerNextPhoto}
                                        >
                                            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                                            {t('settings:workspace.bg.nextPhoto')}
                                        </Button>
                                    </div>
                                </div>
                            )}

                            {bgDraft.mode === 'image' && (
                                <div className="space-y-2 rounded-input border border-border bg-surface-2/40 p-3.5">
                                    <Input
                                        label={t('settings:workspace.bg.imageUrlLabel')}
                                        type="url"
                                        value={bgDraft.imageUrl}
                                        onChange={(e) => setBgDraft((prev) => ({ ...prev, imageUrl: e.target.value }))}
                                        placeholder="https://example.com/wallpaper.jpg"
                                    />
                                    <p className="text-micro text-muted-foreground">{t('settings:workspace.bg.imageUrlHint')}</p>
                                </div>
                            )}

                            {bgDraft.mode === 'gradient' && (
                                <div className="space-y-3 rounded-input border border-border bg-surface-2/40 p-3.5">
                                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                                        {GRADIENT_PRESETS.map((preset) => {
                                            const active = bgDraft.gradient === preset.value;
                                            return (
                                                <button
                                                    key={preset.id}
                                                    type="button"
                                                    onClick={() => setBgDraft((prev) => ({ ...prev, gradient: preset.value }))}
                                                    className={`relative h-12 overflow-hidden rounded-input border-2 transition-transform hover:scale-[1.02] ${
                                                        active ? 'border-primary ring-2 ring-primary/30' : 'border-border'
                                                    }`}
                                                    style={{ backgroundImage: preset.value }}
                                                >
                                                    <span className="absolute bottom-1 left-2 rounded bg-black/50 px-1.5 py-0.5 text-[10px] font-medium text-white">
                                                        {t(`settings:workspace.bg.gradients.${preset.labelKey}`)}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                    <Input
                                        label={t('settings:workspace.bg.customGradientLabel')}
                                        value={bgDraft.gradient}
                                        onChange={(e) => setBgDraft((prev) => ({ ...prev, gradient: e.target.value }))}
                                        placeholder="linear-gradient(135deg, #1e293b 0%, #3b1d4a 100%)"
                                    />
                                </div>
                            )}

                            {bgDraft.mode !== 'none' && (
                                <div className="grid grid-cols-1 gap-4 rounded-input border border-border bg-surface-2/40 p-3.5 sm:grid-cols-2">
                                    {slider(
                                        t('settings:workspace.bg.dimLabel'),
                                        bgDraft.dimOpacity,
                                        0,
                                        85,
                                        '%',
                                        (dimOpacity) => setBgDraft((prev) => ({ ...prev, dimOpacity })),
                                    )}
                                    {bgDraft.mode !== 'gradient' && slider(
                                        t('settings:workspace.bg.blurLabel'),
                                        bgDraft.blurPx,
                                        0,
                                        24,
                                        'px',
                                        (blurPx) => setBgDraft((prev) => ({ ...prev, blurPx })),
                                    )}
                                    {slider(
                                        t('settings:workspace.bg.cardOpacityLabel'),
                                        bgDraft.cardOpacity,
                                        50,
                                        100,
                                        '%',
                                        (cardOpacity) => setBgDraft((prev) => ({ ...prev, cardOpacity })),
                                    )}
                                    {slider(
                                        t('settings:workspace.bg.cardBlurLabel'),
                                        bgDraft.cardBlurPx,
                                        0,
                                        20,
                                        'px',
                                        (cardBlurPx) => setBgDraft((prev) => ({ ...prev, cardBlurPx })),
                                    )}
                                    <label className="flex cursor-pointer items-center gap-2 text-caption text-foreground sm:col-span-2">
                                        <input
                                            type="checkbox"
                                            checked={bgDraft.disableOnMobile}
                                            onChange={(e) => setBgDraft((prev) => ({ ...prev, disableOnMobile: e.target.checked }))}
                                            className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
                                        />
                                        <span>{t('settings:workspace.bg.disableOnMobile')}</span>
                                    </label>
                                </div>
                            )}

                            <div className="flex flex-wrap justify-end gap-2">
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    disabled={savingTarget !== null}
                                    onClick={() => void handleSaveBackground('device')}
                                >
                                    {savingTarget === 'bg-device' ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Laptop className="mr-1.5 h-3.5 w-3.5" />}
                                    {t('settings:workspace.saveDevice')}
                                </Button>
                                {canSaveServer && (
                                    <Button
                                        type="button"
                                        size="sm"
                                        disabled={savingTarget !== null}
                                        onClick={() => void handleSaveBackground('server')}
                                    >
                                        {savingTarget === 'bg-server' ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Globe className="mr-1.5 h-3.5 w-3.5" />}
                                        {t('settings:workspace.saveServer')}
                                    </Button>
                                )}
                            </div>
                        </section>

                        {/* Custom CSS section */}
                        <section className="space-y-3 border-t border-border pt-5">
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <Code2 className="h-4 w-4 text-primary" />
                                    <h4 className="text-body-sm font-semibold text-foreground">{t('settings:workspace.css.title')}</h4>
                                </div>
                                <span className="text-micro tabular-nums text-muted-foreground">
                                    {cssDraft.length.toLocaleString()} / 50,000
                                </span>
                            </div>
                            <p className="text-micro text-muted-foreground">{t('settings:workspace.css.subtitle')}</p>

                            {cssDisabledByUrl && (
                                <div className="flex items-center gap-2 rounded-input border border-warning/40 bg-warning/10 px-3 py-2 text-caption text-warning">
                                    <AlertTriangle className="h-4 w-4 shrink-0" />
                                    <span>{t('settings:workspace.css.safeModeActive')}</span>
                                </div>
                            )}

                            <textarea
                                value={cssDraft}
                                onChange={(e) => setCssDraft(e.target.value)}
                                spellCheck={false}
                                rows={8}
                                maxLength={50_000}
                                placeholder={t('settings:workspace.css.placeholder')}
                                className="input-nexus w-full py-2.5 font-mono text-caption leading-relaxed"
                            />

                            <details className="rounded-input border border-border bg-surface-2/40 px-3 py-2 text-micro text-muted-foreground">
                                <summary className="cursor-pointer font-medium text-foreground">
                                    {t('settings:workspace.css.referenceTitle')}
                                </summary>
                                <div className="mt-2 space-y-2">
                                    <p>{t('settings:workspace.css.tokensList')}</p>
                                    <div className="flex flex-wrap gap-1.5">
                                        {CSS_SNIPPETS.map((snippet) => (
                                            <button
                                                key={snippet.id}
                                                type="button"
                                                onClick={() =>
                                                    setCssDraft((prev) =>
                                                        prev.trim() ? `${prev.trimEnd()}\n\n${snippet.code}` : snippet.code,
                                                    )
                                                }
                                                className="inline-flex items-center gap-1 rounded-pill border border-border bg-card px-2.5 py-1 text-micro font-medium text-foreground hover:border-primary"
                                            >
                                                <Sparkles className="h-3 w-3 text-primary" />
                                                {t(`settings:workspace.css.snippets.${snippet.titleKey}`)}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </details>

                            <p className="text-micro text-muted-foreground">{t('settings:workspace.css.safetyNote')}</p>

                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    disabled={!cssDraft}
                                    onClick={() => setCssDraft('')}
                                >
                                    <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                                    {t('settings:workspace.css.clear')}
                                </Button>
                                <div className="flex flex-wrap gap-2">
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        disabled={savingTarget !== null}
                                        onClick={() => void handleSaveCss('device')}
                                    >
                                        {savingTarget === 'css-device' ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Laptop className="mr-1.5 h-3.5 w-3.5" />}
                                        {t('settings:workspace.saveDevice')}
                                    </Button>
                                    {canSaveServer && (
                                        <Button
                                            type="button"
                                            size="sm"
                                            disabled={savingTarget !== null}
                                            onClick={() => void handleSaveCss('server')}
                                        >
                                            {savingTarget === 'css-server' ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Globe className="mr-1.5 h-3.5 w-3.5" />}
                                            {t('settings:workspace.saveServer')}
                                        </Button>
                                    )}
                                </div>
                            </div>
                        </section>

                        {/* Reset all customizations */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
                            <p className="text-micro text-muted-foreground">{t('settings:workspace.layoutHint')}</p>
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                disabled={savingTarget !== null || (source === 'server' && !canSaveServer)}
                                onClick={() => void handleResetScope(source)}
                            >
                                <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                                {t('settings:workspace.resetAll')}
                            </Button>
                        </div>
                    </div>
                </div>
            </CardContent>
        </Card>
    );
};

export default WorkspaceCustomizationCard;
