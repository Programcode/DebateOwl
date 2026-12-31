import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, FileText, Globe, Save, Trash2 } from 'lucide-react';
import { useSessionStore, type Source } from '@/lib/stores/session-store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LoadingSpinner } from '@/components/ui/loading-spinner';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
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
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useToast } from '@/hooks/use-toast';
import { formatEuropeanDate, formatNumber } from '@/lib/date-format';
import { folderDisplayName, offlineErrorDescription, requiredSourceErrors } from '@/components/features/library/source-helpers';

type SourceDraft = Pick<Source, 'title' | 'content' | 'type' | 'origin' | 'folder' | 'isActive'>;

export function SourceDetailSheet({
  source,
  folders,
  onClose,
  onRemove,
}: {
  source: Source | null;
  folders: string[];
  onClose: () => void;
  onRemove: (source: Source) => void;
}) {
  const { t } = useTranslation();
  const updateSource = useSessionStore((state) => state.updateSource);
  const { toast } = useToast();

  const [draftErrors, setDraftErrors] = useState<{ title?: string; content?: string }>({});
  const draftTitleRef = useRef<HTMLInputElement>(null);
  const draftContentRef = useRef<HTMLTextAreaElement>(null);
  const draftLoadedFor = useRef<string | null>(null);
  // Fields the student edited in the sheet, each with an edit count. Save sends
  // only these; the others follow the stored source while the sheet is open.
  const touchedDraftFields = useRef(new Map<keyof SourceDraft, number>());
  // Counts sheet openings, so a save that lands after a reopen leaves the new edits alone.
  const draftOpening = useRef(0);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [leavingDraft, setLeavingDraft] = useState(false);
  const [sourceDraft, setSourceDraft] = useState<SourceDraft>({
    title: '',
    content: '',
    type: 'text',
    origin: '',
    folder: 'General',
    isActive: true,
  });
  const draftWordCount = useMemo(() => sourceDraft.content.trim().split(/\s+/).filter(Boolean).length, [sourceDraft.content]);

  useEffect(() => {
    // Opening a source loads every field. While it stays open, fields the
    // student has not edited follow the stored source (a rolled-back switch,
    // a research refresh), and edited ones keep what was typed, even when a
    // save fails.
    if (!source) {
      draftLoadedFor.current = null;
      touchedDraftFields.current.clear();
      return;
    }
    const stored: SourceDraft = {
      title: source.title,
      content: source.content,
      type: source.type,
      origin: source.origin || '',
      folder: source.folder || 'General',
      isActive: source.isActive,
    };
    if (draftLoadedFor.current !== source.id) {
      draftLoadedFor.current = source.id;
      draftOpening.current += 1;
      touchedDraftFields.current.clear();
      setDraftErrors({});
      setSourceDraft(stored);
      return;
    }
    const touched = touchedDraftFields.current;
    setSourceDraft((draft) => {
      const next = { ...draft };
      for (const key of Object.keys(stored) as Array<keyof SourceDraft>) {
        if (!touched.has(key)) (next as Record<string, unknown>)[key] = stored[key];
      }
      return next;
    });
  }, [source]);

  const editDraft = (patch: Partial<SourceDraft>) => {
    const touched = touchedDraftFields.current;
    for (const key of Object.keys(patch) as Array<keyof SourceDraft>) touched.set(key, (touched.get(key) ?? 0) + 1);
    setSourceDraft((draft) => ({ ...draft, ...patch }));
  };

  const closeSource = () => {
    if (touchedDraftFields.current.size > 0) setLeavingDraft(true);
    else onClose();
  };

  const handleSaveSourceDraft = async (): Promise<boolean> => {
    if (!source || isSavingDraft) return false;
    const errors = requiredSourceErrors(sourceDraft.title, sourceDraft.content, t);
    setDraftErrors(errors);
    if (errors.title || errors.content) {
      (errors.title ? draftTitleRef : draftContentRef).current?.focus();
      return false;
    }
    // Only what was edited here is written, so a change that reached this
    // source while the sheet was open (a switch, research) is not overwritten.
    const opening = draftOpening.current;
    const sent = new Map(touchedDraftFields.current);
    const patch = Object.fromEntries(Array.from(sent.keys(), (key) => [key, sourceDraft[key]])) as Partial<SourceDraft>;
    setIsSavingDraft(true);
    try {
      await updateSource(source.id, patch);
      // A field counts as saved only if it was not edited again meanwhile and
      // the sheet still shows the opening this save came from.
      if (draftOpening.current === opening) {
        const touched = touchedDraftFields.current;
        for (const [key, edits] of sent) if (touched.get(key) === edits) touched.delete(key);
      }
    } catch (error) {
      toast({
        title: t('libraryPage.saveFailed', 'Could not save this source.'),
        description: offlineErrorDescription(error, t),
        variant: 'destructive',
      });
      return false;
    } finally {
      setIsSavingDraft(false);
    }
    toast({ title: t('libraryPage.sourceUpdated', 'Source updated'), description: t('libraryPage.sourceUpdatedDesc', 'Your source changes were saved.') });
    return true;
  };

  const handleCopySource = async () => {
    if (!source) return;
    if (!navigator.clipboard?.writeText) {
      toast({ title: t('common.error', 'Error'), description: t('libraryPage.copyFailed', 'Unable to copy source.'), variant: 'destructive' });
      return;
    }
    try {
      await navigator.clipboard.writeText(`${source.title}\n\n${source.content}`);
      toast({ title: t('common.copied', 'Copied'), description: t('libraryPage.sourceCopied', 'Source copied to clipboard.') });
    } catch {
      toast({ title: t('common.error', 'Error'), description: t('libraryPage.copyFailed', 'Unable to copy source.'), variant: 'destructive' });
    }
  };

  return (
    <>
      <AlertDialog open={leavingDraft} onOpenChange={setLeavingDraft}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('libraryPage.unsavedTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{sourceDraft.title}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={onClose}>{t('libraryPage.discardChanges')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleSaveSourceDraft().then((saved) => { if (saved) onClose(); })}>
              {t('common.save', 'Save')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Sheet open={Boolean(source)} onOpenChange={(open) => !open && closeSource()}>
        <SheetContent side="right" className="flex w-full flex-col overflow-hidden p-0 sm:max-w-xl">
          {source && (
            <>
              <SheetHeader className="border-b px-5 py-4 text-left">
                <div className="flex items-start gap-3 pr-8">
                  <div className={`rounded-md p-2 ${sourceDraft.isActive ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>
                    {sourceDraft.type === 'url' ? <Globe className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <SheetTitle className="truncate">{sourceDraft.title || t('libraryPage.untitledSource', 'Untitled source')}</SheetTitle>
                    <SheetDescription className="mt-1">
                      {[folderDisplayName(sourceDraft.folder || 'General', t), formatEuropeanDate(source.createdAt), t('libraryPage.wordCount', { count: draftWordCount, formatted: formatNumber(draftWordCount) })].join(' • ')}
                    </SheetDescription>
                  </div>
                </div>
              </SheetHeader>
              <div className="flex-1 overflow-y-auto px-5 py-5">
                <div className="grid gap-4">
                  {source.metadata?.semantic && (
                    <div className="rounded-lg border bg-muted/30 px-3 py-2 text-sm">
                      <p className="font-medium">
                        {source.metadata.semantic.lastUsedInCase ? t('sourceQuality.usedInCase') : t('sourceQuality.semanticAssessment')}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {t('sourceQuality.usageExplanation', {
                          count: source.metadata.semantic.caseUseCount,
                          importance: t(`sourceQuality.levels.${source.metadata.semantic.importance}`),
                          strength: t(`sourceQuality.levels.${source.metadata.semantic.strength}`),
                        })}
                      </p>
                    </div>
                  )}
                  <div className="grid gap-2">
                    <Label htmlFor="source-detail-title">{t('libraryPage.titleLabel')}</Label>
                    <Input
                      id="source-detail-title"
                      ref={draftTitleRef}
                      value={sourceDraft.title}
                      aria-invalid={Boolean(draftErrors.title)}
                      aria-describedby={draftErrors.title ? 'source-detail-title-error' : undefined}
                      onChange={(event) => {
                        editDraft({ title: event.target.value });
                        if (draftErrors.title) setDraftErrors({ ...draftErrors, title: undefined });
                      }}
                    />
                    {draftErrors.title && <p id="source-detail-title-error" role="alert" className="text-sm text-destructive">{draftErrors.title}</p>}
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="source-detail-folder">{t('libraryPage.folder', 'Folder')}</Label>
                      <Select value={sourceDraft.folder || 'General'} onValueChange={(folder) => editDraft({ folder })}>
                        <SelectTrigger id="source-detail-folder"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {['General', ...folders.filter((f) => f !== 'General')].map((folder) => (
                            <SelectItem key={folder} value={folder}>{folderDisplayName(folder, t)}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="source-detail-type">{t('libraryPage.typeLabel', 'Type')}</Label>
                      <Select value={sourceDraft.type} onValueChange={(type) => editDraft({ type: type as Source['type'] })}>
                        <SelectTrigger id="source-detail-type"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="text">{t('libraryPage.textSource', 'Text')}</SelectItem>
                          <SelectItem value="url">{t('libraryPage.urlSource', 'URL')}</SelectItem>
                          <SelectItem value="file">{t('libraryPage.fileSource', 'File')}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="source-detail-origin">{t('libraryPage.originLabel', 'Origin')}</Label>
                    <Input
                      id="source-detail-origin"
                      value={sourceDraft.origin || ''}
                      placeholder={t('libraryPage.originPlaceholder', 'URL, file name, or citation note')}
                      onChange={(event) => editDraft({ origin: event.target.value })}
                    />
                  </div>
                  <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2">
                    <div>
                      <p className="text-sm font-medium">{t('libraryPage.useForGrounding', 'Use for AI grounding')}</p>
                      <p className="text-xs text-muted-foreground">{t('libraryPage.useForGroundingDesc', 'Inactive sources stay saved but are ignored by generation.')}</p>
                    </div>
                    <Switch
                      checked={sourceDraft.isActive}
                      onCheckedChange={(checked) => editDraft({ isActive: checked })}
                      aria-label={t('libraryPage.useForGrounding', 'Use for AI grounding')}
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="source-detail-content">{t('libraryPage.contentLabel')}</Label>
                    <Textarea
                      id="source-detail-content"
                      ref={draftContentRef}
                      className="min-h-[320px] resize-y"
                      value={sourceDraft.content}
                      aria-invalid={Boolean(draftErrors.content)}
                      aria-describedby={draftErrors.content ? 'source-detail-content-error' : undefined}
                      onChange={(event) => {
                        editDraft({ content: event.target.value });
                        if (draftErrors.content) setDraftErrors({ ...draftErrors, content: undefined });
                      }}
                    />
                    {draftErrors.content && <p id="source-detail-content-error" role="alert" className="text-sm text-destructive">{draftErrors.content}</p>}
                  </div>
                </div>
              </div>
              <SheetFooter className="gap-2 border-t px-5 py-4 sm:justify-between sm:space-x-0">
                <div className="flex gap-2">
                  <Button type="button" variant="outline" onClick={() => void handleCopySource()}>
                    <Copy className="mr-2 h-4 w-4" />
                    {t('common.copy', 'Copy')}
                  </Button>
                  <Button type="button" variant="ghost" className="text-destructive" onClick={() => onRemove(source)}>
                    <Trash2 className="mr-2 h-4 w-4" />
                    {t('common.delete', 'Delete')}
                  </Button>
                </div>
                <Button type="button" disabled={isSavingDraft} onClick={() => void handleSaveSourceDraft()}>
                  {isSavingDraft ? <LoadingSpinner size="sm" className="mr-2" /> : <Save className="mr-2 h-4 w-4" />}
                  {t('common.save', 'Save')}
                </Button>
              </SheetFooter>
            </>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
