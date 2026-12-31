import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link2, Sparkles, Upload } from 'lucide-react';
import { DuplicateSourceError, useSessionStore, type Source } from '@/lib/stores/session-store';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { LoadingSpinner } from '@/components/ui/loading-spinner';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { formatNumber } from '@/lib/date-format';
import { importSourceFromUrl, SourceUrlImportError } from '@/lib/source-import';
import { importSourceFile, SourceFileImportError } from '@/lib/source-file-import';
import { findSavedPage } from '@/lib/source-url';
import { validateUrl } from '@/lib/validation/url';
import { folderDisplayName, requiredSourceErrors, saveSourceErrorToast } from '@/components/features/library/source-helpers';

interface ImportPreview {
  title: string;
  content: string;
  type: Source['type'];
  origin: string;
  wordCount?: number;
  domain?: string;
  excerpt?: string;
  fileType?: string;
  warnings?: string[];
}

export function AddSourceCard({
  debateId,
  folders,
  sourceLibrary,
  defaultFolder,
  onAdded,
}: {
  debateId: string;
  folders: string[];
  sourceLibrary: Source[];
  defaultFolder: string;
  onAdded: () => void;
}) {
  const { t } = useTranslation();
  const addSource = useSessionStore((state) => state.addSource);
  const { toast } = useToast();

  const [isSavingSource, setIsSavingSource] = useState(false);
  const [isImportingFile, setIsImportingFile] = useState(false);
  const [isImportingUrl, setIsImportingUrl] = useState(false);
  const [importUrl, setImportUrl] = useState('');
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [addErrors, setAddErrors] = useState<{ title?: string; content?: string }>({});
  const addTitleRef = useRef<HTMLInputElement>(null);
  const addContentRef = useRef<HTMLTextAreaElement>(null);
  const [newSource, setNewSource] = useState({
    title: '',
    content: '',
    type: 'text' as Source['type'],
    origin: '',
    folder: defaultFolder,
  });

  useEffect(() => {
    setNewSource((source) => ({ ...source, folder: defaultFolder }));
  }, [defaultFolder]);

  const saveSource = async (payload: Pick<Source, 'title' | 'content' | 'type' | 'origin' | 'folder'>, toastTitle: string): Promise<boolean> => {
    setIsSavingSource(true);
    try {
      await addSource({ ...payload, debateId });
    } catch (error) {
      toast(saveSourceErrorToast(error, t));
      return false;
    } finally {
      setIsSavingSource(false);
    }
    toast({ title: t('libraryPage.sourceSaved', { title: toastTitle, defaultValue: 'Saved {{title}} to the Library' }) });
    return true;
  };

  const handleAdd = async () => {
    if (isSavingSource) return;
    const errors = requiredSourceErrors(newSource.title, newSource.content, t);
    setAddErrors(errors);
    if (errors.title) return addTitleRef.current?.focus();
    if (errors.content) return addContentRef.current?.focus();
    // The Library always shows the Current Debate, even while tools run one-off.
    if (!(await saveSource(newSource, newSource.title.trim()))) return;
    setNewSource({ title: '', content: '', type: 'text', origin: '', folder: newSource.folder });
    onAdded();
  };

  const handleImportUrl = async () => {
    const trimmedUrl = importUrl.trim();
    if (!trimmedUrl) {
      toast({ title: t('libraryPage.importUrlRequired'), variant: 'destructive' });
      return;
    }
    // Warn before fetching a page this debate already has.
    if (findSavedPage(sourceLibrary, debateId, validateUrl(trimmedUrl))) {
      toast({
        title: t('libraryPage.duplicateSource', 'Source already in library'),
        description: t('libraryPage.duplicateUrlDesc', "This page is already in this debate's Library."),
        variant: 'destructive',
      });
      return;
    }
    setIsImportingUrl(true);
    try {
      const imported = await importSourceFromUrl(trimmedUrl);
      setImportPreview({
        title: imported.title,
        content: imported.content,
        type: 'url',
        origin: imported.url,
        wordCount: imported.wordCount,
        domain: imported.domain,
        excerpt: imported.excerpt,
      });
    } catch (error) {
      toast({
        title: t('libraryPage.importFailed'),
        description: error instanceof SourceUrlImportError ? t(`libraryPage.importError.${error.reason}`) : t('libraryPage.importFailedDesc'),
        variant: 'destructive',
      });
    } finally {
      setIsImportingUrl(false);
    }
  };

  const handleFileImport = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    if (!file) return;
    setIsImportingFile(true);
    try {
      const imported = await importSourceFile(file);
      setImportPreview({
        title: imported.title,
        content: imported.content,
        type: 'file',
        origin: imported.origin,
        wordCount: imported.wordCount,
        fileType: imported.fileType.toUpperCase(),
        warnings: imported.warnings,
      });
    } catch (error) {
      const isSourceError = error instanceof SourceFileImportError;
      toast({
        title: isSourceError && error.code === 'unsupported'
          ? t('libraryPage.unsupportedFile', 'Unsupported file')
          : t('libraryPage.importFailed', 'Import failed'),
        description: isSourceError ? error.message : t('libraryPage.fileReadFailed'),
        variant: 'destructive',
      });
    } finally {
      setIsImportingFile(false);
      // Reset so picking the same file again fires a change.
      input.value = '';
    }
  };

  const handleSavePreview = async () => {
    if (!importPreview?.title || !importPreview.content || isSavingSource) return;
    const trimmedOrigin = importPreview.origin?.trim();
    // Web pages are matched by their normalized URL in the store; files by name here.
    if (importPreview.type === 'file' && trimmedOrigin && sourceLibrary.some((existing) => existing.origin?.trim().toLowerCase() === trimmedOrigin.toLowerCase())) {
      toast(saveSourceErrorToast(new DuplicateSourceError(), t));
      return;
    }
    const title = importPreview.title.trim();
    if (!(await saveSource({
      title,
      content: importPreview.content.trim(),
      type: importPreview.type,
      origin: importPreview.origin,
      folder: newSource.folder,
    }, title))) return;
    setImportPreview(null);
    setImportUrl('');
    onAdded();
  };

  return (
    <Card className="mb-8 border-primary/20 bg-primary/5">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-primary" />
          {t('libraryPage.addNewTitle')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* One folder for whatever this form saves, imported or typed. */}
        <div className="space-y-2">
          <Label htmlFor="new-source-folder">{t('libraryPage.folder', 'Folder')}</Label>
          <Select value={newSource.folder} onValueChange={(f) => setNewSource({ ...newSource, folder: f })}>
            <SelectTrigger id="new-source-folder"><SelectValue /></SelectTrigger>
            <SelectContent>
              {['General', ...folders.filter((f) => f !== 'General')].map((f) => (
                <SelectItem key={f} value={f}>{folderDisplayName(f, t)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">{t('libraryPage.newFolderHint', 'Need a new folder? Use the "New folder" button up top.')}</p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="source-url">{t('libraryPage.importUrlLabel')}</Label>
          <div className="flex gap-2">
            <Input
              id="source-url"
              placeholder={t('libraryPage.importUrlPlaceholder')}
              value={importUrl}
              onChange={(e) => setImportUrl(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void handleImportUrl(); }}
            />
            <Button type="button" variant="secondary" onClick={() => void handleImportUrl()} disabled={isImportingUrl} aria-label={t('libraryPage.importUrl')}>
              {isImportingUrl ? <LoadingSpinner size="sm" /> : <Link2 className="h-4 w-4" />}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">{t('libraryPage.importUrlHelp', 'Auto import creates an editable draft. Review it before saving to your library.')}</p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="source-file">{t('libraryPage.importFileLabel')}</Label>
          {/* The real input is invisible, so the label shows its focus ring. */}
          <Button asChild type="button" variant="outline" className="relative w-full justify-start overflow-hidden has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2">
            <label htmlFor="source-file" className="cursor-pointer" aria-busy={isImportingFile}>
              {isImportingFile ? <LoadingSpinner size="sm" className="mr-2" /> : <Upload className="h-4 w-4 mr-2" />}
              <span>{isImportingFile ? t('libraryPage.readingFile', 'Reading file…') : t('libraryPage.chooseFile')}</span>
              <input
                id="source-file"
                type="file"
                disabled={isImportingFile}
                accept=".txt,.md,.markdown,.csv,.json,.pdf,.docx,text/plain,text/markdown,text/csv,application/json,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                className="absolute inset-0 cursor-pointer opacity-0"
                onChange={(event) => void handleFileImport(event.currentTarget)}
              />
            </label>
          </Button>
        </div>

        {importPreview && (
          <div className="space-y-3 rounded-lg border bg-background p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-medium">{t('libraryPage.importPreview')}</p>
                <p className="text-xs text-muted-foreground">
                  {[importPreview.domain || importPreview.fileType || importPreview.origin, importPreview.wordCount ? t('libraryPage.wordCount', { count: importPreview.wordCount, formatted: formatNumber(importPreview.wordCount) }) : null].filter(Boolean).join(' • ')}
                </p>
              </div>
              <Button type="button" size="sm" disabled={isSavingSource} onClick={() => void handleSavePreview()}>
                {isSavingSource && <LoadingSpinner size="sm" className="mr-2" />}
                {t('libraryPage.saveImported')}
              </Button>
            </div>
            {importPreview.excerpt && <p className="rounded-md bg-muted/50 p-2 text-xs text-muted-foreground">{importPreview.excerpt}</p>}
            {Boolean(importPreview.warnings?.length) && (
              <div className="space-y-1 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
                {importPreview.warnings?.map((warning) => <p key={warning}>{warning}</p>)}
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="import-title">{t('libraryPage.titleLabel')}</Label>
              <Input id="import-title" value={importPreview.title} onChange={(e) => setImportPreview({ ...importPreview, title: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="import-content">{t('libraryPage.contentLabel')}</Label>
              <Textarea id="import-content" className="min-h-[180px]" value={importPreview.content} onChange={(e) => setImportPreview({ ...importPreview, content: e.target.value })} />
            </div>
          </div>
        )}

        <div className="flex items-center gap-3 pt-2">
          <div className="h-px flex-1 bg-border" />
          <span className="text-xs font-medium text-muted-foreground">{t('libraryPage.manualSource', 'Manual source')}</span>
          <div className="h-px flex-1 bg-border" />
        </div>

        <div className="space-y-2">
          <Label htmlFor="new-source-title">{t('libraryPage.titleLabel')}</Label>
          <Input
            id="new-source-title"
            ref={addTitleRef}
            placeholder={t('libraryPage.titlePlaceholder')}
            value={newSource.title}
            aria-invalid={Boolean(addErrors.title)}
            aria-describedby={addErrors.title ? 'new-source-title-error' : undefined}
            onChange={(e) => {
              setNewSource({ ...newSource, title: e.target.value });
              if (addErrors.title) setAddErrors({ ...addErrors, title: undefined });
            }}
          />
          {addErrors.title && <p id="new-source-title-error" role="alert" className="text-sm text-destructive">{addErrors.title}</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="new-source-content">{t('libraryPage.contentLabel')}</Label>
          <Textarea
            id="new-source-content"
            ref={addContentRef}
            placeholder={t('libraryPage.contentPlaceholder')}
            className="min-h-[120px]"
            value={newSource.content}
            aria-invalid={Boolean(addErrors.content)}
            aria-describedby={addErrors.content ? 'new-source-content-error' : undefined}
            onChange={(e) => {
              setNewSource({ ...newSource, content: e.target.value });
              if (addErrors.content) setAddErrors({ ...addErrors, content: undefined });
            }}
          />
          {addErrors.content && <p id="new-source-content-error" role="alert" className="text-sm text-destructive">{addErrors.content}</p>}
        </div>
        <Button onClick={() => void handleAdd()} className="w-full" disabled={isSavingSource}>
          {isSavingSource && <LoadingSpinner size="sm" className="mr-2" />}
          {t('libraryPage.saveToLibrary')}
        </Button>
      </CardContent>
    </Card>
  );
}
