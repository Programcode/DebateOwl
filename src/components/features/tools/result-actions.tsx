import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Clipboard, Save } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { RESULT_LISTS, useSessionStore, type ToolResultKind } from '@/lib/stores/session-store';
import { toast as toastMessage } from '@/hooks/use-toast';

/**
 * Save for a result nothing recorded by itself: one-off work, or a save that
 * failed. It goes where the result was made, not where the student is now.
 * `row` builds what is stored when it is more than the result itself.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useSaveResult(kind: ToolResultKind, row: () => { input: unknown; output: unknown } | null) {
  const { t } = useTranslation();
  // The list decides, so a row deleted here or in another tab can be saved again.
  const saved = useSessionStore((state) => {
    const id = state.resultPlaces[kind]?.id;
    return Boolean(id) && (state[RESULT_LISTS[kind]] as Array<{ id: string }>).some((item) => item.id === id);
  });
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const save = async (title: string, quiet = false) => {
    const stored = row();
    if (!stored || busy.current) return;
    busy.current = true;
    setSaving(true);
    const { recordResult, resultPlaces, resultSaved, setResultPlace } = useSessionStore.getState();
    // A result from before places were kept gets one now, so a save that lands after another result took over is told apart.
    const place = resultPlaces[kind] ?? { id: null, debateId: null, side: null };
    if (!resultPlaces[kind]) setResultPlace(kind, place);
    try {
      resultSaved(kind, place, await recordResult(kind, { title, ...stored, debateId: place.debateId, side: place.side }));
      if (!quiet) toastMessage({ title: t('resultActions.savedToHistory', 'Saved to history') });
    } catch (error) {
      console.error(`Failed to save ${kind}:`, error);
      toastMessage({ title: t('resultActions.saveFailed', 'Could not save. Try again.'), variant: 'destructive' });
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };
  return { saved, saving, save };
}

/** Save to History, or a quiet "Saved" once the result is there. */
export function SaveResultAction({ saved, onSave, disabled = false }: { saved: boolean; onSave?: () => void; disabled?: boolean }) {
  const { t } = useTranslation();
  if (saved) {
    return (
      <span className="inline-flex h-9 items-center gap-1.5 px-2 text-sm text-muted-foreground" data-testid="result-saved">
        <Check className="success-pop h-4 w-4 text-primary" aria-hidden="true" />
        {t('resultActions.savedToHistory', 'Saved to history')}
      </span>
    );
  }
  if (!onSave) return null;
  return (
    <Button variant="outline" size="sm" onClick={onSave} disabled={disabled}>
      <Save className="mr-2 h-4 w-4" />
      {t('generateResults.save', 'Save')}
    </Button>
  );
}

/** Copies a plain-text version of a result. */
export function CopyResultButton({ getText }: { getText: () => string }) {
  const { t } = useTranslation();
  const copy = async () => {
    if (!navigator.clipboard?.writeText) {
      toast.error(t('generateResults.copyFailed', 'Unable to copy to clipboard'));
      return;
    }
    try {
      await navigator.clipboard.writeText(getText());
      toast.success(t('generateResults.copiedToClipboard', 'Copied to clipboard'));
    } catch {
      toast.error(t('generateResults.copyFailed', 'Unable to copy to clipboard'));
    }
  };
  return (
    <Button variant="outline" size="sm" className="whitespace-nowrap" onClick={() => void copy()}>
      <Clipboard className="mr-2 h-4 w-4" />
      {t('generateResults.clipboard', 'Clipboard')}
    </Button>
  );
}
