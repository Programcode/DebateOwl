import type { TFunction } from 'i18next';
import { browserIsOffline, isBrowserNetworkFailure } from '@/lib/ai/client';
import { DebateRequiredError, DuplicateSourceError, type Source } from '@/lib/stores/session-store';

export type LibrarySortBy = 'smart' | 'mostUsed' | 'importance' | 'strength' | 'newest' | 'oldest' | 'title' | 'folder';

export function folderDisplayName(folder: string, t: TFunction): string {
  if (folder === 'General') return t('libraryPage.generalFolder');
  if (folder === 'Auto-saved') return t('aiClient.autoSavedFolder');
  return folder;
}

// Required fields are checked inline: the message sits under the field and focus moves to it.
export function requiredSourceErrors(title: string, content: string, t: TFunction) {
  return {
    title: title.trim() ? undefined : t('libraryPage.titleRequired', 'Add a title.'),
    content: content.trim() ? undefined : t('libraryPage.contentRequired', 'Add the source text.'),
  };
}

export function offlineErrorDescription(error: unknown, t: TFunction): string | undefined {
  return browserIsOffline() || isBrowserNetworkFailure(error)
    ? t('libraryPage.offlineNotSaved', 'You are offline. Reconnect and try again.')
    : undefined;
}

export function saveSourceErrorToast(error: unknown, t: TFunction, title = t('libraryPage.saveFailed', 'Could not save this source.')) {
  if (error instanceof DuplicateSourceError) {
    return {
      title: t('libraryPage.duplicateSource', 'Source already in library'),
      description: t('libraryPage.duplicateSourceDesc', 'This URL or file is already saved.'),
      variant: 'destructive' as const,
    };
  }
  return {
    title,
    description: error instanceof DebateRequiredError
      ? t('debate.sourceNeedsDebate', 'Start or select a debate before saving sources.')
      : offlineErrorDescription(error, t),
    variant: 'destructive' as const,
  };
}

export function sortLibrarySources(sources: Source[], sortBy: LibrarySortBy): Source[] {
  return sources.slice().sort((a, b) => {
    const aSemantic = a.metadata?.semantic;
    const bSemantic = b.metadata?.semantic;
    switch (sortBy) {
      case 'smart':
        // What the student added comes before what research found on its own.
        return Number(Boolean(a.metadata?.capturedVia)) - Number(Boolean(b.metadata?.capturedVia)) ||
          Number(Boolean(bSemantic?.lastUsedInCase)) - Number(Boolean(aSemantic?.lastUsedInCase)) ||
          (bSemantic?.importance ?? 0) - (aSemantic?.importance ?? 0) ||
          (bSemantic?.strength ?? 0) - (aSemantic?.strength ?? 0) ||
          (b.metadata?.qualityScore ?? 0) - (a.metadata?.qualityScore ?? 0) ||
          b.createdAt - a.createdAt;
      case 'mostUsed':
        return (bSemantic?.useCount ?? 0) - (aSemantic?.useCount ?? 0) || b.createdAt - a.createdAt;
      case 'importance':
        return (bSemantic?.importance ?? 0) - (aSemantic?.importance ?? 0) || b.createdAt - a.createdAt;
      case 'strength':
        return (bSemantic?.strength ?? 0) - (aSemantic?.strength ?? 0) || b.createdAt - a.createdAt;
      case 'oldest':
        return a.createdAt - b.createdAt;
      case 'title':
        return (a.title || '').localeCompare(b.title || '');
      case 'folder':
        return (a.folder || 'General').localeCompare(b.folder || 'General') || (a.title || '').localeCompare(b.title || '');
      case 'newest':
      default:
        return b.createdAt - a.createdAt;
    }
  });
}
