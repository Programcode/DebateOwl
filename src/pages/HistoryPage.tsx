import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Clock, Trash2 } from 'lucide-react';
import { AttachToDebate } from '@/components/features/debate/AttachToDebate';
import { sideLabelKey } from '@/components/features/debate/CurrentDebateStrip';
import { useAllDebateItems, useOpenDebateItem, type DebateItem, type DebateItemKind } from '@/components/features/debate/debate-items';
import { SavedCrossfireView } from '@/components/features/crossfire/SavedCrossfireView';
import { PageHeader } from '@/components/layout/PageHeader';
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
import { Button, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadingSpinner } from '@/components/ui/loading-spinner';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useToast } from '@/hooks/use-toast';
import { formatEuropeanDateTime } from '@/lib/date-format';
import { useDebateStore } from '@/lib/stores/debate-store';
import { useSessionStore } from '@/lib/stores/session-store';
import { useSparringStore } from '@/lib/stores/sparring-store';

/** History scope value for work that belongs to no debate. */
const OUTSIDE_DEBATES = 'outside';

const KINDS: DebateItemKind[] = ['case', 'attack', 'brainstorm', 'factoids', 'chat', 'crossfire', 'sparring', 'flowchart', 'source'];

function HistoryRow({ item, onDelete }: { item: DebateItem; onDelete: () => void }) {
  const { t } = useTranslation();
  const openItem = useOpenDebateItem();
  const details = [
    t(`debate.kinds.${item.kind}`),
    item.side && item.side !== 'neutral' ? t(sideLabelKey(item.side)) : null,
    item.messageCount !== undefined ? t('askChat.messageCount', { count: item.messageCount }) : null,
    item.score ? t('historyPage.score', item.score) : null,
    formatEuropeanDateTime(item.createdAt),
  ].filter(Boolean).join(' · ');
  return (
    <li className="space-y-3 rounded-lg border bg-card p-4" data-testid="history-item">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="wrap-break-word font-semibold">{item.title}</p>
          <p className="text-xs text-muted-foreground">{details}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          {item.kind !== 'source' && (
            <Button variant="outline" size="sm" className="pointer-coarse:h-11" onClick={() => openItem(item)}>
              {t('historyPage.open')}<span className="sr-only"> {item.title}</span>
            </Button>
          )}
          <Button variant="ghost" size="icon" className="text-destructive pointer-coarse:h-11 pointer-coarse:w-11" onClick={onDelete} aria-label={t('historyPage.deleteLabel', { title: item.title })}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>
      {item.debateId === null && <AttachToDebate item={item} />}
    </li>
  );
}

