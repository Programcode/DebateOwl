import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatKnownCost, type UsageStats } from '@/components/admin/admin-api';

const COLORS: Record<string, string> = {
    generate: '#3b82f6',
    attack: '#ef4444',
    brainstorm: '#f59e0b',
    factoids: '#10b981',
    ask: '#8b5cf6',
    import_source: '#64748b',
};
const COLORS_FALLBACK = ['#64748b', '#94a3b8', '#475569'];

const normalizeFeatureName = (feature: string) => feature.trim().toLowerCase().replace(/\s+/g, '_');
const getFeatureColor = (feature: string, index: number) =>
    COLORS[normalizeFeatureName(feature)] || COLORS_FALLBACK[index % COLORS_FALLBACK.length];

export function AdminUsageTab({ stats }: { stats: UsageStats | null }) {
    const { t } = useTranslation();
    const featureData = stats ? Object.entries(stats.byFeature).map(([name, value], index) => ({
        name,
        label: t(`admin.dashboard.features.${normalizeFeatureName(name)}`, name),
        value,
        color: getFeatureColor(name, index),
    })) : [];

    return (
        <>
            <div className="grid gap-6 md:grid-cols-2">
                <Card>
                    <CardHeader>
                        <CardTitle>{t('admin.dashboard.dailyRequests')}</CardTitle>
                        <CardDescription>{t('admin.dashboard.dailyRequestsDescription')}</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <div className="h-[300px]">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={stats?.daily.slice().reverse() || []}>
                                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                                    <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                                    <YAxis tick={{ fontSize: 12 }} />
                                    <Tooltip />
                                    <Bar dataKey="requests" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle>{t('admin.dashboard.usageByFeature')}</CardTitle>
                        <CardDescription>{t('admin.dashboard.usageByFeatureDescription')}</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <div className="h-[300px]">
                            <ResponsiveContainer width="100%" height="100%">
                                <PieChart>
                                    <Pie
                                        data={featureData}
                                        dataKey="value"
                                        nameKey="name"
                                        cx="50%"
                                        cy="50%"
                                        outerRadius={100}
                                        label={({ payload, percent }) => `${payload.label} ${(percent * 100).toFixed(0)}%`}
                                    >
                                        {featureData.map((entry, index) => (
                                            <Cell key={`cell-${index}`} fill={entry.color} />
                                        ))}
                                    </Pie>
                                    <Tooltip />
                                </PieChart>
                            </ResponsiveContainer>
                        </div>
                        <div className="mt-4 flex flex-wrap gap-3 text-sm">
                            {featureData.map((entry) => (
                                <div key={entry.name} className="flex items-center gap-2">
                                    <span className="h-3 w-3 rounded-full" style={{ backgroundColor: entry.color }} />
                                    <span className="text-muted-foreground">{entry.label}</span>
                                </div>
                            ))}
                        </div>
                    </CardContent>
                </Card>
            </div>

            {stats?.byFeatureCost && stats.byFeatureCost.length > 0 && (
                <Card>
                    <CardHeader>
                        <CardTitle>{t('admin.dashboard.costByFeature')}</CardTitle>
                        <CardDescription>{t('admin.dashboard.costByFeatureDescription')}</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <div className="space-y-3">
                            {stats.byFeatureCost.map((feature) => (
                                <div key={feature.feature} className="flex items-center justify-between gap-4">
                                    <div className="min-w-0">
                                        <div className="text-sm font-medium truncate" title={feature.feature}>
                                            {t(`admin.dashboard.features.${normalizeFeatureName(feature.feature)}`, feature.feature)}
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-3 shrink-0">
                                        <Badge variant="secondary">{t('admin.dashboard.requestCount', { count: feature.requests })}</Badge>
                                        <span className="text-sm text-muted-foreground">
                                            {formatKnownCost(feature.cost, feature.unknownCostRequests, t)}
                                        </span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </CardContent>
                </Card>
            )}

            {stats?.byModel && stats.byModel.length > 0 && (
                <Card>
                    <CardHeader>
                        <CardTitle>{t('admin.dashboard.costByModel')}</CardTitle>
                        <CardDescription>{t('admin.dashboard.costByModelDescription')}</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <div className="space-y-3">
                            {stats.byModel.map((m) => (
                                <div key={`${m.provider}/${m.model}`} className="flex items-center justify-between gap-4">
                                    <div className="min-w-0">
                                        <div className="text-sm font-medium truncate" title={m.model}>{m.model}</div>
                                        <div className="text-xs text-muted-foreground">{m.provider}</div>
                                    </div>
                                    <div className="flex items-center gap-3 shrink-0">
                                        <Badge variant="secondary">{t('admin.dashboard.requestCount', { count: m.requests })}</Badge>
                                        <span className="text-sm text-muted-foreground">
                                            {formatKnownCost(m.cost, m.unknownCostRequests, t)}
                                        </span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </CardContent>
                </Card>
            )}

            <Card>
                <CardHeader>
                    <CardTitle>{t('admin.dashboard.topUsers')}</CardTitle>
                    <CardDescription>{t('admin.dashboard.topUsersDescription')}</CardDescription>
                </CardHeader>
                <CardContent>
                    <div className="space-y-4">
                        {stats?.byUser.map((u, i) => {
                            const shortId = u.user_id ? `${u.user_id.slice(0, 8)}…` : t('admin.dashboard.unknownUser');
                            return (
                                <div key={u.user_id} className="flex items-center justify-between">
                                    <div className="flex items-center gap-3">
                                        <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-sm font-medium">{i + 1}</div>
                                        <span className="text-sm font-medium" title={u.user_id || undefined}>{u.email || shortId}</span>
                                    </div>
                                    <div className="flex items-center gap-4">
                                        <Badge variant="secondary">{t('admin.dashboard.requestCount', { count: u.requests })}</Badge>
                                        <span className="text-sm text-muted-foreground">{formatKnownCost(u.cost, u.unknownCostRequests, t)}</span>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </CardContent>
            </Card>
        </>
    );
}
