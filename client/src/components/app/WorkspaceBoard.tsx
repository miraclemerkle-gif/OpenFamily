import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    Check,
    ChevronDown,
    ChevronUp,
    Eye,
    EyeOff,
    Globe,
    GripVertical,
    Laptop,
    Loader2,
    Minus,
    Plus,
    RotateCcw,
} from 'lucide-react';
import { Button } from '../ui';
import { cn } from '../../lib/utils';
import {
    useWorkspaceCustomization,
    type CustomizationSource,
    type PanelLayoutItem,
} from '../../contexts/WorkspaceCustomizationContext';
import {
    GRID_COLS,
    GRID_ROW_HEIGHT,
    buildDefaultLayout,
    compactLayout,
    mergeLayoutWithDefaults,
    movePanel,
    resizePanel,
} from '../../lib/gridLayout';

export interface WorkspacePanelDef {
    id: string;
    title: string;
    defaultW?: number;
    defaultX?: number;
    defaultY?: number;
    defaultH?: number | null;
    minW?: number;
    content: React.ReactNode;
}

interface WorkspaceBoardProps {
    pageId: string;
    panels: WorkspacePanelDef[];
    /**
     * Rendered when the page has no custom layout saved and is not in Edit Mode,
     * preserving the page's exact standard OpenFamily look untouched.
     */
    renderStandard?: () => React.ReactNode;
    className?: string;
}

type DragState =
    | {
        kind: 'move';
        id: string;
        startX: number;
        startY: number;
        origX: number;
        origY: number;
        colWidth: number;
    }
    | {
        kind: 'resize';
        id: string;
        startX: number;
        startY: number;
        origW: number;
        origH: number;
        minW: number;
        colWidth: number;
        heightChanged: boolean;
    };