/** Every saved result of one debate, whatever tool made it, and the work that is in no debate. */
export default function HistoryPage() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const debates = useDebateStore((state) => state.debates);
  const currentDebateId = useDebateStore((state) => state.currentDebateId);
  const sources = useSessionStore((state) => state.sourceLibrary);
  const savedCrossfires = useSessionStore((state) => state.savedCrossfires);
  const loading = useSessionStore((state) => state.serverHydration);
  const deleteSaved = useSessionStore((state) => state.deleteSaved);
  const deleteSparring = useSparringStore((state) => state.deleteSavedSession);
  const hydrateSparring = useSparringStore((state) => state.hydrateSavedSessions);
  const results = useAllDebateItems();
  const [scopeChoice, setScopeChoice] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  // The target stays set while the dialog fades out, so its text does not change on the way.
  const [deleteTarget, setDeleteTarget] = useState<DebateItem | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);

  useEffect(() => {
    void hydrateSparring();
  }, [hydrateSparring]);

  // History opens on the Current Debate; other debates and one-off work stay reachable.
  const scope = scopeChoice === OUTSIDE_DEBATES || debates.some((debate) => debate.id === scopeChoice)
    ? scopeChoice
    : currentDebateId ?? OUTSIDE_DEBATES;
  // Sources live in the Library; only old ones without a debate are listed here, to be sorted into one.
  const items = scope !== OUTSIDE_DEBATES
    ? results.filter((item) => item.debateId === scope)
    : [
      ...results.filter((item) => !item.debateId),
      ...sources.filter((source) => !source.debateId).map((source): DebateItem => (
        { id: source.id, kind: 'source', title: source.title, side: null, debateId: null, createdAt: source.createdAt }
      )),
    ].sort((a, b) => b.createdAt - a.createdAt);
  const kinds = KINDS.filter((kind) => items.some((item) => item.kind === kind));
  // The filter lives in the URL, so Back from an opened result returns to it.
  const kind = kinds.find((candidate) => candidate === searchParams.get('kind')) ?? null;
  const shown = kind ? items.filter((item) => item.kind === kind) : items;
  const setParam = (name: 'kind' | 'round', value: string | null) => setSearchParams((params) => {
    if (value) params.set(name, value);
    else params.delete(name);
    return params;
  }, { replace: true });
  // A finished Crossfire round has no page of its own; every link to one opens here.
  const round = savedCrossfires.find((item) => item.id === searchParams.get('round'));

  // The dialog stays open while the delete runs and closes only once it lands.
  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteFailed(false);
    try {
      if (deleteTarget.kind === 'sparring') await deleteSparring(deleteTarget.id);
      else await deleteSaved(deleteTarget.kind, deleteTarget.id);
      setDeleteOpen(false);
      toast({ title: t('common.deleted') });
    } catch {
      setDeleteFailed(true);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="container py-8 px-4">
      <div className="max-w-6xl mx-auto">
        <PageHeader title={t('historyPage.title')} />
        <Select value={scope} onValueChange={setScopeChoice}>
          <SelectTrigger className="w-full" aria-label={t('debate.historyScope')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {debates.map((debate) => (
              <SelectItem key={debate.id} value={debate.id}>
                {debate.id === currentDebateId ? `${t('nav.currentDebate')}: ` : ''}{debate.motion}
              </SelectItem>
            ))}
            <SelectItem value={OUTSIDE_DEBATES}>{t('debate.outsideDebates')}</SelectItem>
          </SelectContent>
        </Select>

        {kinds.length > 1 && (
          <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={t('historyPage.filter')}>
            {[null, ...kinds].map((option) => (
              <Button
                key={option ?? 'all'}
                variant={option === kind ? 'default' : 'outline'}
                size="sm"
                aria-pressed={option === kind}
                onClick={() => setParam('kind', option)}
              >
                {option ? t(`historyPage.kinds.${option}`) : t('historyPage.all')}
                <span className="tabular-nums opacity-80">{option ? items.filter((item) => item.kind === option).length : items.length}</span>
              </Button>
            ))}
          </div>
        )}

        {loading === 'partial' && <p role="status" className="mt-4 text-sm text-muted-foreground">{t('historyPage.partial')}</p>}
        {scope === OUTSIDE_DEBATES && shown.length > 0 && <p className="mt-4 text-sm text-muted-foreground">{t('debate.unsortedDesc')}</p>}

        <div className="mt-4">
          {shown.length > 0 ? (
            <ul className="space-y-3">
              {shown.map((item) => (
                <HistoryRow
                  key={`${item.kind}-${item.id}`}
                  item={item}
                  onDelete={() => { setDeleteTarget(item); setDeleteFailed(false); setDeleteOpen(true); }}
                />
              ))}
            </ul>
          ) : loading === 'pending' ? (
            <div className="flex justify-center py-16"><LoadingSpinner /></div>
          ) : (
            <EmptyState
              pose="sleepy"
              icon={Clock}
              title={scope === OUTSIDE_DEBATES ? t('debate.unsortedEmpty') : t('historyPage.empty')}
              description={scope === OUTSIDE_DEBATES ? t('debate.unsortedEmptyDesc') : t('debate.noWork')}
            />
          )}
        </div>

        <Sheet open={Boolean(round)} onOpenChange={(open) => !open && setParam('round', null)}>
          <SheetContent side="right" className="flex w-full flex-col overflow-hidden p-0 sm:max-w-2xl">
            {round && (
              <>
                <SheetHeader className="border-b px-5 py-4 text-left">
                  <SheetTitle className="pr-8 wrap-break-word">{round.title}</SheetTitle>
                  <SheetDescription>{t('historyPage.crossfireRound')} · {formatEuropeanDateTime(round.createdAt)}</SheetDescription>
                </SheetHeader>
                <div className="flex-1 overflow-y-auto px-5 py-5" data-testid="saved-crossfire">
                  <SavedCrossfireView output={round.data} />
                </div>
              </>
            )}
          </SheetContent>
        </Sheet>

        <AlertDialog open={deleteOpen} onOpenChange={(open) => { if (!open && !deleting) setDeleteOpen(false); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t('historyPage.deleteTitle')}</AlertDialogTitle>
              <AlertDialogDescription>{deleteTarget && t('historyPage.deleteDesc', { title: deleteTarget.title, kind: t(`debate.kinds.${deleteTarget.kind}`) })}</AlertDialogDescription>
            </AlertDialogHeader>
            {deleteFailed && <p role="alert" className="text-sm text-destructive">{t('historyPage.deleteFailed')}</p>}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleting}>{t('common.cancel')}</AlertDialogCancel>
              <AlertDialogAction
                className={buttonVariants({ variant: 'destructive' })}
                disabled={deleting}
                onClick={(event) => {
                  event.preventDefault();
                  void confirmDelete();
                }}
              >
                {deleting && <LoadingSpinner size="sm" className="mr-2" />}
                {t('common.delete')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}
