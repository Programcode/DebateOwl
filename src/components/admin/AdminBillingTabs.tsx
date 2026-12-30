import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CreditCard, Ticket } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { formatEuropeanDate } from '@/lib/date-format';
import { requestAdmin, type PromoCode, type Subscriber } from '@/components/admin/admin-api';

// A discount promo stands for one Stripe promotion code (redeem_promo_code_atomic).
const STRIPE_PROMOTION_CODE = /^promo_[A-Za-z0-9]+$/;
const EMPTY_PROMO = { code: '', type: 'extended_trial', configDays: 30, configLimit: 15, maxRedemptions: '', stripePromotionCode: '' };

export function AdminPromoCodesTab({ promoCodes, onChange }: { promoCodes: PromoCode[]; onChange: (codes: PromoCode[]) => void }) {
    const { t } = useTranslation();
    const { toast } = useToast();
    const [newPromo, setNewPromo] = useState(EMPTY_PROMO);

    const handleCreatePromo = async () => {
        try {
            const config: Record<string, number | string> = {};
            if (newPromo.type === 'extended_trial' || newPromo.type === 'free_month') config.days = newPromo.configDays;
            else if (newPromo.type === 'lifetime_pro') config.limit = 50;
            else if (newPromo.type === 'extra_limit') config.limit = newPromo.configLimit;
            else if (newPromo.type === 'discount') config.stripe_promotion_code = newPromo.stripePromotionCode;

            await requestAdmin('create-promo', t, {
                body: {
                    code: newPromo.code,
                    type: newPromo.type,
                    config,
                    maxRedemptions: newPromo.maxRedemptions ? parseInt(newPromo.maxRedemptions) : null,
                },
            });
            toast({ title: t('admin.success'), description: t('admin.promos.created', { code: newPromo.code }) });
            const data = await requestAdmin('promo-codes', t);
            onChange(data.codes || []);
            setNewPromo(EMPTY_PROMO);
        } catch (err) {
            toast({ title: t('admin.error'), description: err instanceof Error ? err.message : t('admin.promos.createFailed'), variant: 'destructive' });
        }
    };

    const handleTogglePromo = async (promo: PromoCode) => {
        try {
            await requestAdmin('toggle-promo', t, { body: { id: promo.id, isActive: !promo.is_active } });
            const data = await requestAdmin('promo-codes', t);
            onChange(data.codes || []);
        } catch (err) {
            toast({ title: t('admin.error'), description: err instanceof Error ? err.message : t('admin.promos.toggleFailed'), variant: 'destructive' });
        }
    };

    return (
        <div className="grid gap-6 md:grid-cols-2">
            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                        <Ticket className="h-5 w-5" />
                        {t('admin.promos.createTitle')}
                    </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                    <div className="space-y-2">
                        <Label>{t('admin.promos.code')}</Label>
                        <Input placeholder={t('admin.promos.codePlaceholder')} value={newPromo.code} onChange={(e) => setNewPromo({ ...newPromo, code: e.target.value.toUpperCase() })} className="uppercase" />
                    </div>
                    <div className="space-y-2">
                        <Label>{t('admin.promos.type')}</Label>
                        <Select value={newPromo.type} onValueChange={(v) => setNewPromo({ ...newPromo, type: v })}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="extended_trial">{t('admin.promos.types.extended_trial')}</SelectItem>
                                <SelectItem value="extra_limit">{t('admin.promos.types.extra_limit')}</SelectItem>
                                <SelectItem value="free_month">{t('admin.promos.types.free_month')}</SelectItem>
                                <SelectItem value="lifetime_pro">{t('admin.promos.types.lifetime_pro')}</SelectItem>
                                <SelectItem value="discount">{t('admin.promos.types.discount')}</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    {(newPromo.type === 'extended_trial' || newPromo.type === 'free_month') && (
                        <div className="space-y-2">
                            <Label>{t('admin.promos.days')}</Label>
                            <Input type="number" value={newPromo.configDays} onChange={(e) => setNewPromo({ ...newPromo, configDays: parseInt(e.target.value) || 30 })} />
                        </div>
                    )}
                    {newPromo.type === 'extra_limit' && (
                        <div className="space-y-2">
                            <Label>{t('admin.promos.dailyLimit')}</Label>
                            <Input type="number" value={newPromo.configLimit} onChange={(e) => setNewPromo({ ...newPromo, configLimit: parseInt(e.target.value) || 15 })} />
                        </div>
                    )}
                    {newPromo.type === 'discount' && (
                        <div className="space-y-2">
                            <Label htmlFor="promo-stripe-code">{t('admin.promos.stripePromotionCode')}</Label>
                            <Input id="promo-stripe-code" placeholder="promo_..." value={newPromo.stripePromotionCode} onChange={(e) => setNewPromo({ ...newPromo, stripePromotionCode: e.target.value.trim() })} className="font-mono" />
                            <p className="text-xs text-muted-foreground">{t('admin.promos.stripePromotionCodeHint')}</p>
                        </div>
                    )}
                    <div className="space-y-2">
                        <Label>{t('admin.promos.maxRedemptions')}</Label>
                        <Input type="number" placeholder={t('admin.unlimited')} value={newPromo.maxRedemptions} onChange={(e) => setNewPromo({ ...newPromo, maxRedemptions: e.target.value })} />
                    </div>
                    <Button
                        onClick={() => void handleCreatePromo()}
                        disabled={!newPromo.code.trim() || (newPromo.type === 'discount' && !STRIPE_PROMOTION_CODE.test(newPromo.stripePromotionCode))}
                        className="w-full"
                    >
                        {t('admin.promos.createAction')}
                    </Button>
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle>{t('admin.promos.activeCodes')}</CardTitle>
                    <CardDescription>{t('admin.promos.codeCount', { count: promoCodes.length })}</CardDescription>
                </CardHeader>
                <CardContent>
                    <ScrollArea className="h-[400px]">
                        <div className="space-y-3">
                            {promoCodes.map((promo) => (
                                <div key={promo.id} className="flex items-center justify-between p-3 rounded-lg border">
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <code className="font-mono font-bold">{promo.code}</code>
                                            <Badge variant={promo.is_active ? 'default' : 'secondary'}>
                                                {t(`admin.promos.types.${promo.type}`, promo.type.replace('_', ' '))}
                                            </Badge>
                                        </div>
                                        <p className="text-xs text-muted-foreground mt-1">
                                            {t('admin.promos.redemptionCount', { count: promo.redemptions_count, limit: promo.max_redemptions ? ` / ${promo.max_redemptions}` : '' })}
                                        </p>
                                    </div>
                                    <Button variant="ghost" size="sm" onClick={() => void handleTogglePromo(promo)}>
                                        {promo.is_active ? t('admin.promos.disable') : t('admin.promos.enable')}
                                    </Button>
                                </div>
                            ))}
                            {promoCodes.length === 0 && <p className="text-sm text-muted-foreground text-center py-8">{t('admin.promos.none')}</p>}
                        </div>
                    </ScrollArea>
                </CardContent>
            </Card>
        </div>
    );
}

