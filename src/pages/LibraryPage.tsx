import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Database, FolderPlus, Plus, Search, ShieldAlert, ShieldCheck, Trash2, X } from 'lucide-react';
import { useSessionStore, type Source } from '@/lib/stores/session-store';
import { useCurrentDebate, useDebateStore } from '@/lib/stores/debate-store';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { OwlLoader } from '@/components/ui/loading-spinner';
import { EmptyState } from '@/components/ui/empty-state';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useToast } from '@/hooks/use-toast';
import { browserIsOffline, isBrowserNetworkFailure } from '@/lib/ai/client';
import { AddSourceCard } from '@/components/features/library/AddSourceCard';
import { FolderActionsBar } from '@/components/features/library/FolderActionsBar';
import { SourceDetailSheet } from '@/components/features/library/SourceDetailSheet';
import { SourceRow } from '@/components/features/library/SourceRow';
import {
  folderDisplayName,
  saveSourceErrorToast,
  sortLibrarySources,
  type LibrarySortBy,
} from '@/components/features/library/source-helpers';

export default function LibraryPage() {
  const { t } = useTranslation();
  const {
    sourceLibrary: allSources,
    sourceFolders,
    addSource,
    createSourceFolder,
    removeSource,
    toggleSource,
    clearLibrary,
    serverHydration,
  } = useSessionStore();
  const { toast } = useToast();
  // The Library shows only the Current Debate's sources; switching debates switches the Library.
  const currentDebate = useCurrentDebate();
  const openDebateDialog = useDebateStore((state) => state.openDialog);
  const sourceLibrary = currentDebate ? allSources.filter((source) => source.debateId === currentDebate.id) : [];

  const [isAdding, setIsAdding] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [selectedFolder, setSelectedFolder] = useState('all');
  const [defaultAddFolder, setDefaultAddFolder] = useState('General');
  const [searchQuery, setSearchQuery] = useState('');
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [sortBy, setSortBy] = useState<LibrarySortBy>('smart');
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);

  const activeSourceCount = sourceLibrary.filter((source) => source.isActive).length;
  // Until the server list arrives, an empty Library may just not be loaded yet.
  const firstLoadPending = serverHydration === 'pending' && sourceLibrary.length === 0;
  const hasActiveSources = activeSourceCount > 0;

  // Folder names are account-wide; hide the ones only other debates use, but keep new empty ones.
  const otherDebateFolders = new Set(allSources.filter((source) => source.debateId !== currentDebate?.id).map((source) => source.folder || 'General'));
  const thisDebateFolders = sourceLibrary.map((s) => s.folder || 'General').filter(Boolean);
  const folders = Array.from(new Set([
    ...(sourceFolders || ['General']).filter((folder) => folder === 'General' || !otherDebateFolders.has(folder) || thisDebateFolders.includes(folder)),
    ...thisDebateFolders,
  ])).sort();
  const folderKey = folders.join('\n');
  useEffect(() => {
    // A folder picked in another debate may not exist here.
    if (selectedFolder !== 'all' && !folderKey.split('\n').includes(selectedFolder)) setSelectedFolder('all');
  }, [folderKey, selectedFolder]);

  const query = searchQuery.trim().toLowerCase();
  const visibleSources = sortLibrarySources(
    sourceLibrary.filter((source) => {
      if (selectedFolder !== 'all' && (source.folder || 'General') !== selectedFolder) return false;
      if (!query) return true;
      return [source.title, source.content, source.origin || '', source.folder || 'General'].some((value) => value.toLowerCase().includes(query));
    }),
    sortBy,
  );
  const selectedSource = selectedSourceId ? sourceLibrary.find((source) => source.id === selectedSourceId) || null : null;

  // Turning a source on or off changes what grounds the AI, so a change that
  // does not reach the server must never look saved.
  const handleToggleSource = (id: string) => {
    if (browserIsOffline()) {
      toast({
        title: t('libraryPage.offlineTitle', 'Change not saved'),
        description: t('libraryPage.offlineNotSaved', 'You are offline. Reconnect and try again.'),
        variant: 'destructive',
      });
      return;
    }
    void toggleSource(id).catch((error: unknown) => {
      toast({
        title: t('libraryPage.toggleFailed', 'Could not change this source'),
        description: isBrowserNetworkFailure(error)
          ? t('libraryPage.offlineNotSaved', 'You are offline. Reconnect and try again.')
          : t('libraryPage.toggleFailedDesc', 'It is back to how it was. Try again.'),
        variant: 'destructive',
      });
    });
  };

  const handleClearLibrary = async () => {
    if (isClearing) return;
    setIsClearing(true);
    try {
      await Promise.resolve(clearLibrary());
      toast({ title: t('common.deleted', 'Deleted'), description: t('libraryPage.clearSuccess', 'Library cleared.') });
    } catch (error) {
      console.error('Failed to clear library:', error);
      toast({ title: t('common.error'), description: t('libraryPage.clearFailed'), variant: 'destructive' });
    } finally {
      setIsClearing(false);
    }
  };

  const handleCreateFolder = async () => {
    const folder = newFolderName.trim();
    if (!folder || isCreatingFolder) return;
    setIsCreatingFolder(true);
    try {
      // The folder opens only once it exists; selecting it earlier falls back to all sources.
      await createSourceFolder(folder);
    } catch (error) {
      toast(saveSourceErrorToast(error, t, t('libraryPage.folderCreateFailed', 'Could not create this folder')));
      return;
    } finally {
      setIsCreatingFolder(false);
    }
    setDefaultAddFolder(folder);
    setSelectedFolder(folder);
    setNewFolderName('');
    setNewFolderOpen(false);
  };

  // A source can be put back exactly, so deleting acts at once and offers Undo instead of asking first.
  const handleRemoveSource = (source: Source) => {
    if (selectedSourceId === source.id) setSelectedSourceId(null);
    void Promise.resolve(removeSource(source.id)).then(() => {
      toast({
        title: t('libraryPage.sourceDeletedTitle', { title: source.title, defaultValue: 'Deleted {{title}}' }),
        action: {
          label: t('common.undo', 'Undo'),
          onClick: () => {
            void addSource({
              id: source.id,
              createdAt: source.createdAt,
              title: source.title,
              content: source.content,
              type: source.type,
              origin: source.origin,
              folder: source.folder,
              isActive: source.isActive,
              metadata: source.metadata,
              debateId: source.debateId ?? null,
            }).catch(() => toast({ title: t('libraryPage.restoreFailed', 'Could not restore the source'), variant: 'destructive' }));
          },
        },
      });
    }).catch(() => {
      toast({ title: t('common.error', 'Error'), description: t('libraryPage.deleteFailed', 'Could not delete the source.'), variant: 'destructive' });
    });
  };

  // Rows need callbacks that keep their identity, while the handlers read this render's state.
  const rowHandlers = useRef({ remove: handleRemoveSource, toggle: handleToggleSource });
  useEffect(() => {
    rowHandlers.current = { remove: handleRemoveSource, toggle: handleToggleSource };
  });
  const removeRow = useCallback((source: Source) => rowHandlers.current.remove(source), []);
  const toggleRow = useCallback((id: string) => rowHandlers.current.toggle(id), []);
  const openRow = useCallback((source: Source) => setSelectedSourceId(source.id), []);

  return (
    <div className="container py-8 px-4">
      <div className="max-w-6xl mx-auto">
        <PageHeader
          title={t('libraryPage.title')}
          meta={currentDebate ? (
            <>
              <p data-testid="library-debate">
                {t('debate.librarySources', 'Sources for')}{' '}
                <span className="wrap-break-word font-medium text-foreground">{currentDebate.motion}</span>{' '}
                <Button variant="link" size="sm" className="h-auto p-0" onClick={() => openDebateDialog('switch')}>{t('debate.change', 'Change')}</Button>
              </p>
              <p className="mt-1">
                {t('libraryPage.summary', {
                  sources: t('libraryPage.sourceCount', { count: sourceLibrary.length }),
                  active: t('libraryPage.activeCount', { count: activeSourceCount }),
                  folders: t('libraryPage.folderCount', { count: folders.length }),
                })}
              </p>
            </>
          ) : (
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-3" data-testid="library-debate">
              <span>{t('debate.libraryNeedsDebate', 'Select or create a debate before adding or importing sources.')}</span>
              <Button size="sm" onClick={() => openDebateDialog('create')}>{t('debate.startDebate', 'Start debate')}</Button>
              <Button size="sm" variant="outline" onClick={() => openDebateDialog('switch')}>{t('debate.switch', 'Switch debate')}</Button>
            </div>
          )}
          actions={(
            <>
              <Button variant="outline" size="sm" disabled={!currentDebate} onClick={() => setIsAdding(!isAdding)}>
                <Plus className="h-4 w-4 mr-1" /> {isAdding ? t('libraryPage.cancel') : t('libraryPage.addSource')}
              </Button>
              <Popover open={newFolderOpen} onOpenChange={setNewFolderOpen}>
                <PopoverTrigger asChild>
                  <Button type="button" variant="outline" size="sm" disabled={!currentDebate} aria-label={t('libraryPage.newFolder', 'New folder')}>
                    <FolderPlus className="h-4 w-4 mr-1" />
                    {t('libraryPage.newFolder', 'New folder')}
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-72">
                  <div className="space-y-2">
                    <Label htmlFor="new-folder-input" className="text-sm">{t('libraryPage.newFolder', 'New folder')}</Label>
                    <div className="flex gap-2">
                      <Input
                        id="new-folder-input"
                        autoFocus
                        placeholder={t('libraryPage.newFolderPlaceholder', 'Folder name...')}
                        value={newFolderName}
                        onChange={(e) => setNewFolderName(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') void handleCreateFolder(); }}
                      />
                      <Button
                        type="button"
                        size="icon"
                        onClick={() => void handleCreateFolder()}
                        disabled={!newFolderName.trim() || isCreatingFolder}
                        aria-label={t('libraryPage.createFolder', 'Create folder')}
                      >
                        <Check className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </PopoverContent>
              </Popover>
              <Select value={sortBy} onValueChange={(value) => setSortBy(value as LibrarySortBy)}>
                <SelectTrigger className="h-9 w-[180px]" aria-label={t('libraryPage.sortBy', 'Sort by')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="smart">{t('libraryPage.sortSmart', 'Smart')}</SelectItem>
                  <SelectItem value="mostUsed">{t('libraryPage.sortMostUsed', 'Most used')}</SelectItem>
                  <SelectItem value="importance">{t('libraryPage.sortImportance', 'Importance')}</SelectItem>
                  <SelectItem value="strength">{t('libraryPage.sortStrength', 'Evidence strength')}</SelectItem>
                  <SelectItem value="newest">{t('libraryPage.sortNewest', 'Date added (newest)')}</SelectItem>
                  <SelectItem value="oldest">{t('libraryPage.sortOldest', 'Date added (oldest)')}</SelectItem>
                  <SelectItem value="title">{t('libraryPage.sortTitle', 'Name (A–Z)')}</SelectItem>
                  <SelectItem value="folder">{t('libraryPage.sortFolder', 'Folder')}</SelectItem>
                </SelectContent>
              </Select>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="ghost" size="sm" className="text-destructive" disabled={isClearing || sourceLibrary.length === 0}>
                    <Trash2 className="h-4 w-4 mr-2" /> {isClearing ? t('libraryPage.clearing') : t('libraryPage.clearAll')}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t('libraryPage.clearAll')}</AlertDialogTitle>
                    <AlertDialogDescription>{t('libraryPage.clearConfirm')}</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t('common.cancel', 'Cancel')}</AlertDialogCancel>
                    <AlertDialogAction className={buttonVariants({ variant: 'destructive' })} onClick={() => void handleClearLibrary()}>
                      {t('libraryPage.clearAll')}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </>
          )}
        />

        {isAdding && currentDebate && (
          <AddSourceCard
            debateId={currentDebate.id}
            folders={folders}
            sourceLibrary={sourceLibrary}
            defaultFolder={defaultAddFolder}
            onAdded={() => setIsAdding(false)}
          />
        )}

        <div className="grid grid-cols-1 gap-6">
          <Card>
            <CardHeader className="space-y-4">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div><CardTitle>{t('libraryPage.yourKBTitle')}</CardTitle></div>
                <div className="flex items-center gap-2">
                  {!firstLoadPending && (
                    <Badge variant="secondary" className="bg-primary/10 text-primary border-primary/20">
                      <Database className="h-3 w-3 mr-1" />
                      {t('libraryPage.sourceCount', { count: visibleSources.length })}
                    </Badge>
                  )}
                </div>
              </div>
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    className="pl-9 pr-9"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder={t('libraryPage.searchSources', 'Search sources')}
                    aria-label={t('libraryPage.searchSources', 'Search sources')}
                  />
                  {searchQuery && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2"
                      onClick={() => setSearchQuery('')}
                      aria-label={t('common.clear', 'Clear')}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1 pb-1 lg:flex-nowrap lg:overflow-x-auto" role="group" aria-label={t('libraryPage.folder', 'Folder')}>
                  {['all', ...folders].map((folder) => (
                    <Button
                      key={folder}
                      type="button"
                      variant={selectedFolder === folder ? 'default' : 'outline'}
                      size="sm"
                      aria-pressed={selectedFolder === folder}
                      className="max-w-full shrink-0 truncate"
                      onClick={() => setSelectedFolder(folder)}
                    >
                      {folder === 'all' ? t('libraryPage.allFolders', 'All folders') : folderDisplayName(folder, t)}
                    </Button>
                  ))}
                </div>
              </div>
              <FolderActionsBar selectedFolder={selectedFolder} folders={folders} onSelectFolder={setSelectedFolder} />
            </CardHeader>
            <CardContent className="px-3 sm:px-6">
              {firstLoadPending ? (
                <OwlLoader className="py-10" size={88} message={t('libraryPage.loadingSources', 'Loading sources…')} />
              ) : sourceLibrary.length === 0 ? (
                <EmptyState icon={Database} pose="reading" headingLevel="h3" title={t('libraryPage.emptyTitle')} description={t('libraryPage.emptyDesc')} />
              ) : visibleSources.length === 0 ? (
                <EmptyState icon={Search} pose="surprised" headingLevel="h3" title={t('libraryPage.noMatchingSources', 'No matching sources')} description={t('libraryPage.noMatchingSourcesDesc', 'Try a different search or folder.')} />
              ) : (
                // Phones scroll the page; only wide screens get a bounded inner list.
                <div className="lg:max-h-[600px] lg:overflow-y-auto lg:pr-1">
                  {visibleSources.map((source) => (
                    <SourceRow key={source.id} source={source} onRemove={removeRow} onToggle={toggleRow} onOpen={openRow} />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="bg-muted/50 border-dashed">
            <CardContent className="p-6 flex items-center gap-4">
              <div className={hasActiveSources ? 'bg-primary/10 p-3 rounded-full' : 'bg-muted p-3 rounded-full'}>
                {hasActiveSources
                  ? <ShieldCheck className="h-6 w-6 text-primary" />
                  : <ShieldAlert className="h-6 w-6 text-muted-foreground" />}
              </div>
              <div>
                <h4 className="font-semibold">{hasActiveSources ? t('libraryPage.groundingActive') : t('libraryPage.groundingDisabled')}</h4>
                <p className="text-sm text-muted-foreground">{hasActiveSources ? t('libraryPage.groundingActiveDesc') : t('libraryPage.groundingDisabledDesc')}</p>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <SourceDetailSheet source={selectedSource} folders={folders} onClose={() => setSelectedSourceId(null)} onRemove={handleRemoveSource} />
    </div>
  );
}