export const WorkspaceBoard: React.FC<WorkspaceBoardProps> = ({
    pageId,
    panels,
    renderStandard,
    className,
}) => {
    const { t } = useTranslation(['settings', 'common']);
    const {
        source,
        effective,
        canSaveServer,
        editMode,
        setEditMode,
        registerBoard,
        savePageLayout,
    } = useWorkspaceCustomization();

    // Register this page as layout-editable so the top-bar "Edit layout" button appears.
    useEffect(() => registerBoard(pageId), [pageId, registerBoard]);

    const savedLayout = effective.pageLayouts[pageId];
    const hasCustomLayout = Array.isArray(savedLayout) && savedLayout.length > 0;

    const panelDefs = useMemo(
        () => panels.map(({ id, defaultW, defaultX, defaultY, defaultH, minW }) => ({
            id, defaultW, defaultX, defaultY, defaultH, minW,
        })),
        [panels],
    );

    const panelById = useMemo(
        () => new Map(panels.map((p) => [p.id, p])),
        [panels],
    );

    const [draft, setDraft] = useState<PanelLayoutItem[]>(() =>
        mergeLayoutWithDefaults(panelDefs, savedLayout),
    );
    const [savingTarget, setSavingTarget] = useState<CustomizationSource | 'reset' | null>(null);
    const [activeDragId, setActiveDragId] = useState<string | null>(null);
    const [isDirty, setIsDirty] = useState(false);

    // Local runtime peek state so users can temporarily expand/collapse a panel
    // outside Edit Mode without altering the saved layout.
    const [localExpandedIds, setLocalExpandedIds] = useState<Set<string>>(() => new Set());

    const boardRef = useRef<HTMLDivElement>(null);
    const dragRef = useRef<DragState | null>(null);

    // Sync draft from saved layout whenever we're not actively editing unsaved changes.
    useEffect(() => {
        if (!editMode || !isDirty) {
            setDraft(mergeLayoutWithDefaults(panelDefs, savedLayout));
        }
    }, [panelDefs, savedLayout, editMode, isDirty]);

    useEffect(() => {
        if (!editMode) {
            setIsDirty(false);
            setActiveDragId(null);
            dragRef.current = null;
        }
    }, [editMode]);

    // Global pointer move / up listeners during drag or resize.
    useEffect(() => {
        if (!activeDragId) return;

        const handlePointerMove = (e: PointerEvent) => {
            const drag = dragRef.current;
            if (!drag) return;
            e.preventDefault();
            const dx = e.clientX - drag.startX;
            const dy = e.clientY - drag.startY;
            const dCols = Math.round(dx / Math.max(24, drag.colWidth));
            const dRows = Math.round(dy / GRID_ROW_HEIGHT);

            if (drag.kind === 'move') {
                setDraft((prev) => movePanel(prev, drag.id, drag.origX + dCols, drag.origY + dRows));
                setIsDirty(true);
            } else {
                const nextW = drag.origW + dCols;
                const heightTouched = drag.heightChanged || Math.abs(dy) >= 24;
                if (heightTouched) drag.heightChanged = true;
                const nextH = heightTouched ? Math.max(2, drag.origH + dRows) : null;
                setDraft((prev) => resizePanel(prev, drag.id, nextW, nextH, drag.minW));
                setIsDirty(true);
            }
        };

        const handlePointerUp = () => {
            dragRef.current = null;
            setActiveDragId(null);
        };

        window.addEventListener('pointermove', handlePointerMove, { passive: false });
        window.addEventListener('pointerup', handlePointerUp);
        window.addEventListener('pointercancel', handlePointerUp);
        return () => {
            window.removeEventListener('pointermove', handlePointerMove);
            window.removeEventListener('pointerup', handlePointerUp);
            window.removeEventListener('pointercancel', handlePointerUp);
        };
    }, [activeDragId]);

    const startMove = (e: React.PointerEvent, item: PanelLayoutItem) => {
        if (e.button !== 0) return;
        const boardWidth = boardRef.current?.getBoundingClientRect().width ?? 960;
        dragRef.current = {
            kind: 'move',
            id: item.id,
            startX: e.clientX,
            startY: e.clientY,
            origX: item.x,
            origY: item.y,
            colWidth: boardWidth / GRID_COLS,
        };
        setActiveDragId(item.id);
    };

    const startResize = (e: React.PointerEvent, item: PanelLayoutItem, panelEl: HTMLElement | null) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        const boardWidth = boardRef.current?.getBoundingClientRect().width ?? 960;
        const measuredRows = panelEl ? Math.max(2, Math.round(panelEl.getBoundingClientRect().height / GRID_ROW_HEIGHT)) : 4;
        dragRef.current = {
            kind: 'resize',
            id: item.id,
            startX: e.clientX,
            startY: e.clientY,
            origW: item.w,
            origH: item.h ?? measuredRows,
            minW: panelById.get(item.id)?.minW ?? 3,
            colWidth: boardWidth / GRID_COLS,
            heightChanged: item.h !== null,
        };
        setActiveDragId(item.id);
    };

    const toggleCollapse = (id: string) => {
        setDraft((prev) => compactLayout(
            prev.map((item) => (item.id === id ? { ...item, collapsed: !item.collapsed } : item)),
        ));
        setIsDirty(true);
    };

    const toggleHide = (id: string) => {
        setDraft((prev) => compactLayout(
            prev.map((item) => (item.id === id ? { ...item, hidden: !item.hidden } : item)),
        ));
        setIsDirty(true);
    };

    const stepWidth = (id: string, delta: number) => {
        const minW = panelById.get(id)?.minW ?? 3;
        setDraft((prev) => {
            const current = prev.find((i) => i.id === id);
            if (!current) return prev;
            return resizePanel(prev, id, current.w + delta, current.h, minW);
        });
        setIsDirty(true);
    };

    const resetHeightAuto = (id: string) => {
        const minW = panelById.get(id)?.minW ?? 3;
        setDraft((prev) => {
            const current = prev.find((i) => i.id === id);
            if (!current) return prev;
            return resizePanel(prev, id, current.w, null, minW);
        });
        setIsDirty(true);
    };

    const handleSave = async (target: CustomizationSource) => {
        setSavingTarget(target);
        try {
            await savePageLayout(pageId, draft, target);
            setIsDirty(false);
            setEditMode(false);
        } finally {
            setSavingTarget(null);
        }
    };

    const handleReset = async () => {
        const target: CustomizationSource = source === 'server' && canSaveServer ? 'server' : 'device';
        setSavingTarget('reset');
        try {
            await savePageLayout(pageId, null, target);
            setDraft(buildDefaultLayout(panelDefs));
            setIsDirty(false);
            setEditMode(false);
        } finally {
            setSavingTarget(null);
        }
    };

    const handleDone = async () => {
        if (isDirty) {
            const target: CustomizationSource = source === 'server' && canSaveServer ? 'server' : 'device';
            await handleSave(target);
            return;
        }
        setEditMode(false);
    };

    // Standard untouched look: render the page's exact original markup.
    if (!editMode && !hasCustomLayout) {
        if (renderStandard) {
            return <>{renderStandard()}</>;
        }
        return (
            <div className={cn('space-y-6', className)}>
                {panels.map((panel) => (
                    <div key={panel.id} data-panel-id={panel.id}>
                        {panel.content}
                    </div>
                ))}
            </div>
        );
    }

    const activeItems = editMode ? draft : mergeLayoutWithDefaults(panelDefs, savedLayout);
    const visibleItems = activeItems
        .filter((i) => !i.hidden && panelById.has(i.id))
        .sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));
    const hiddenItems = activeItems.filter((i) => i.hidden && panelById.has(i.id));

    return (
        <div className={cn('space-y-4', className)}>
            {editMode && (
                <div
                    data-workspace-surface=""
                    className="sticky top-[4.25rem] z-20 rounded-card border-2 border-primary/40 bg-card/95 p-3 shadow-surface backdrop-blur-md"
                >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                            <p className="text-caption font-semibold text-foreground">
                                {t('settings:workspace.board.editingTitle')}
                            </p>
                            <p className="text-micro text-muted-foreground">
                                {t('settings:workspace.board.editingHint')}
                            </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={savingTarget !== null}
                                onClick={() => void handleReset()}
                            >
                                <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                                {t('settings:workspace.board.reset')}
                            </Button>
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={savingTarget !== null}
                                onClick={() => void handleSave('device')}
                            >
                                {savingTarget === 'device' ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Laptop className="mr-1.5 h-3.5 w-3.5" />}
                                {t('settings:workspace.saveDevice')}
                            </Button>
                            {canSaveServer && (
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    disabled={savingTarget !== null}
                                    onClick={() => void handleSave('server')}
                                >
                                    {savingTarget === 'server' ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Globe className="mr-1.5 h-3.5 w-3.5" />}
                                    {t('settings:workspace.saveServer')}
                                </Button>
                            )}
                            <Button
                                type="button"
                                size="sm"
                                disabled={savingTarget !== null}
                                onClick={() => void handleDone()}
                            >
                                <Check className="mr-1.5 h-3.5 w-3.5" />
                                {t('settings:workspace.board.done')}
                            </Button>
                        </div>
                    </div>

                    {hiddenItems.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-border pt-2.5">
                            <span className="text-micro font-medium text-muted-foreground">
                                {t('settings:workspace.board.hiddenLabel')}
                            </span>
                            {hiddenItems.map((item) => {
                                const def = panelById.get(item.id);
                                if (!def) return null;
                                return (
                                    <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => toggleHide(item.id)}
                                        className="inline-flex items-center gap-1 rounded-pill border border-border bg-surface-2 px-2.5 py-1 text-micro font-medium text-foreground hover:border-primary hover:text-primary"
                                    >
                                        <Eye className="h-3 w-3" />
                                        {def.title}
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* 12-column Homarr-style responsive grid on md+; stacked single column on phones */}
            <div
                ref={boardRef}
                data-workspace-board={pageId}
                className={cn(
                    'grid grid-cols-1 gap-5 md:grid-cols-12 md:items-start',
                    activeDragId && 'select-none',
                )}
            >
                {visibleItems.map((item) => {
                    const def = panelById.get(item.id);
                    if (!def) return null;
                    const isDragging = activeDragId === item.id;
                    const isCollapsed = editMode
                        ? Boolean(item.collapsed)
                        : Boolean(item.collapsed) && !localExpandedIds.has(item.id);

                    return (
                        <BoardPanelCell
                            key={item.id}
                            item={item}
                            def={def}
                            editMode={editMode}
                            isDragging={isDragging}
                            isCollapsed={isCollapsed}
                            onStartMove={startMove}
                            onStartResize={startResize}
                            onToggleCollapse={toggleCollapse}
                            onToggleHide={toggleHide}
                            onStepWidth={stepWidth}
                            onResetHeight={resetHeightAuto}
                            onPeekExpand={() => {
                                setLocalExpandedIds((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(item.id)) next.delete(item.id);
                                    else next.add(item.id);
                                    return next;
                                });
                            }}
                        />
                    );
                })}
            </div>
        </div>
    );
};

interface BoardPanelCellProps {
    item: PanelLayoutItem;
    def: WorkspacePanelDef;
    editMode: boolean;
    isDragging: boolean;
    isCollapsed: boolean;
    onStartMove: (e: React.PointerEvent, item: PanelLayoutItem) => void;
    onStartResize: (e: React.PointerEvent, item: PanelLayoutItem, el: HTMLElement | null) => void;
    onToggleCollapse: (id: string) => void;
    onToggleHide: (id: string) => void;
    onStepWidth: (id: string, delta: number) => void;
    onResetHeight: (id: string) => void;
    onPeekExpand: () => void;
}

const BoardPanelCell: React.FC<BoardPanelCellProps> = ({
    item,
    def,
    editMode,
    isDragging,
    isCollapsed,
    onStartMove,
    onStartResize,
    onToggleCollapse,
    onToggleHide,
    onStepWidth,
    onResetHeight,
    onPeekExpand,
}) => {
    const { t } = useTranslation('settings');
    const cellRef = useRef<HTMLDivElement>(null);
    const minW = def.minW ?? 3;

    // On md+ screens we honour exact 12-col placement (x + 1 / span w).
    // CSS custom properties keep the mobile single-column stack untouched.
    const gridStyle: React.CSSProperties = {
        ['--panel-col-start' as string]: item.x + 1,
        ['--panel-col-span' as string]: item.w,
        ...(item.h && !isCollapsed ? { height: `${item.h * GRID_ROW_HEIGHT}px` } : {}),
    };

    return (
        <div
            ref={cellRef}
            data-panel-id={item.id}
            style={gridStyle}
            className={cn(
                'relative min-w-0 transition-[box-shadow,transform] duration-fast',
                'md:[grid-column:var(--panel-col-start)_/_span_var(--panel-col-span)]',
                editMode && 'rounded-card border-2 border-dashed border-primary/45 bg-card/40 p-1.5',
                isDragging && 'z-20 scale-[1.01] border-primary shadow-lg ring-2 ring-primary/30',
                item.h && !isCollapsed && 'flex flex-col',
            )}
        >
            {/* Edit-mode top drag & control bar */}
            {editMode && (
                <div className="mb-1.5 flex items-center justify-between gap-1.5 rounded-input bg-surface-2/90 px-2 py-1.5">
                    <button
                        type="button"
                        onPointerDown={(e) => onStartMove(e, item)}
                        className="flex min-w-0 flex-1 cursor-grab items-center gap-1.5 text-left active:cursor-grabbing"
                        title={t('workspace.board.dragToMove')}
                    >
                        <GripVertical className="h-4 w-4 shrink-0 text-primary" />
                        <span className="truncate text-micro font-semibold text-foreground">{def.title}</span>
                        <span className="shrink-0 rounded bg-card px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-muted-foreground">
                            {item.w}/{GRID_COLS}
                            {item.h ? ` · ${item.h * GRID_ROW_HEIGHT}px` : ''}
                        </span>
                    </button>

                    <div className="flex shrink-0 items-center gap-0.5">
                        <button
                            type="button"
                            onClick={() => onStepWidth(item.id, -1)}
                            disabled={item.w <= minW}
                            title={t('workspace.board.narrower')}
                            aria-label={t('workspace.board.narrower')}
                            className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-card hover:text-foreground disabled:opacity-30"
                        >
                            <Minus className="h-3 w-3" />
                        </button>
                        <button
                            type="button"
                            onClick={() => onStepWidth(item.id, 1)}
                            disabled={item.w >= GRID_COLS}
                            title={t('workspace.board.wider')}
                            aria-label={t('workspace.board.wider')}
                            className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-card hover:text-foreground disabled:opacity-30"
                        >
                            <Plus className="h-3 w-3" />
                        </button>
                        <button
                            type="button"
                            onClick={() => onToggleCollapse(item.id)}
                            title={item.collapsed ? t('workspace.board.expand') : t('workspace.board.collapse')}
                            aria-label={item.collapsed ? t('workspace.board.expand') : t('workspace.board.collapse')}
                            className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-card hover:text-foreground"
                        >
                            {item.collapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
                        </button>
                        <button
                            type="button"
                            onClick={() => onToggleHide(item.id)}
                            title={t('workspace.board.hide')}
                            aria-label={t('workspace.board.hide')}
                            className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        >
                            <EyeOff className="h-3.5 w-3.5" />
                        </button>
                    </div>
                </div>
            )}

            {/* Panel body (or compact collapsed bar) */}
            {isCollapsed ? (
                !editMode && (
                    <button
                        type="button"
                        onClick={onPeekExpand}
                        data-workspace-surface=""
                        className="flex w-full items-center justify-between gap-2 rounded-card border border-border bg-card px-4 py-3 text-left shadow-surface transition-colors hover:border-border-strong"
                    >
                        <span className="truncate text-body-sm font-semibold text-foreground">{def.title}</span>
                        <span className="inline-flex items-center gap-1 text-micro text-muted-foreground">
                            {t('workspace.board.expand')}
                            <ChevronDown className="h-4 w-4" />
                        </span>
                    </button>
                )
            ) : (
                <div className={cn(item.h && 'min-h-0 flex-1 overflow-y-auto pr-0.5')}>
                    {!editMode && item.collapsed && (
                        <div className="mb-1.5 flex justify-end">
                            <button
                                type="button"
                                onClick={onPeekExpand}
                                className="inline-flex items-center gap-1 rounded-pill border border-border bg-card/80 px-2.5 py-0.5 text-micro text-muted-foreground hover:text-foreground"
                            >
                                <ChevronUp className="h-3.5 w-3.5" />
                                {t('workspace.board.collapse')}
                            </button>
                        </div>
                    )}
                    {def.content}
                </div>
            )}

            {/* Bottom-right corner resize handle (drag to resize W & H; double-click to reset H to auto) */}
            {editMode && !isCollapsed && (
                <button
                    type="button"
                    onPointerDown={(e) => onStartResize(e, item, cellRef.current)}
                    onDoubleClick={() => onResetHeight(item.id)}
                    title={t('workspace.board.dragToResize')}
                    aria-label={t('workspace.board.dragToResize')}
                    className="absolute bottom-1 right-1 z-10 flex h-5 w-5 cursor-nwse-resize items-end justify-end rounded-br text-primary/70 hover:text-primary"
                >
                    <svg viewBox="0 0 12 12" className="h-3.5 w-3.5" aria-hidden="true">
                        <path d="M11 1L1 11M11 5L5 11M11 9L9 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    </svg>
                </button>
            )}
        </div>
    );
};

export default WorkspaceBoard;
