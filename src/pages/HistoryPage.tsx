import { useEffect, useState } from 'react';
import { LoadingSpinner } from '@/components/ui/loading-spinner';
import { useTranslation } from 'react-i18next';
import { useSessionStore } from '@/lib/stores/session-store';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button, buttonVariants } from '@/components/ui/button';
import { Trash2, Eye, MessageCircle, FileText, Zap, Brain, BookOpen, Dumbbell, Flame } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { formatEuropeanDateTime } from '@/lib/date-format';
import { useToast } from '@/hooks/use-toast';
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
import { EmptyState } from '@/components/ui/empty-state';
import { useSparringStore } from '@/lib/stores/sparring-store';
import { useDebateStore } from '@/lib/stores/debate-store';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { UnsortedWork } from '@/components/features/debate/UnsortedWork';
import { PageHeader } from '@/components/layout/PageHeader';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { parseSavedCrossfire, SavedCrossfireView } from '@/components/features/crossfire/SavedCrossfireView';
import { cn } from '@/lib/utils';

/** History scope value for work that belongs to no debate. */
const OUTSIDE_DEBATES = 'outside';

const HISTORY_TABS = ['cases', 'chats', 'attacks', 'brainstorms', 'factoids', 'sparring', 'crossfire'] as const;
type HistoryTab = (typeof HISTORY_TABS)[number];
const isHistoryTab = (value: string | null): value is HistoryTab => HISTORY_TABS.includes(value as HistoryTab);

// Lists scroll with the page on phones; wide screens get a bounded inner list.
const LIST_CLASS = 'space-y-4 lg:max-h-[500px] lg:overflow-y-auto lg:pr-4';
// Seven tabs never wrap unevenly. Below lg they are one row that scrolls sideways, the last tab
// fading out to show there is more; Hungarian labels don't fit seven across an iPad. From lg they
// share the width equally, icon above label. Every touch screen, iPads included, gets 44px targets.
const TAB_LIST_CLASS = cn(
  'h-auto w-full justify-start overflow-x-auto snap-x scroll-px-4 pr-8 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
  '[mask-image:linear-gradient(to_right,#000_calc(100%-2.5rem),transparent)]',
  'lg:grid lg:grid-cols-7 lg:overflow-visible lg:pr-1 lg:[mask-image:none]',
);
const TAB_CLASS = 'min-h-11 shrink-0 snap-start gap-2 pointer-fine:min-h-0 lg:min-w-0 lg:flex-col lg:gap-1 lg:whitespace-normal lg:px-2 lg:py-2 lg:text-balance';

