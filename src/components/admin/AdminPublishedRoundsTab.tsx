import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Globe, Trash2 } from 'lucide-react';
import { requestAdmin } from '@/components/admin/admin-api';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LoadingSpinner } from '@/components/ui/loading-spinner';
import { useToast } from '@/hooks/use-toast';
import { formatEuropeanDateTime } from '@/lib/date-format';
import { publishedRoundPath } from '@/lib/published-rounds';

interface PublishedRoundRow {
    slug: string;
    motion: string;
    published_at: string;
}

/** The slug in a pasted page link, or the slug itself. */
const slugFrom = (input: string) => /^(?:.*\/round\/)?([a-z0-9]{12})\/?(?:[?#].*)?$/.exec(input.trim())?.[1];

/** The public /ai-debate rounds, with a takedown for a page someone reports. */
export function AdminPublishedRoundsTab() {
    const { t } = useTranslation();
    const { toast } = useToast();
    const [search, setSearch] = useState('');
    const [invalidLink, setInvalidLink] = useState(false);
    // The slug whose round is shown; null shows the newest rounds.
    const [slug, setSlug] = useState<string | null>(null);
    const [rounds, setRounds] = useState<PublishedRoundRow[] | null>(null);
    const [loadError, setLoadError] = useState(false);
    const [target, setTarget] = useState<PublishedRoundRow | null>(null);
    const [removing, setRemoving] = useState(false);

    useEffect(() => {
        let current = true;
        setRounds(null);
        setLoadError(false);
        requestAdmin('published-rounds', t, slug === null ? {} : { params: { slug } }).then(
            (data) => { if (current) setRounds(data.rounds); },
            () => { if (current) setLoadError(true); },
        );
        return () => { current = false; };
    }, [slug, t]);

    const handleSearch = (event: FormEvent) => {
        event.preventDefault();
        const found = slugFrom(search);
        setInvalidLink(!found);
        if (found) setSlug(found);
    };

    const showNewest = () => {
        setSearch('');
        setInvalidLink(false);
        setSlug(null);
    };

    const handleRemove = async () => {
        if (!target) return;
        setRemoving(true);
        try {
            await requestAdmin('remove-published-round', t, { body: { slug: target.slug } });
            setRounds((current) => current?.filter((round) => round.slug !== target.slug) ?? null);
            setTarget(null);
            toast({ title: t('admin.rounds.removed') });
        } catch (error) {
            toast({ title: t('admin.rounds.removeFailed'), description: error instanceof Error ? error.message : undefined, variant: 'destructive' });
        } finally {
            setRemoving(false);
        }
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    <Globe className="h-5 w-5" aria-hidden="true" />
                    {t('admin.rounds.title')}
                </CardTitle>
                <CardDescription>{t('admin.rounds.description')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
                <form onSubmit={handleSearch} className="space-y-2">
                    <Label htmlFor="published-round-search">{t('admin.rounds.searchLabel')}</Label>
                    <div className="flex flex-wrap gap-2">
                        <Input
                            id="published-round-search"
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            placeholder={t('admin.rounds.searchPlaceholder')}
                            autoComplete="off"
                            className="min-w-0 flex-1 basis-64"
                        />
                        <Button type="submit">{t('admin.rounds.search')}</Button>
                        {slug !== null && <Button type="button" variant="outline" onClick={showNewest}>{t('admin.rounds.showAll')}</Button>}
                    </div>
                    {invalidLink && <p className="text-sm text-destructive" role="alert">{t('admin.rounds.invalidLink')}</p>}
                </form>

                {loadError ? (
                    <p className="text-sm text-destructive" role="alert">{t('admin.rounds.loadFailed')}</p>
                ) : rounds === null ? (
                    <p className="py-8 text-center text-sm text-muted-foreground" role="status">{t('admin.rounds.loading')}</p>
                ) : rounds.length === 0 ? (
                    <p className="py-8 text-center text-sm text-muted-foreground" role="status">{t(slug === null ? 'admin.rounds.none' : 'admin.rounds.notFound')}</p>
                ) : (
                    <ul className="space-y-3">
                        {rounds.map((round) => (
                            <li key={round.slug} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                                <div className="min-w-0">
                                    <a href={publishedRoundPath(round.slug)} target="_blank" rel="noreferrer" className="font-medium text-primary underline underline-offset-4 wrap-anywhere">
                                        {round.motion}
                                    </a>
                                    <p className="mt-1 text-xs text-muted-foreground">{formatEuropeanDateTime(round.published_at)} · {round.slug}</p>
                                </div>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="shrink-0 text-destructive hover:text-destructive"
                                    aria-label={t('admin.rounds.removeAria', { motion: round.motion })}
                                    onClick={() => setTarget(round)}
                                >
                                    <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                                    {t('admin.rounds.remove')}
                                </Button>
                            </li>
                        ))}
                    </ul>
                )}
            </CardContent>

            <AlertDialog open={target !== null} onOpenChange={(open) => { if (!open && !removing) setTarget(null); }}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t('admin.rounds.removeTitle')}</AlertDialogTitle>
                        <AlertDialogDescription className="wrap-anywhere">{t('admin.rounds.removeDescription', { motion: target?.motion })}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={removing}>{t('admin.cancel')}</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={(event) => {
                                event.preventDefault();
                                void handleRemove();
                            }}
                            disabled={removing}
                        >
                            {removing && <LoadingSpinner size="sm" className="mr-2" />}
                            {t('admin.rounds.removeAction')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Card>
    );
}
