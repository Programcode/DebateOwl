import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import { Ban, Gift, UserCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LoadingSpinner } from '@/components/ui/loading-spinner';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useToast } from '@/hooks/use-toast';
import { formatEuropeanDate } from '@/lib/date-format';
import { requestAdmin, type AdminUser } from '@/components/admin/admin-api';

type RoleChange = { user: AdminUser; role: 'admin' | 'banned' | 'user' };

export function AdminUsersTab({
    users,
    initialPage,
    initialHasMore,
    onUsersChange,
}: {
    users: AdminUser[];
    initialPage: number;
    initialHasMore: boolean;
    onUsersChange: Dispatch<SetStateAction<AdminUser[]>>;
}) {
    const { t } = useTranslation();
    const { toast } = useToast();
    const [usersPage, setUsersPage] = useState(initialPage);
    const [usersHasMore, setUsersHasMore] = useState(initialHasMore);
    const [loadingMoreUsers, setLoadingMoreUsers] = useState(false);
    // Role changes are consequential and silent to the affected user, so each one asks first.
    const [roleChange, setRoleChange] = useState<RoleChange | null>(null);
    const [roleSaving, setRoleSaving] = useState(false);
    const [giftTarget, setGiftTarget] = useState<AdminUser | null>(null);
    const [giftDays, setGiftDays] = useState(30);
    const [giftNotes, setGiftNotes] = useState('');
    const [giftSubmitting, setGiftSubmitting] = useState(false);

    useEffect(() => {
        setUsersPage(initialPage);
        setUsersHasMore(initialHasMore);
    }, [initialHasMore, initialPage]);

    const loadMoreUsers = async () => {
        if (loadingMoreUsers) return;
        setLoadingMoreUsers(true);
        try {
            const nextPage = usersPage + 1;
            const data = await requestAdmin('users', t, { params: { page: String(nextPage), perPage: '50' } });
            const incoming = (data.users || []) as AdminUser[];
            onUsersChange((current) => {
                const seen = new Set(current.map((listed) => listed.id));
                return [...current, ...incoming.filter((listed) => !seen.has(listed.id))];
            });
            setUsersPage(typeof data.page === 'number' ? data.page : nextPage);
            setUsersHasMore(Boolean(data.hasMore));
        } catch (err) {
            toast({ title: t('admin.error'), description: err instanceof Error ? err.message : t('admin.users.loadMoreFailed'), variant: 'destructive' });
        } finally {
            setLoadingMoreUsers(false);
        }
    };

    const confirmRoleChange = async () => {
        if (!roleChange || roleSaving) return;
        setRoleSaving(true);
        try {
            await requestAdmin('set-role', t, { body: { userId: roleChange.user.id, role: roleChange.role } });
            toast({ title: t('admin.success'), description: t('admin.users.roleUpdated', { role: t(`admin.users.roles.${roleChange.role}`, roleChange.role) }) });
            onUsersChange((current) => current.map((u) => (u.id === roleChange.user.id ? { ...u, role: roleChange.role } : u)));
            setRoleChange(null);
        } catch (err) {
            toast({ title: t('admin.error'), description: err instanceof Error ? err.message : t('admin.users.roleUpdateFailed'), variant: 'destructive' });
        } finally {
            setRoleSaving(false);
        }
    };

    const openGiftDialog = (user: AdminUser) => {
        setGiftTarget(user);
        setGiftDays(30);
        setGiftNotes('');
    };

    const closeGiftDialog = () => {
        setGiftTarget(null);
        setGiftNotes('');
    };

    const handleGiftTrial = async () => {
        if (!giftTarget) return;
        const days = Math.max(1, Math.min(365, Math.floor(giftDays || 30)));
        try {
            setGiftSubmitting(true);
            const result = await requestAdmin('grant-trial', t, {
                body: { userId: giftTarget.id, days, notes: giftNotes.trim() || undefined },
            });
            toast({ title: t('admin.giftTrial.gifted'), description: t('admin.giftTrial.giftedDescription', { email: giftTarget.email, count: days }) });
            onUsersChange((prev) => prev.map((u) => (u.id === giftTarget.id ? {
                ...u,
                subscriptionTier: result?.subscription_tier || 'trial',
                trialEndsAt: result?.trial_ends_at || u.trialEndsAt,
                gracePeriodEndsAt: null as string | null,
                dailyLimitOverride: result?.daily_limit_override ?? u.dailyLimitOverride,
            } : u)));
            closeGiftDialog();
        } catch (err) {
            toast({ title: t('admin.error'), description: err instanceof Error ? err.message : t('admin.giftTrial.failed'), variant: 'destructive' });
        } finally {
            setGiftSubmitting(false);
        }
    };

    const roleCopy = roleChange?.role === 'admin'
        ? { title: t('admin.users.confirmMakeAdmin', { email: roleChange.user.email }), desc: t('admin.users.confirmMakeAdminDesc'), action: t('admin.users.makeAdmin') }
        : roleChange?.role === 'banned'
            ? { title: t('admin.users.confirmBan', { email: roleChange.user.email }), desc: t('admin.users.confirmBanDesc'), action: t('admin.users.ban') }
            : roleChange?.user.role === 'banned'
                ? { title: t('admin.users.confirmUnban', { email: roleChange.user.email }), desc: t('admin.users.confirmRoleDesc'), action: t('admin.users.unban') }
                : { title: t('admin.users.confirmRemoveAdmin', { email: roleChange?.user.email }), desc: t('admin.users.confirmRoleDesc'), action: t('admin.users.removeAdmin') };

    return (
        <>
            <Card>
                <CardHeader>
                    <CardTitle>{t('admin.users.title')}</CardTitle>
                    <CardDescription>{t('admin.users.description')}</CardDescription>
                </CardHeader>
                <CardContent>
                    <ScrollArea className="h-[500px]">
                        <div className="space-y-4">
                            {users.map((user) => (
                                <div key={user.id} className="flex items-center justify-between p-4 border rounded-lg">
                                    <div className="space-y-1">
                                        <div className="font-medium flex items-center gap-2">
                                            {user.email}
                                            {user.role === 'banned' && <Badge variant="destructive" className="text-xs">{t('admin.users.banned')}</Badge>}
                                        </div>
                                        <div className="text-sm text-muted-foreground">
                                            {t('admin.users.activity', { count: user.requestCount, date: formatEuropeanDate(user.createdAt) })}
                                        </div>
                                        {(user.subscriptionTier || user.trialEndsAt || user.gracePeriodEndsAt) && (
                                            <div className="text-xs text-muted-foreground">
                                                {user.subscriptionTier && <span className="capitalize">{t(`admin.subscribers.tiers.${user.subscriptionTier}`, user.subscriptionTier)}</span>}
                                                {user.trialEndsAt && <> {t('admin.users.trialEnds', { date: formatEuropeanDate(user.trialEndsAt) })}</>}
                                                {user.gracePeriodEndsAt && <> {t('admin.users.graceEnds', { date: formatEuropeanDate(user.gracePeriodEndsAt) })}</>}
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <Badge variant={user.role === 'admin' ? 'default' : user.role === 'banned' ? 'destructive' : 'secondary'}>
                                            {t(`admin.users.roles.${user.role}`, user.role)}
                                        </Badge>
                                        {user.role !== 'banned' && (
                                            <Button size="sm" variant="outline" onClick={() => openGiftDialog(user)}>
                                                <Gift className="h-4 w-4 mr-1" />
                                                {t('admin.users.giftTrial')}
                                            </Button>
                                        )}
                                        {user.role === 'banned' ? (
                                            <Button size="sm" variant="outline" onClick={() => setRoleChange({ user, role: 'user' })}>
                                                <UserCheck className="h-4 w-4 mr-1" />
                                                {t('admin.users.unban')}
                                            </Button>
                                        ) : user.role !== 'admin' ? (
                                            <>
                                                <Button size="sm" variant="outline" onClick={() => setRoleChange({ user, role: 'admin' })}>
                                                    {t('admin.users.makeAdmin')}
                                                </Button>
                                                <Button size="sm" variant="destructive" onClick={() => setRoleChange({ user, role: 'banned' })}>
                                                    <Ban className="h-4 w-4 mr-1" />
                                                    {t('admin.users.ban')}
                                                </Button>
                                            </>
                                        ) : (
                                            <Button size="sm" variant="outline" onClick={() => setRoleChange({ user, role: 'user' })}>
                                                {t('admin.users.removeAdmin')}
                                            </Button>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </ScrollArea>
                    {usersHasMore && (
                        <div className="mt-4 flex justify-center">
                            <Button variant="outline" onClick={() => void loadMoreUsers()} disabled={loadingMoreUsers}>
                                {loadingMoreUsers && <LoadingSpinner size="sm" className="mr-2" />}
                                {loadingMoreUsers ? t('admin.users.loadingMore') : t('admin.users.loadMore')}
                            </Button>
                        </div>
                    )}
                </CardContent>
            </Card>

            <Dialog open={roleChange !== null} onOpenChange={(open) => { if (!open && !roleSaving) setRoleChange(null); }}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{roleCopy.title}</DialogTitle>
                        <DialogDescription>{roleCopy.desc}</DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setRoleChange(null)} disabled={roleSaving}>{t('admin.cancel')}</Button>
                        <Button type="button" variant={roleChange?.role === 'banned' ? 'destructive' : 'default'} onClick={() => void confirmRoleChange()} disabled={roleSaving}>
                            {roleSaving && <LoadingSpinner size="sm" className="mr-2" />}
                            {roleCopy.action}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={giftTarget !== null} onOpenChange={(open) => { if (!open) closeGiftDialog(); }}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{t('admin.giftTrial.title')}</DialogTitle>
                        <DialogDescription>{giftTarget ? <>{t('admin.giftTrial.description', { email: giftTarget.email })}</> : null}</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4 py-2">
                        {giftTarget?.trialEndsAt && (
                            <p className="text-xs text-muted-foreground">{t('admin.giftTrial.currentEnds', { date: formatEuropeanDate(giftTarget.trialEndsAt) })}</p>
                        )}
                        <div className="space-y-2">
                            <Label htmlFor="gift-days">{t('admin.giftTrial.days')}</Label>
                            <Input id="gift-days" type="number" min={1} max={365} value={giftDays} onChange={(e) => setGiftDays(parseInt(e.target.value, 10) || 0)} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="gift-notes">{t('admin.giftTrial.notes')}</Label>
                            <Input id="gift-notes" placeholder={t('admin.giftTrial.notesPlaceholder')} value={giftNotes} onChange={(e) => setGiftNotes(e.target.value)} />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={closeGiftDialog} disabled={giftSubmitting}>{t('admin.giftTrial.cancel')}</Button>
                        <Button onClick={handleGiftTrial} disabled={giftSubmitting || giftDays < 1 || giftDays > 365}>
                            {giftSubmitting ? <LoadingSpinner size="sm" className="mr-1" /> : <Gift className="h-4 w-4 mr-1" />}
                            {t('admin.giftTrial.action', { count: giftDays })}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
