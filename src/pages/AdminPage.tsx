import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Activity, AlertCircle, CreditCard, DollarSign, Globe, KeyRound, Megaphone, Settings2, Shield, Ticket, Users } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { OwlLoader } from '@/components/ui/loading-spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/hooks/use-toast';
import { formatDecimal, formatNumber } from '@/lib/date-format';
import { captureProductEvent } from '@/lib/observability';
import { AdminAnnouncements } from '@/components/admin/AdminAnnouncements';
import { AdminPromoCodesTab, AdminSubscribersTab } from '@/components/admin/AdminBillingTabs';
import { AdminPublishedRoundsTab } from '@/components/admin/AdminPublishedRoundsTab';
import { AdminUsageTab } from '@/components/admin/AdminUsageTab';
import { AdminUsersTab } from '@/components/admin/AdminUsersTab';
import { DemoAccessPanel } from '@/components/admin/DemoAccessPanel';
import {
    AdminAccessError,
    formatKnownCost,
    getDemoCodes,
    requestAdmin,
    type AdminUser,
    type DemoAccessCode,
    type PromoCode,
    type Subscriber,
    type UsageStats,
} from '@/components/admin/admin-api';

export default function AdminPage() {
    const [loading, setLoading] = useState(true);
    const [stats, setStats] = useState<UsageStats | null>(null);
    const [users, setUsers] = useState<AdminUser[]>([]);
    const [usersPage, setUsersPage] = useState(1);
    const [usersHasMore, setUsersHasMore] = useState(false);
    const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
    const [loadFailed, setLoadFailed] = useState(false);
    const [loadAttempt, setLoadAttempt] = useState(0);
    const [promoCodes, setPromoCodes] = useState<PromoCode[]>([]);
    const [subscribers, setSubscribers] = useState<Subscriber[]>([]);
    const [demoCodes, setDemoCodes] = useState<DemoAccessCode[]>([]);
    const [demoCodesLoading, setDemoCodesLoading] = useState(true);
    const [demoCodesError, setDemoCodesError] = useState<string | null>(null);
    const { toast } = useToast();
    const { t } = useTranslation();

    useEffect(() => {
        const loadData = async () => {
            try {
                setLoading(true);
                setLoadFailed(false);
                const demoDataPromise: Promise<{ data: unknown; error: Error | null }> = requestAdmin('demo-codes', t)
                    .then((data: unknown): { data: unknown; error: Error | null } => ({ data, error: null }))
                    .catch((error: unknown): { data: unknown; error: Error | null } => ({
                        data: null,
                        error: error instanceof Error ? error : new Error(t('admin.errors.demoCodesFailed')),
                    }));
                const [statsData, usersData, promoData, subData, demoData] = await Promise.all([
                    requestAdmin('stats', t),
                    requestAdmin('users', t),
                    requestAdmin('promo-codes', t).catch(() => ({ codes: [] as PromoCode[] })),
                    requestAdmin('subscribers', t).catch(() => ({ subscribers: [] as Subscriber[] })),
                    demoDataPromise,
                ]);
                setStats(statsData);
                setUsers(usersData.users || []);
                setUsersPage(typeof usersData.page === 'number' ? usersData.page : 1);
                setUsersHasMore(Boolean(usersData.hasMore));
                setPromoCodes(promoData.codes || []);
                setSubscribers(subData.subscribers || []);
                setDemoCodes(getDemoCodes(demoData.data));
                setDemoCodesError(demoData.error?.message || null);
                setIsAdmin(true);
            } catch (err) {
                console.error('Admin load error:', err);
                if (err instanceof AdminAccessError) {
                    setIsAdmin(false);
                } else {
                    setLoadFailed(true);
                    toast({ title: t('admin.error'), description: err instanceof Error && err.message ? err.message : t('admin.errors.loadFailed'), variant: 'destructive' });
                }
            } finally {
                setDemoCodesLoading(false);
                setLoading(false);
            }
        };
        void loadData();
    }, [t, toast, loadAttempt]);

    useEffect(() => {
        if (isAdmin === true) captureProductEvent('tool_opened', { tool: 'admin' });
    }, [isAdmin]);

    if (loading) {
        return (
            <div className="container py-8 flex items-center justify-center min-h-[60vh]">
                <OwlLoader message={t('common.loading')} />
            </div>
        );
    }

    if (isAdmin === false) {
        return (
            <div className="container py-8 px-4">
                <Card className="max-w-md mx-auto">
                    <CardHeader>
                        <CardTitle as="h1" className="flex items-center gap-2">
                            <Shield className="h-5 w-5 text-destructive" aria-hidden="true" />
                            {t('admin.dashboard.accessDenied')}
                        </CardTitle>
                        <CardDescription>{t('admin.dashboard.accessDeniedDescription')}</CardDescription>
                    </CardHeader>
                </Card>
            </div>
        );
    }

    if (loadFailed) {
        return (
            <div className="container py-8 px-4">
                <Card className="max-w-md mx-auto">
                    <CardHeader>
                        <CardTitle as="h1" className="flex items-center gap-2">
                            <AlertCircle className="h-5 w-5 text-destructive" aria-hidden="true" />
                            {t('admin.errors.loadFailed')}
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <Button onClick={() => setLoadAttempt((attempt) => attempt + 1)}>{t('common.retry')}</Button>
                    </CardContent>
                </Card>
            </div>
        );
    }

    return (
        <div className="container py-8 px-4">
            <div className="max-w-7xl mx-auto">
                <div className="mb-8">
                    <h1 className="text-3xl font-bold tracking-tight text-foreground flex items-center gap-2">
                        <Settings2 className="h-8 w-8" />
                        {t('admin.dashboard.title')}
                    </h1>
                    <p className="text-muted-foreground mt-1">{t('admin.dashboard.description')}</p>
                </div>

                <div className="grid gap-4 md:grid-cols-4 mb-8">
                    <Card>
                        <CardHeader className="flex flex-row items-center justify-between pb-2">
                            <CardTitle className="text-sm font-medium">{t('admin.dashboard.totalRequests')}</CardTitle>
                            <Activity className="h-4 w-4 text-muted-foreground" />
                        </CardHeader>
                        <CardContent>
                            <div className="text-2xl font-bold">{stats ? formatNumber(stats.totals.requests) : 0}</div>
                            <p className="text-xs text-muted-foreground">{t('admin.dashboard.lastSevenDays')}</p>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="flex flex-row items-center justify-between pb-2">
                            <CardTitle className="text-sm font-medium">{t('admin.dashboard.totalCost')}</CardTitle>
                            <DollarSign className="h-4 w-4 text-muted-foreground" />
                        </CardHeader>
                        <CardContent>
                            <div className="text-2xl font-bold">
                                {stats ? formatKnownCost(stats.totals.cost, stats.totals.unknownCostRequests, t) : '\u2014'}
                            </div>
                            <p className="text-xs text-muted-foreground">
                                {stats?.totals.unknownCostRequests
                                    ? t('admin.dashboard.requestsWithUnknownCost', { count: stats.totals.unknownCostRequests })
                                    : t('admin.dashboard.knownApiCosts')}
                            </p>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="flex flex-row items-center justify-between pb-2">
                            <CardTitle className="text-sm font-medium">{t('admin.dashboard.successRate')}</CardTitle>
                            <AlertCircle className="h-4 w-4 text-muted-foreground" />
                        </CardHeader>
                        <CardContent>
                            <div className="text-2xl font-bold">{stats ? formatDecimal(stats.totals.successRate, 1) : 100}%</div>
                            <p className="text-xs text-muted-foreground">{t('admin.dashboard.successRateDescription')}</p>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="flex flex-row items-center justify-between pb-2">
                            <CardTitle className="text-sm font-medium">{t('admin.dashboard.activeUsers')}</CardTitle>
                            <Users className="h-4 w-4 text-muted-foreground" />
                        </CardHeader>
                        <CardContent>
                            <div className="text-2xl font-bold">{stats?.byUser.length || 0}</div>
                            <p className="text-xs text-muted-foreground">{t('admin.dashboard.usersWithRequests')}</p>
                        </CardContent>
                    </Card>
                </div>

                <Tabs defaultValue="usage" className="space-y-6">
                    <TabsList className="h-auto flex-wrap justify-start">
                        <TabsTrigger value="usage">{t('admin.dashboard.usageTab')}</TabsTrigger>
                        <TabsTrigger value="users">{t('admin.dashboard.usersTab')}</TabsTrigger>
                        <TabsTrigger value="announcements">
                            <Megaphone className="h-4 w-4 mr-1" />
                            {t('admin.dashboard.announcementsTab')}
                        </TabsTrigger>
                        <TabsTrigger value="published-rounds">
                            <Globe className="h-4 w-4 mr-1" />
                            {t('admin.dashboard.roundsTab')}
                        </TabsTrigger>
                        <TabsTrigger value="demo-access">
                            <KeyRound className="h-4 w-4 mr-1" />
                            {t('admin.demoAccess')}
                        </TabsTrigger>
                        <TabsTrigger value="promo-codes">
                            <Ticket className="h-4 w-4 mr-1" />
                            {t('admin.dashboard.promosTab')}
                        </TabsTrigger>
                        <TabsTrigger value="subscribers">
                            <CreditCard className="h-4 w-4 mr-1" />
                            {t('admin.dashboard.subscribersTab')}
                        </TabsTrigger>
                    </TabsList>

                    <TabsContent value="usage" className="space-y-6">
                        <AdminUsageTab stats={stats} />
                    </TabsContent>

                    {/* Stays mounted: what is typed or loaded here outlives a look at another tab. */}
                    <TabsContent value="users" forceMount className="space-y-6 data-[state=inactive]:hidden">
                        <AdminUsersTab users={users} initialPage={usersPage} initialHasMore={usersHasMore} onUsersChange={setUsers} />
                    </TabsContent>

                    <TabsContent value="announcements" className="space-y-6">
                        <AdminAnnouncements users={users} />
                    </TabsContent>

                    <TabsContent value="published-rounds" className="space-y-6">
                        <AdminPublishedRoundsTab />
                    </TabsContent>

                    <TabsContent value="demo-access" className="space-y-6">
                        <DemoAccessPanel
                            codes={demoCodes}
                            loading={demoCodesLoading}
                            error={demoCodesError}
                            onCodesChange={setDemoCodes}
                            onClearError={() => setDemoCodesError(null)}
                        />
                    </TabsContent>

                    {/* Stays mounted: what is typed or loaded here outlives a look at another tab. */}
                    <TabsContent value="promo-codes" forceMount className="space-y-6 data-[state=inactive]:hidden">
                        <AdminPromoCodesTab promoCodes={promoCodes} onChange={setPromoCodes} />
                    </TabsContent>

                    <TabsContent value="subscribers" className="space-y-6">
                        <AdminSubscribersTab subscribers={subscribers} />
                    </TabsContent>
                </Tabs>
            </div>
        </div>
    );
}
