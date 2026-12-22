import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Check, Hand, Link2, Loader2, Sparkles } from 'lucide-react';
import { Button, Dialog } from '../ui';
import { api } from '../../lib/api';
import { splitBarBackground, splitTintBackground } from '../../lib/eventColors';

// Smart parse: reads the events already on the calendar and gives each one to
// the people its title names (names, first names and the nicknames set on the
// Family page), in their colour. Everything is shown before it is applied,
// any event can be left out, and nothing is ever deleted.

interface Member {
    id: string;
    name: string;
    color: string;
}

interface SmartParseChange {
    id: string;
    title: string;
    start: string;
    previousColor: string;
    nextColor: string;
    previousMemberIds: string[];
    memberIds: string[];
    fromFollowedCalendar: boolean;
    setByHand: boolean;
}

interface SmartParsePreview {
    scanned: number;
    matched: number;
    shared: number;
    unmatched: number;
    skippedByHand: number;
    toUpdate: number;
    subscriptionsOff: number;
    byMember: Array<{ memberId: string; name: string; color: string; count: number }>;
    changes: SmartParseChange[];
    truncated: boolean;
}

interface SmartParseResult {
    scanned: number;
    updated: number;
    skippedByHand: number;
    subscriptionsEnabled: number;
}

interface SmartParseDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    members: Member[];
    onEventsChanged: () => void;
}

const checkboxClass = 'mt-0.5 h-4 w-4 rounded border-border text-primary focus:ring-primary';