export function AdminSubscribersTab({ subscribers }: { subscribers: Subscriber[] }) {
    const { t } = useTranslation();
    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    <CreditCard className="h-5 w-5" />
                    {t('admin.subscribers.title')}
                </CardTitle>
                <CardDescription>{t('admin.subscribers.userCount', { count: subscribers.length })}</CardDescription>
            </CardHeader>
            <CardContent>
                <ScrollArea className="h-[500px]">
                    <div className="space-y-3">
                        {subscribers.map((sub) => (
                            <div key={sub.user_id} className="flex items-center justify-between p-3 rounded-lg border">
                                <div>
                                    <p className="font-medium text-sm">{sub.email}</p>
                                    <div className="flex items-center gap-2 mt-1">
                                        <Badge variant={sub.subscription_tier === 'pro' ? 'default' : 'secondary'}>
                                            {t(`admin.subscribers.tiers.${sub.subscription_tier}`, sub.subscription_tier)}
                                        </Badge>
                                        {sub.status && (
                                            <Badge variant={sub.status === 'active' ? 'default' : 'destructive'}>
                                                {t(`admin.subscribers.status.${sub.status}`, sub.status)}
                                            </Badge>
                                        )}
                                    </div>
                                    {sub.current_period_end && (
                                        <p className="text-xs text-muted-foreground mt-1">
                                            {t('admin.subscribers.renews', { date: formatEuropeanDate(sub.current_period_end) })}
                                        </p>
                                    )}
                                </div>
                                {sub.stripe_customer_id && <code className="text-xs text-muted-foreground">{sub.stripe_customer_id.slice(0, 16)}...</code>}
                            </div>
                        ))}
                        {subscribers.length === 0 && <p className="text-sm text-muted-foreground text-center py-8">{t('admin.subscribers.none')}</p>}
                    </div>
                </ScrollArea>
            </CardContent>
        </Card>
    );
}
