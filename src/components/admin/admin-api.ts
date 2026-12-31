import type { TFunction } from 'i18next';
import { formatDecimal } from '@/lib/date-format';
import { supabase, SUPABASE_URL } from '@/lib/supabase/client';

export interface UsageStats {
    totals: { requests: number; cost: number; successRate: number; unknownCostRequests?: number };
    daily: Array<{ date: string; requests: number }>;
    byFeature: Record<string, number>;
    byFeatureCost?: Array<{ feature: string; requests: number; cost: number; unknownCostRequests: number }>;
    byModel?: Array<{ provider: string; model: string; requests: number; cost: number; unknownCostRequests: number }>;
    byUser: Array<{ user_id: string; email?: string | null; requests: number; cost: number; unknownCostRequests?: number }>;
}

export interface AdminUser {
    id: string;
    email: string;
    createdAt: string;
    requestCount: number;
    role: string;
    subscriptionTier?: string | null;
    trialEndsAt?: string | null;
    gracePeriodEndsAt?: string | null;
    dailyLimitOverride?: number | null;
}

export interface PromoCode {
    id: string;
    code: string;
    type: string;
    max_redemptions: number | null;
    redemptions_count: number;
    is_active: boolean;
}

export interface Subscriber {
    user_id: string;
    email: string;
    subscription_tier: string;
    stripe_customer_id: string | null;
    status: string | null;
    current_period_end: string | null;
}

export interface DemoAccessCode {
    id: string;
    label: string;
    email: string;
    role: string;
    expiresAt: string | null;
    maxUses: number | null;
    useCount: number;
    lastUsedAt: string | null;
    disabledAt: string | null;
}

/** The server refused this account, unlike a request that merely failed. */
export class AdminAccessError extends Error {}

// GET when there is no body, POST when there is one.
export async function requestAdmin(
    action: string,
    t: TFunction,
    { params, body }: { params?: Record<string, string>; body?: unknown } = {},
) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new AdminAccessError(t('admin.errors.notAuthenticated'));

    const response = await fetch(`${SUPABASE_URL}/functions/v1/admin?${new URLSearchParams({ action, ...params })}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
            Authorization: `Bearer ${session.access_token}`,
            'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });

    const text = await response.text();
    if (!response.ok) {
        if (response.status === 401) throw new AdminAccessError(t('admin.errors.notAuthenticated'));
        if (response.status === 403) throw new AdminAccessError(t('admin.errors.accessRequired'));
        let serverMessage: string | undefined;
        try {
            const error = JSON.parse(text);
            serverMessage = typeof error.error === 'string' ? error.error : undefined;
        } catch { /* non-JSON error response */ }
        throw new Error(serverMessage || t('admin.errors.requestFailed', { status: response.status }));
    }

    try {
        return JSON.parse(text);
    } catch {
        // The change was saved, so an unreadable answer is not a failure.
        if (body !== undefined) return { success: true };
        throw new Error(t('admin.errors.invalidResponse'));
    }
}

export function formatKnownCost(cost: number, unknownCostRequests: number | undefined, t: TFunction): string {
    const unknown = unknownCostRequests ?? 0;
    if (cost > 0 && unknown > 0) {
        return t('admin.dashboard.knownPlusUnknownCost', { cost: formatDecimal(cost, 4), count: unknown });
    }
    if (cost > 0) return `$${formatDecimal(cost, 4)}`;
    if (unknown > 0) return t('admin.dashboard.unknownCost');
    return `$${formatDecimal(0, 4)}`;
}

export function normalizeDemoCode(value: unknown): DemoAccessCode | null {
    if (!value || typeof value !== 'object') return null;
    const row = value as Record<string, unknown>;
    if (typeof row.id !== 'string') return null;
    return {
        id: row.id,
        label: typeof row.label === 'string' ? row.label : '',
        email: typeof row.email === 'string' ? row.email : '',
        role: typeof row.role === 'string' ? row.role : 'user',
        expiresAt: typeof row.expires_at === 'string' ? row.expires_at : null,
        maxUses: typeof row.max_uses === 'number' ? row.max_uses : null,
        useCount: typeof row.use_count === 'number' ? row.use_count : 0,
        lastUsedAt: typeof row.last_used_at === 'string' ? row.last_used_at : null,
        disabledAt: typeof row.disabled_at === 'string' ? row.disabled_at : null,
    };
}

export function getDemoCodes(data: unknown): DemoAccessCode[] {
    if (!data || typeof data !== 'object') return [];
    const rows = (data as Record<string, unknown>).codes;
    return Array.isArray(rows) ? rows.map(normalizeDemoCode).filter((row): row is DemoAccessCode => row !== null) : [];
}
