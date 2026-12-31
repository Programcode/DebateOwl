import { useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, KeyRound, RotateCcw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LoadingSpinner } from '@/components/ui/loading-spinner';
import { formatEuropeanDateTime } from '@/lib/date-format';
import { normalizeDemoCode, requestAdmin, type DemoAccessCode } from '@/components/admin/admin-api';

interface DemoAccessForm {
    label: string;
    email: string;
    expiresAt: string;
    maxUses: string;
}

type DemoAction = 'disable' | 'reset';

const EMPTY_DEMO_FORM: DemoAccessForm = { label: '', email: '', expiresAt: '', maxUses: '' };

function getRawDemoCode(data: unknown): string | null {
    if (!data || typeof data !== 'object') return null;
    const payload = data as Record<string, unknown>;
    return typeof payload.code === 'string' && payload.code.trim() ? payload.code.trim() : null;
}

function getDemoCodeStatus(code: DemoAccessCode) {
    if (code.disabledAt) return 'disabled';
    if (code.expiresAt && new Date(code.expiresAt).getTime() <= Date.now()) return 'expired';
    if (code.maxUses !== null && code.useCount >= code.maxUses) return 'exhausted';
    return 'active';
}

export function DemoAccessPanel({
    codes,
    loading,
    error,
    onCodesChange,
    onClearError,
}: {
    codes: DemoAccessCode[];
    loading: boolean;
    error: string | null;
    onCodesChange: Dispatch<SetStateAction<DemoAccessCode[]>>;
    onClearError: () => void;
}) {
    const { t } = useTranslation();
    const [form, setForm] = useState<DemoAccessForm>(EMPTY_DEMO_FORM);
    const [formError, setFormError] = useState<string | null>(null);
    const [createdCode, setCreatedCode] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [pendingAction, setPendingAction] = useState<{ type: DemoAction; code: DemoAccessCode } | null>(null);
    const [actionLoading, setActionLoading] = useState(false);
    const [actionError, setActionError] = useState<string | null>(null);
    const formatDemoDate = (value: string | null) => value ? formatEuropeanDateTime(value, t('admin.invalidDate')) : t('admin.never');

    const updateForm = (updates: Partial<DemoAccessForm>) => {
        setForm((current) => ({ ...current, ...updates }));
        setFormError(null);
    };

    const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const label = form.label.trim();
        if (!label) return setFormError(t('admin.labelRequired'));
        const maxUses = form.maxUses.trim() ? Number(form.maxUses) : null;
        if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1)) return setFormError(t('admin.maxUsesInvalid'));
        let expiresAt: string | null = null;
        if (form.expiresAt) {
            const expiry = new Date(form.expiresAt);
            if (Number.isNaN(expiry.getTime())) return setFormError(t('admin.expiryInvalid'));
            expiresAt = expiry.toISOString();
        }

        setSubmitting(true);
        setFormError(null);
        setCreatedCode(null);
        setCopied(false);
        try {
            const result = await requestAdmin('create-demo-code', t, {
                body: { label, email: form.email.trim() || null, expiresAt, maxUses },
            });
            const rawCode = getRawDemoCode(result);
            const createdRow = normalizeDemoCode(result && typeof result === 'object' ? (result as Record<string, unknown>).demoCode : null);
            if (createdRow) onCodesChange((current) => [createdRow, ...current.filter((code) => code.id !== createdRow.id)]);
            onClearError();
            if (!rawCode) throw new Error(t('admin.serverCodeMissing'));
            setCreatedCode(rawCode);
            setForm(EMPTY_DEMO_FORM);
        } catch (createError) {
            setFormError(createError instanceof Error ? createError.message : t('admin.createFailed'));
        } finally {
            setSubmitting(false);
        }
    };

    const copyCreatedCode = async () => {
        if (!createdCode) return;
        try {
            await navigator.clipboard.writeText(createdCode);
            setCopied(true);
        } catch {
            setFormError(t('admin.copyFailed'));
        }
    };

    const confirmAction = async () => {
        if (!pendingAction) return;
        setActionLoading(true);
        setActionError(null);
        try {
            const { id } = pendingAction.code;
            if (pendingAction.type === 'disable') {
                await requestAdmin('disable-demo-code', t, { body: { id } });
                onCodesChange((current) => current.map((code) => (code.id === id ? { ...code, disabledAt: new Date().toISOString() } : code)));
            } else {
                await requestAdmin('reset-demo-code', t, { body: { id } });
                onCodesChange((current) => current.map((code) => (code.id === id ? { ...code, useCount: 0, lastUsedAt: null } : code)));
            }
            setPendingAction(null);
        } catch (err) {
            setActionError(err instanceof Error ? err.message : t('admin.actionFailed'));
        } finally {
            setActionLoading(false);
        }
    };

    return (
        <div className="grid gap-6 xl:grid-cols-[minmax(18rem,24rem)_minmax(0,1fr)]">
            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                        <KeyRound className="h-5 w-5" />
                        {t('admin.createDemoCode')}
                    </CardTitle>
                    <CardDescription>{t('admin.createDemoCodeDescription')}</CardDescription>
                </CardHeader>
                <CardContent>
                    <form className="space-y-4" onSubmit={handleCreate} noValidate>
                        <div className="space-y-2">
                            <Label htmlFor="demo-label">{t('admin.label')}</Label>
                            <Input id="demo-label" value={form.label} onChange={(event) => updateForm({ label: event.target.value })} placeholder={t('admin.labelPlaceholder')} autoComplete="off" required />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="demo-email">{t('admin.emailOptional')}</Label>
                            <Input id="demo-email" type="email" maxLength={254} value={form.email} onChange={(event) => updateForm({ email: event.target.value })} autoComplete="off" />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="demo-expires-at">{t('admin.expiryOptional')}</Label>
                            <Input id="demo-expires-at" type="datetime-local" value={form.expiresAt} onChange={(event) => updateForm({ expiresAt: event.target.value })} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="demo-max-uses">{t('admin.maxUsesOptional')}</Label>
                            <Input id="demo-max-uses" type="number" min={1} step={1} value={form.maxUses} onChange={(event) => updateForm({ maxUses: event.target.value })} placeholder={t('admin.unlimited')} />
                        </div>
                        {formError && <p className="text-sm text-destructive" role="alert">{formError}</p>}
                        <Button type="submit" className="w-full" disabled={submitting}>
                            {submitting ? <LoadingSpinner size="sm" className="mr-1" /> : <KeyRound className="mr-1 h-4 w-4" />}
                            {submitting ? t('admin.creating') : t('admin.createDemoCode')}
                        </Button>
                    </form>
                    {createdCode && (
                        <div className="mt-5 space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-4" role="status" aria-live="polite">
                            <div>
                                <p className="font-medium">{t('admin.created')}</p>
                                <p className="text-sm text-muted-foreground">{t('admin.copyNow')}</p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <code className="rounded bg-background px-2 py-1 font-mono text-sm font-bold tracking-wide">{createdCode}</code>
                                <Button type="button" size="sm" variant="outline" onClick={copyCreatedCode}>
                                    <Copy className="mr-1 h-4 w-4" />
                                    {copied ? t('admin.copied') : t('admin.copyCode')}
                                </Button>
                            </div>
                        </div>
                    )}
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle>{t('admin.demoAccess')}</CardTitle>
                    <CardDescription>{t('admin.codesIssued', { count: codes.length })}</CardDescription>
                </CardHeader>
                <CardContent>
                    {loading && <p className="py-8 text-center text-sm text-muted-foreground" role="status">{t('admin.loading')}</p>}
                    {error && <p className="mb-4 text-sm text-destructive" role="alert">{t('admin.loadFailed', { error })}</p>}
                    {!loading && codes.length === 0 && !error && (
                        <div className="rounded-lg border border-dashed p-8 text-center">
                            <KeyRound className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
                            <p className="font-medium">{t('admin.noneTitle')}</p>
                            <p className="mt-1 text-sm text-muted-foreground">{t('admin.noneDescription')}</p>
                        </div>
                    )}
                    {codes.length > 0 && (
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[860px] text-left text-sm">
                                <caption className="sr-only">{t('admin.tableCaption')}</caption>
                                <thead className="border-b text-xs text-muted-foreground">
                                    <tr>
                                        <th className="px-3 py-3 font-medium">{t('admin.assignedEmail')}</th>
                                        <th className="px-3 py-3 font-medium">{t('admin.label')}</th>
                                        <th className="px-3 py-3 font-medium">{t('admin.role')}</th>
                                        <th className="px-3 py-3 font-medium">{t('admin.expiry')}</th>
                                        <th className="px-3 py-3 font-medium">{t('admin.uses')}</th>
                                        <th className="px-3 py-3 font-medium">{t('admin.lastUsed')}</th>
                                        <th className="px-3 py-3 font-medium">{t('admin.status')}</th>
                                        <th className="px-3 py-3 font-medium"><span className="sr-only">{t('admin.actions')}</span></th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {codes.map((code) => {
                                        const status = getDemoCodeStatus(code);
                                        const statusVariant = status === 'active' ? 'default' : status === 'disabled' || status === 'expired' ? 'destructive' : 'secondary';
                                        const displayLabel = code.label || t('admin.unlabelledDemo');
                                        return (
                                            <tr key={code.id}>
                                                <td className="whitespace-nowrap px-3 py-4 font-medium">{code.email || t('admin.unknownEmail')}</td>
                                                <td className="max-w-56 px-3 py-4"><span className="block truncate" title={displayLabel}>{displayLabel}</span></td>
                                                <td className="px-3 py-4 capitalize">{t(`admin.users.roles.${code.role}`, code.role)}</td>
                                                <td className="whitespace-nowrap px-3 py-4 text-muted-foreground">{formatDemoDate(code.expiresAt)}</td>
                                                <td className="whitespace-nowrap px-3 py-4">{code.useCount} / {code.maxUses === null ? t('admin.unlimited') : code.maxUses}</td>
                                                <td className="whitespace-nowrap px-3 py-4 text-muted-foreground">{formatDemoDate(code.lastUsedAt)}</td>
                                                <td className="px-3 py-4"><Badge variant={statusVariant}>{t(`admin.${status}`)}</Badge></td>
                                                <td className="px-3 py-4">
                                                    <div className="flex justify-end gap-2">
                                                        <Button type="button" size="sm" variant="outline" disabled={status === 'disabled'} aria-label={t('admin.disableAriaLabel', { label: displayLabel })} onClick={() => { setActionError(null); setPendingAction({ type: 'disable', code }); }}>
                                                            {t('admin.disable')}
                                                        </Button>
                                                        <Button type="button" size="sm" variant="ghost" aria-label={t('admin.resetAriaLabel', { label: displayLabel })} onClick={() => { setActionError(null); setPendingAction({ type: 'reset', code }); }}>
                                                            <RotateCcw className="mr-1 h-4 w-4" />
                                                            {t('admin.resetUses')}
                                                        </Button>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </CardContent>
            </Card>

            <Dialog open={pendingAction !== null} onOpenChange={(open) => { if (!open && !actionLoading) setPendingAction(null); }}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{pendingAction?.type === 'disable' ? t('admin.disableTitle') : t('admin.resetTitle')}</DialogTitle>
                        <DialogDescription>
                            {pendingAction?.type === 'disable'
                                ? t('admin.disableDescription', { label: pendingAction.code.label || t('admin.thisCode') })
                                : t('admin.resetDescription', { label: pendingAction?.code.label || t('admin.thisCode') })}
                        </DialogDescription>
                    </DialogHeader>
                    {actionError && <p className="text-sm text-destructive" role="alert">{actionError}</p>}
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setPendingAction(null)} disabled={actionLoading}>{t('admin.cancel')}</Button>
                        <Button type="button" variant={pendingAction?.type === 'disable' ? 'destructive' : 'default'} onClick={confirmAction} disabled={actionLoading}>
                            {actionLoading && <LoadingSpinner size="sm" className="mr-1" />}
                            {pendingAction?.type === 'disable' ? t('admin.disableCode') : t('admin.resetUseCount')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