export default function HistoryPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const store = useSessionStore();
  const debates = useDebateStore((state) => state.debates);
  const currentDebateId = useDebateStore((state) => state.currentDebateId);
  // History defaults to the Current Debate; other debates and one-off work stay reachable.
  const [scopeChoice, setScopeChoice] = useState<string | null>(null);
  const scope = scopeChoice && (scopeChoice === OUTSIDE_DEBATES || debates.some((debate) => debate.id === scopeChoice))
    ? scopeChoice
    : currentDebateId ?? OUTSIDE_DEBATES;
  const inScope = <T extends { debateId?: string | null }>(items: T[]) => items.filter((item) => item.debateId === scope);
  const savedCases = inScope(store.savedCases);
  const savedChats = inScope(store.savedChats);
  const savedAttacks = inScope(store.savedAttacks);
  const savedBrainstorms = inScope(store.savedBrainstorms);
  const savedFactoids = inScope(store.savedFactoids);
  const savedCrossfires = inScope(store.savedCrossfires);
  const sparringSessions = inScope(useSparringStore((state) => state.savedSessions));
  const hydrateSparringSessions = useSparringStore((state) => state.hydrateSavedSessions);
  const loadSparringSession = useSparringStore((state) => state.loadSavedSession);
  const deleteSparringSession = useSparringStore((state) => state.deleteSavedSession);
  const { toast } = useToast();
  // The open tab lives in the URL, so Back from a loaded item returns to it.
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const tab: HistoryTab = isHistoryTab(tabParam) ? tabParam : 'cases';
  const setTab = (value: string) => {
    if (!isHistoryTab(value)) return;
    setSearchParams((params) => {
      params.set('tab', value);
      return params;
    }, { replace: true });
  };
  const [openCrossfireId, setOpenCrossfireId] = useState<string | null>(null);
  // The target stays set while the dialog fades out, so its text does not change on the way.
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'case' | 'sparring' | 'crossfire'; id: string } | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const openCrossfire = openCrossfireId ? store.savedCrossfires.find((item) => item.id === openCrossfireId) ?? null : null;

  useEffect(() => {
    void hydrateSparringSessions();
  }, [hydrateSparringSessions]);

  const openIn = (route: string, load: (id: string) => void) => (id: string) => {
    load(id);
    navigate(route);
  };
  const openCase = openIn('/app/generate', store.loadSavedCase);
  const openChat = openIn('/app/ask', store.loadSavedChat);
  const openSparring = openIn('/app/sparring', loadSparringSession);

  // Saved results with nothing but a title and a date to show.
  const simpleTabs = [
    {
      value: 'attacks',
      icon: Zap,
      items: savedAttacks,
      title: t('historyPage.attacksTitle'),
      emptyTitle: t('historyPage.emptyAttacks'),
      emptyDescription: t('historyPage.emptyAttacksDesc', 'Saved attack analyses will appear here.'),
      emptyAction: t('historyPage.attackCase', 'Attack a case'),
      route: '/app/attack',
      load: store.loadSavedAttack,
    },
    {
      value: 'brainstorms',
      icon: Brain,
      items: savedBrainstorms,
      title: t('historyPage.brainstormsTitle'),
      emptyTitle: t('historyPage.emptyBrainstorms'),
      emptyDescription: t('historyPage.emptyBrainstormsDesc', 'Saved ideation sessions will appear here.'),
      emptyAction: t('historyPage.brainstormIdeas', 'Brainstorm ideas'),
      route: '/app/brainstorm',
      load: store.loadSavedBrainstorm,
    },
    {
      value: 'factoids',
      icon: BookOpen,
      items: savedFactoids,
      title: t('historyPage.factoidsTitle'),
      emptyTitle: t('historyPage.emptyFactoids'),
      emptyDescription: t('historyPage.emptyFactoidsDesc', 'Saved evidence research will appear here.'),
      emptyAction: t('historyPage.findEvidence', 'Find evidence'),
      route: '/app/factoids',
      load: store.loadSavedFactoids,
    },
  ];

  const deleteTexts = {
    case: {
      title: t('historyPage.deleteCaseTitle', 'Delete saved case?'),
      description: t('historyPage.deleteCaseDesc', 'This removes the saved case from your history.'),
      done: t('historyPage.caseDeleted', 'Saved case deleted.'),
      failed: t('historyPage.deleteFailed', 'Could not delete saved case.'),
    },
    sparring: {
      title: t('historyPage.deleteSparringTitle'),
      description: t('historyPage.deleteSparringDesc'),
      done: t('historyPage.sparringDeleted'),
      failed: t('historyPage.sparringDeleteFailed'),
    },
    crossfire: {
      title: t('historyPage.deleteCrossfireTitle', 'Delete Crossfire round?'),
      description: t('historyPage.deleteCrossfireDesc', 'This removes the transcript and debrief from your history.'),
      done: t('historyPage.crossfireDeleted', 'Crossfire round deleted.'),
      failed: t('historyPage.crossfireDeleteFailed', 'Could not delete the Crossfire round.'),
    },
  };
  const deleteText = deleteTarget && deleteTexts[deleteTarget.kind];

  const askToDelete = (kind: keyof typeof deleteTexts, id: string) => {
    setDeleteTarget({ kind, id });
    setDeleteFailed(false);
    setDeleteOpen(true);
  };

  // The dialog stays open while the delete runs and closes only once it lands.
  const confirmDelete = () => {
    if (!deleteTarget || deleting) return;
    const { kind, id } = deleteTarget;
    setDeleting(true);
    setDeleteFailed(false);
    const request = kind === 'case' ? store.deleteSavedCase(id)
      : kind === 'sparring' ? deleteSparringSession(id)
        : store.deleteRecordedResult('crossfire', id);
    request
      .then(() => {
        setDeleteOpen(false);
        toast({ title: t('common.deleted', 'Deleted'), description: deleteTexts[kind].done });
      })
      .catch(() => setDeleteFailed(true))
      .finally(() => setDeleting(false));
  };

  return (
    <div className="container py-8 px-4">
      <div className="max-w-5xl mx-auto">
        <div className="mb-8 space-y-4">
          <PageHeader className="mb-0" title={t('historyPage.title')} />
          <Select value={scope} onValueChange={setScopeChoice}>
            <SelectTrigger className="w-full sm:max-w-xl" aria-label={t('debate.historyScope', 'Show work from')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {debates.map((debate) => (
                <SelectItem key={debate.id} value={debate.id}>
                  {debate.id === currentDebateId ? `${t('nav.currentDebate', 'Current debate')}: ` : ''}{debate.motion}
                </SelectItem>
              ))}
              <SelectItem value={OUTSIDE_DEBATES}>{t('debate.outsideDebates', 'One-off and unsorted work')}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {scope === OUTSIDE_DEBATES ? <UnsortedWork /> : (
        <Tabs value={tab} onValueChange={setTab} className="space-y-6">
          <TabsList className={TAB_LIST_CLASS}>
            <TabsTrigger value="cases" className={TAB_CLASS}><FileText className="h-4 w-4" /> {t('historyPage.tabCases')}</TabsTrigger>
            <TabsTrigger value="chats" className={TAB_CLASS}><MessageCircle className="h-4 w-4" /> {t('historyPage.tabChats')}</TabsTrigger>
            <TabsTrigger value="attacks" className={TAB_CLASS}><Zap className="h-4 w-4" /> {t('historyPage.tabAttacks')}</TabsTrigger>
            <TabsTrigger value="brainstorms" className={TAB_CLASS}><Brain className="h-4 w-4" /> {t('historyPage.tabBrainstorms')}</TabsTrigger>
            <TabsTrigger value="factoids" className={TAB_CLASS}><BookOpen className="h-4 w-4" /> {t('historyPage.tabFactoids')}</TabsTrigger>
            <TabsTrigger value="sparring" className={TAB_CLASS}><Dumbbell className="h-4 w-4" /> {t('historyPage.tabSparring')}</TabsTrigger>
            <TabsTrigger value="crossfire" className={TAB_CLASS}><Flame className="h-4 w-4" /> {t('historyPage.tabCrossfire', 'Crossfire')}</TabsTrigger>
          </TabsList>

          <TabsContent value="cases">
            <Card>
              <CardHeader>
                <CardTitle>{t('historyPage.casesTitle')}</CardTitle>
              </CardHeader>
              <CardContent>
                {savedCases.length === 0 ? (
                  <EmptyState pose="sleepy" icon={FileText} title={t('historyPage.emptyCases')} description={t('historyPage.emptyCasesDesc', 'Generated cases you save will appear here.')} actionLabel={t('historyPage.createCase', 'Create a case')} onAction={() => navigate('/app/generate')} />
                ) : (
                  <div>
                    <div className={LIST_CLASS}>
                      {savedCases.map((item) => (
                        <div key={item.id} className="flex flex-col gap-3 p-4 border rounded-lg bg-card hover:bg-accent/5 transition-colors sm:flex-row sm:items-center sm:justify-between">
                          <div className="min-w-0 space-y-1">
                            <h4 className="wrap-break-word font-semibold">{item.title}</h4>
                            <div className="flex gap-2 text-xs text-muted-foreground">
                              <Badge variant="outline">{item.data.metadata?.side ? t(`debate.side.${item.data.metadata.side}`, item.data.metadata.side.toUpperCase()) : t('common.notAvailable')}</Badge>
                              <span>{formatEuropeanDateTime(item.createdAt)}</span>
                            </div>
                          </div>
                          <div className="flex gap-2">
                            <Button variant="outline" size="sm" onClick={() => openCase(item.id)}>
                              <Eye className="h-4 w-4 mr-2" /> {t('historyPage.load')}
                            </Button>
                            <Button variant="ghost" size="icon" className="text-destructive" onClick={() => askToDelete('case', item.id)} aria-label={t('historyPage.deleteCaseLabel', { title: item.title })}>
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="chats">
            <Card>
              <CardHeader>
                <CardTitle>{t('historyPage.chatsTitle')}</CardTitle>
              </CardHeader>
              <CardContent>
                {savedChats.length === 0 ? (
                  <EmptyState pose="sleepy" icon={MessageCircle} title={t('historyPage.emptyChats')} description={t('historyPage.emptyChatsDesc', 'Saved coaching chats will appear here.')} actionLabel={t('historyPage.startChat', 'Start a chat')} onAction={() => navigate('/app/ask')} />
                ) : (
                  <div className="space-y-4">
                    {savedChats.map((item) => (
                      <div key={item.id} className="flex flex-col gap-3 p-4 border rounded-lg bg-card hover:bg-accent/5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 space-y-1">
                          <h4 className="wrap-break-word font-semibold">{item.title}</h4>
                          <p className="text-xs text-muted-foreground">{t('askChat.messageCount', { count: item.data.length })} • {formatEuropeanDateTime(item.createdAt)}</p>
                        </div>
                        <Button variant="outline" size="sm" onClick={() => openChat(item.id)}>
                          <Eye className="h-4 w-4 mr-2" /> {t('historyPage.resume')}
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {simpleTabs.map((section) => (
            <TabsContent key={section.value} value={section.value}>
              <Card>
                <CardHeader>
                  <CardTitle>{section.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  {section.items.length === 0 ? (
                    <EmptyState pose="sleepy" icon={section.icon} title={section.emptyTitle} description={section.emptyDescription} actionLabel={section.emptyAction} onAction={() => navigate(section.route)} />
                  ) : (
                    <div className={LIST_CLASS}>
                      {section.items.map((item) => (
                        <div key={item.id} className="flex flex-col gap-3 p-4 border rounded-lg bg-card hover:bg-accent/5 transition-colors sm:flex-row sm:items-center sm:justify-between">
                          <div className="min-w-0 space-y-1">
                            <h4 className="wrap-break-word font-semibold">{item.title}</h4>
                            <p className="text-xs text-muted-foreground">{formatEuropeanDateTime(item.createdAt)}</p>
                          </div>
                          <Button variant="outline" size="sm" onClick={() => openIn(section.route, section.load)(item.id)}>
                            <Eye className="h-4 w-4 mr-2" /> {t('historyPage.load')}
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          ))}
          <TabsContent value="sparring">
            <Card>
              <CardHeader>
                <CardTitle>{t('historyPage.sparringTitle')}</CardTitle>
              </CardHeader>
              <CardContent>
                {sparringSessions.length === 0 ? (
                  <EmptyState
                    pose="sleepy"
                    icon={Dumbbell}
                    title={t('historyPage.emptySparring')}
                    description={t('historyPage.emptySparringDesc')}
                    actionLabel={t('historyPage.startSparring')}
                    onAction={() => navigate('/app/sparring')}
                  />
                ) : (
                  <div>
                    <div className={LIST_CLASS}>
                      {sparringSessions.map((session) => (
                        <div key={session.id} className="flex items-center justify-between gap-4 rounded-lg border bg-card p-4 transition-colors hover:bg-accent/5">
                          <div className="min-w-0 space-y-1">
                            <h4 className="truncate font-semibold">{session.motion}</h4>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              <Badge variant="outline">{t(`sparring.format.${session.format}`, session.format.toUpperCase())}</Badge>
                              <Badge variant="outline">{session.userSide === 'pro' ? t('export.proposition') : t('export.opposition')}</Badge>
                              {session.scorecard && <span>{t('historyPage.score', { user: session.scorecard.userScore, ai: session.scorecard.aiScore })}</span>}
                              <span>{formatEuropeanDateTime(session.updatedAt)}</span>
                            </div>
                          </div>
                          <div className="flex shrink-0 gap-2">
                            <Button variant="outline" size="sm" onClick={() => openSparring(session.id)}>
                              <Eye className="mr-2 h-4 w-4" /> {t('historyPage.load')}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="text-destructive"
                              onClick={() => askToDelete('sparring', session.id)}
                              aria-label={t('historyPage.deleteSparringAria', { motion: session.motion })}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
          <TabsContent value="crossfire">
            <Card>
              <CardHeader>
                <CardTitle>{t('historyPage.crossfireTitle', 'Crossfire rounds')}</CardTitle>
              </CardHeader>
              <CardContent>
                {savedCrossfires.length === 0 ? (
                  <EmptyState
                    pose="sleepy"
                    icon={Flame}
                    title={t('historyPage.emptyCrossfire', 'No Crossfire rounds yet')}
                    description={t('historyPage.emptyCrossfireDesc', 'Finish a Crossfire round to review its transcript and debrief here.')}
                    actionLabel={t('historyPage.startCrossfire', 'Start crossfire')}
                    onAction={() => navigate('/app/crossfire')}
                  />
                ) : (
                  <div className={LIST_CLASS}>
                    {savedCrossfires.map((item) => {
                      const turns = parseSavedCrossfire(item.data)?.turns.length;
                      return (
                        <div key={item.id} data-testid="history-crossfire-row" className="flex items-center justify-between gap-4 rounded-lg border bg-card p-4 transition-colors hover:bg-accent/5">
                          <div className="min-w-0 space-y-1">
                            <h4 className="line-clamp-2 wrap-break-word font-semibold">{item.title}</h4>
                            <p className="text-xs text-muted-foreground">
                              {turns !== undefined && <>{t('historyPage.crossfireTurns', { count: turns })} • </>}
                              {formatEuropeanDateTime(item.createdAt)}
                            </p>
                          </div>
                          <div className="flex shrink-0 gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              className="pointer-coarse:h-11"
                              onClick={() => setOpenCrossfireId(item.id)}
                              aria-label={t('historyPage.openCrossfireAria', { title: item.title, defaultValue: 'Open Crossfire round: {{title}}' })}
                            >
                              <Eye className="mr-2 h-4 w-4" /> {t('historyPage.open', 'Open')}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="text-destructive pointer-coarse:h-11 pointer-coarse:w-11"
                              onClick={() => askToDelete('crossfire', item.id)}
                              aria-label={t('historyPage.deleteCrossfireAria', { title: item.title, defaultValue: 'Delete Crossfire round: {{title}}' })}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
        )}
        <Sheet open={Boolean(openCrossfire)} onOpenChange={(open) => !open && setOpenCrossfireId(null)}>
          <SheetContent side="right" className="flex w-full flex-col overflow-hidden p-0 sm:max-w-2xl">
            {openCrossfire && (
              <>
                <SheetHeader className="border-b px-5 py-4 text-left">
                  <SheetTitle className="pr-8 wrap-break-word">{openCrossfire.title}</SheetTitle>
                  <SheetDescription>{t('historyPage.crossfireRound', 'Crossfire round')} • {formatEuropeanDateTime(openCrossfire.createdAt)}</SheetDescription>
                </SheetHeader>
                <div className="flex-1 overflow-y-auto px-5 py-5" data-testid="saved-crossfire">
                  <SavedCrossfireView output={openCrossfire.data} />
                </div>
              </>
            )}
          </SheetContent>
        </Sheet>
        <AlertDialog open={deleteOpen} onOpenChange={(open) => { if (!open && !deleting) setDeleteOpen(false); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{deleteText?.title}</AlertDialogTitle>
              <AlertDialogDescription>{deleteText?.description}</AlertDialogDescription>
            </AlertDialogHeader>
            {deleteFailed && <p role="alert" className="text-sm text-destructive">{deleteText?.failed}</p>}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleting}>{t('common.cancel', 'Cancel')}</AlertDialogCancel>
              <AlertDialogAction
                className={buttonVariants({ variant: 'destructive' })}
                disabled={deleting}
                onClick={(event) => {
                  event.preventDefault();
                  confirmDelete();
                }}
              >
                {deleting && <LoadingSpinner size="sm" className="mr-2" />}
                {t('common.delete', 'Delete')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}
