import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { ExternalLink, FileText, Folder, Globe, Trash2 } from 'lucide-react';
import { isPendingSource, type Source } from '@/lib/stores/session-store';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { LoadingSpinner } from '@/components/ui/loading-spinner';
import { Switch } from '@/components/ui/switch';
import { formatEuropeanDate } from '@/lib/date-format';
import { folderDisplayName } from '@/components/features/library/source-helpers';

interface SourceRowProps {
  source: Source;
  onRemove: (source: Source) => void;
  onToggle: (id: string) => void;
  onOpen: (source: Source) => void;
}

// Memoized: typing anywhere on this page would otherwise redraw every row of a long Library.
export const SourceRow = memo(function SourceRow({ source, onRemove, onToggle, onOpen }: SourceRowProps) {
  const { t } = useTranslation();
  const sourceFolderLabel = folderDisplayName(source.folder || 'General', t);
  const pending = isPendingSource(source);
  // A row still saving has no server id yet, so it cannot be opened, changed or deleted.
  const open = () => {
    if (!pending) onOpen(source);
  };

  return (
    <div className="px-1 pb-2">
      {/* The row is clickable for pointers; the title button is the keyboard and screen-reader target. */}
      <div
        onClick={open}
        aria-busy={pending || undefined}
        data-testid="library-source-row"
        className={`flex min-h-[84px] flex-col gap-2 rounded-lg border px-3 py-2.5 text-left transition-colors motion-list-item sm:flex-row sm:items-center sm:justify-between sm:gap-3 ${pending ? 'cursor-progress' : 'cursor-pointer hover:border-primary/40 hover:bg-accent/40'} ${source.isActive ? 'bg-card' : 'bg-muted/30 opacity-60'}`}
      >
        <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
          <div className={`shrink-0 rounded-md p-1.5 ${source.isActive ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>
            {pending
              ? <LoadingSpinner size="sm" />
              : source.type === 'url' ? <Globe className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
          </div>
          <div className="min-w-0 flex-1">
            {/* On a phone the controls sit on their own line, so the title has the row's width and two lines. */}
            <div className="flex min-w-0 items-start gap-1.5 sm:items-center">
              <button
                type="button"
                disabled={pending}
                onClick={(event) => {
                  event.stopPropagation();
                  open();
                }}
                className="line-clamp-2 min-w-0 wrap-break-word rounded-sm text-left text-sm font-medium text-foreground transition-colors hover:text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-progress sm:line-clamp-1"
              >
                {source.title}
              </button>
              {/* The row icon already shows the type; on a phone the title needs the room. */}
              <Badge variant="outline" className="hidden shrink-0 py-0 sm:inline-flex">
                {t(`libraryPage.${source.type}Source`, source.type.toUpperCase())}
              </Badge>
            </div>
            <p className="mt-0.5 line-clamp-2 break-all text-xs text-muted-foreground sm:line-clamp-1">
              {pending ? t('libraryPage.savingSource', 'Saving…') : formatEuropeanDate(source.createdAt)} • {source.origin || t('libraryPage.manualEntry')}
            </p>
            {/* Badges wrap on narrow rows; the text preview only fits beside them on wider screens. */}
            <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5">
              <Badge
                variant="secondary"
                className="max-w-full shrink-0 truncate py-0 font-medium sm:max-w-[200px]"
                title={`${t('libraryPage.folder', 'Folder')}: ${sourceFolderLabel}`}
              >
                <Folder className="mr-1 h-3 w-3 shrink-0" />
                <span className="truncate">{sourceFolderLabel}</span>
              </Badge>
              {source.metadata?.semantic?.lastUsedInCase && (
                <Badge variant="outline" className="shrink-0 border-primary/30 bg-primary/10 py-0 font-medium text-primary">
                  {t('sourceQuality.usedInCase')}
                </Badge>
              )}
              {source.metadata?.semantic && (
                <>
                  <Badge variant="outline" className="shrink-0 py-0 font-medium">
                    {t('sourceQuality.importance', { level: t(`sourceQuality.levels.${source.metadata.semantic.importance}`) })}
                  </Badge>
                  <Badge variant="outline" className="shrink-0 py-0 font-medium">
                    {t('sourceQuality.strength', { level: t(`sourceQuality.levels.${source.metadata.semantic.strength}`) })}
                  </Badge>
                </>
              )}
              <span className="hidden min-w-0 flex-1 truncate text-xs text-muted-foreground sm:inline">{source.content}</span>
            </div>
          </div>
        </div>
        <div className="-mr-1 flex shrink-0 items-center justify-end gap-1 sm:mr-0">
          {source.origin?.startsWith('http') && (
            <a
              href={source.origin}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(event) => event.stopPropagation()}
              className={`${buttonVariants({ variant: 'ghost', size: 'icon' })} h-9 w-9 text-muted-foreground hover:text-primary pointer-coarse:h-11 pointer-coarse:w-11`}
              aria-label={t('libraryPage.openOrigin', { title: source.title, defaultValue: 'Open {{title}} in a new tab' })}
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
            </a>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 text-destructive pointer-coarse:h-11 pointer-coarse:w-11"
            disabled={pending}
            onClick={(event) => {
              event.stopPropagation();
              onRemove(source);
            }}
            aria-label={t('libraryPage.deleteSourceLabel', { title: source.title })}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
          <div className="flex items-center justify-center pointer-coarse:min-h-11 pointer-coarse:min-w-11" onClick={(event) => event.stopPropagation()}>
            {/* On touch the switch's own tap area grows to 44px tall, like the Checkbox's. */}
            <Switch
              className="relative pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5"
              checked={source.isActive}
              disabled={pending}
              onCheckedChange={() => onToggle(source.id)}
              aria-label={t('libraryPage.toggleSourceLabel', { title: source.title })}
            />
          </div>
        </div>
      </div>
    </div>
  );
});