export const SmartParseDialog: React.FC<SmartParseDialogProps> = ({ open, onOpenChange, members, onEventsChanged }) => {
    const { t } = useTranslation(['calendar', 'common']);
    const [includedIds, setIncludedIds] = useState<string[]>([]);
    const [includeHandSet, setIncludeHandSet] = useState(false);
    const [enableSubscriptions, setEnableSubscriptions] = useState(true);
    const [excluded, setExcluded] = useState<Set<string>>(new Set());
    const [preview, setPreview] = useState<SmartParsePreview | null>(null);
    const [loading, setLoading] = useState(false);
    const [applying, setApplying] = useState(false);
    const [error, setError] = useState('');
    const [done, setDone] = useState('');
    const [revision, setRevision] = useState(0);

    useEffect(() => {
        if (!open) return;
        setIncludedIds(members.map((m) => m.id));
        setIncludeHandSet(false);
        setExcluded(new Set());
        setError('');
        setDone('');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    useEffect(() => {
        if (!open) return;
        let cancelled = false;
        setLoading(true);
        setError('');
        api.post<{ success: boolean; data: SmartParsePreview }>('/api/calendar/smart-parse/preview', {
            include_member_ids: includedIds,
            include_hand_set: includeHandSet,
        })
            .then((res) => { if (!cancelled) setPreview(res.data); })
            .catch((err) => {
                if (!cancelled) {
                    setPreview(null);
                    setError(err instanceof Error ? err.message : t('calendar:external.errors.generic'));
                }
            })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [open, includedIds, includeHandSet, revision, t]);

    const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
    const countOf = useMemo(() => new Map((preview?.byMember ?? []).map((m) => [m.memberId, m.count])), [preview]);
    const selectedCount = Math.max(0, (preview?.toUpdate ?? 0) - [...excluded].filter((id) => preview?.changes.some((c) => c.id === id)).length);
    const willEnable = enableSubscriptions && (preview?.subscriptionsOff ?? 0) > 0;

    const togglePerson = (id: string) => {
        setIncludedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    };
    const toggleChange = (id: string) => {
        setExcluded((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
        });
    };

    const apply = async () => {
        setApplying(true);
        setError('');
        setDone('');
        try {
            const res = await api.post<{ success: boolean; data: SmartParseResult }>('/api/calendar/smart-parse', {
                include_member_ids: includedIds,
                include_hand_set: includeHandSet,
                exclude_ids: [...excluded],
                enable_subscriptions: willEnable,
            });
            setDone(t('calendar:smartParse.done', { updated: res.data.updated, scanned: res.data.scanned }));
            setExcluded(new Set());
            onEventsChanged();
            setRevision((n) => n + 1);
        } catch (err) {
            setError(err instanceof Error ? err.message : t('calendar:external.errors.generic'));
        } finally {
            setApplying(false);
        }
    };

    const chips = (ids: string[]) => ids
        .map((id) => memberById.get(id))
        .filter((m): m is Member => Boolean(m));

    return (
        <Dialog open={open} onOpenChange={onOpenChange} title={t('calendar:smartParse.title')} description={t('calendar:smartParse.description')}>
            <div className="space-y-4">
                {members.length === 0 ? (
                    <p className="text-caption text-muted-foreground">{t('calendar:smartParse.noMembers')}</p>
                ) : (
                    <div>
                        <p className="mb-1.5 text-caption font-medium text-foreground">{t('calendar:smartParse.peopleLabel')}</p>
                        <div className="flex flex-wrap gap-1.5">
                            {members.map((m) => {
                                const on = includedIds.includes(m.id);
                                return (
                                    <button
                                        key={m.id}
                                        type="button"
                                        aria-pressed={on}
                                        onClick={() => togglePerson(m.id)}
                                        className={`inline-flex items-center gap-1.5 rounded-pill border px-2.5 py-1 text-caption transition-colors ${
                                            on ? 'border-transparent bg-surface-2 text-foreground' : 'border-border text-muted-foreground opacity-60'
                                        }`}
                                    >
                                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: m.color }} />
                                        {m.name}
                                        {preview && on && <span className="text-[10px] text-muted-foreground">{countOf.get(m.id) ?? 0}</span>}
                                    </button>
                                );
                            })}
                        </div>
                        <p className="mt-1 text-micro text-muted-foreground">{t('calendar:smartParse.peopleHint')}</p>
                    </div>
                )}

                <label className="flex cursor-pointer items-start gap-2.5 rounded-input border border-border bg-surface-1 px-3 py-2.5">
                    <input type="checkbox" checked={includeHandSet} onChange={(e) => setIncludeHandSet(e.target.checked)} className={checkboxClass} />
                    <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 text-caption font-medium text-foreground">
                            <Hand className="h-3.5 w-3.5 text-muted-foreground" />
                            {t('calendar:smartParse.includeHandSetLabel')}
                            {!includeHandSet && (preview?.skippedByHand ?? 0) > 0 && (
                                <span className="rounded-pill bg-primary-soft px-2 py-0.5 text-[10px] font-medium text-primary">
                                    {t('calendar:smartParse.handSetCount', { count: preview?.skippedByHand ?? 0 })}
                                </span>
                            )}
                        </span>
                        <span className="mt-0.5 block text-micro text-muted-foreground">{t('calendar:smartParse.includeHandSetHint')}</span>
                    </span>
                </label>

                {(preview?.subscriptionsOff ?? 0) > 0 && (
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-input border border-border bg-surface-1 px-3 py-2.5">
                        <input type="checkbox" checked={enableSubscriptions} onChange={(e) => setEnableSubscriptions(e.target.checked)} className={checkboxClass} />
                        <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5 text-caption font-medium text-foreground">
                                <Link2 className="h-3.5 w-3.5 text-primary" />
                                {t('calendar:smartParse.enableSubscriptionsLabel')}
                            </span>
                            <span className="mt-0.5 block text-micro text-muted-foreground">{t('calendar:smartParse.enableSubscriptionsHint')}</span>
                        </span>
                    </label>
                )}

                <div className="space-y-2 rounded-input border border-border bg-surface-1/60 p-3">
                    {loading ? (
                        <p className="flex items-center gap-2 text-caption text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            {t('calendar:smartParse.scanning')}
                        </p>
                    ) : preview ? (
                        <>
                            <p className="text-caption font-medium text-foreground">
                                {t('calendar:smartParse.summary', { scanned: preview.scanned, updated: preview.toUpdate, shared: preview.shared })}
                            </p>
                            {preview.changes.length > 0 ? (
                                <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
                                    {preview.changes.map((change) => {
                                        const people = chips(change.memberIds);
                                        const before = chips(change.previousMemberIds);
                                        const colors = people.length >= 2 ? people.map((m) => m.color) : [people[0]?.color ?? change.nextColor];
                                        const on = !excluded.has(change.id);
                                        return (
                                            <label
                                                key={change.id}
                                                className={`relative flex cursor-pointer items-start gap-2 overflow-hidden rounded-input py-1.5 pl-3 pr-2.5 ${on ? '' : 'opacity-50'}`}
                                                style={{ background: splitTintBackground(colors, '1F') }}
                                            >
                                                <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1" style={{ background: splitBarBackground(colors, 'to bottom') }} />
                                                <input type="checkbox" checked={on} onChange={() => toggleChange(change.id)} className={checkboxClass} />
                                                <span className="min-w-0 flex-1">
                                                    <span className="flex items-start justify-between gap-2">
                                                        <span className="truncate text-caption font-medium text-foreground">{change.title}</span>
                                                        <span className="flex-shrink-0 text-[10px] text-muted-foreground">{change.start.slice(0, 10)}</span>
                                                    </span>
                                                    <span className="mt-1 flex flex-wrap items-center gap-1">
                                                        {before.length > 0 && (
                                                            <span className="text-[10px] text-muted-foreground line-through">{before.map((m) => m.name).join(', ')}</span>
                                                        )}
                                                        {people.map((m) => (
                                                            <span key={m.id} className="inline-flex items-center gap-1 rounded-pill bg-card/80 px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                                                                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: m.color }} />
                                                                {m.name}
                                                            </span>
                                                        ))}
                                                        {change.setByHand && change.fromFollowedCalendar && <Hand className="h-3 w-3 text-muted-foreground" aria-label={t('calendar:smartParse.handSetMark')} />}
                                                    </span>
                                                </span>
                                            </label>
                                        );
                                    })}
                                    {preview.truncated && <p className="text-micro text-muted-foreground">{t('calendar:smartParse.truncated', { count: preview.changes.length })}</p>}
                                </div>
                            ) : (
                                <p className="text-micro text-muted-foreground">
                                    {preview.scanned === 0 ? t('calendar:smartParse.noEvents') : t('calendar:smartParse.alreadyUpToDate')}
                                </p>
                            )}
                        </>
                    ) : null}
                </div>

                {error && (
                    <p className="flex items-center gap-1.5 text-caption text-danger">
                        <AlertCircle className="h-4 w-4 flex-shrink-0" />
                        {error}
                    </p>
                )}
                {done && (
                    <p className="flex items-center gap-1.5 text-caption text-success">
                        <Check className="h-4 w-4 flex-shrink-0" />
                        {done}
                    </p>
                )}

                <div className="flex justify-end gap-2 pt-1">
                    <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
                        {t('common:actions.close')}
                    </Button>
                    <Button type="button" disabled={applying || loading || (selectedCount === 0 && !willEnable)} onClick={() => void apply()}>
                        {applying ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
                        {t('calendar:smartParse.applyButton', { count: selectedCount })}
                    </Button>
                </div>
            </div>
        </Dialog>
    );
};

export default SmartParseDialog;
