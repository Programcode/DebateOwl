import i18n from '@/i18n';
import { toast } from '@/hooks/use-toast';
import { activeDebateId, useDebateStore } from '@/lib/stores/debate-store';
import { useSessionStore, type RecordResultInput, type ResultKind } from '@/lib/stores/session-store';

/**
 * Saving a finished result into its debate must not turn a successful AI
 * response into a failure: the result stays on screen and the user is told
 * only that it was not saved.
 */
export async function recordInDebate(record: () => Promise<string>): Promise<string | null> {
  try {
    return await record();
  } catch (error) {
    console.error('Failed to record result in debate:', error);
    toast({ title: i18n.t('debate.recordFailed'), variant: 'destructive' });
    return null;
  }
}

/**
 * Shows a finished result and saves it into the debate it was made for.
 * Returns the saved row's id, or null when nothing was saved.
 *
 * `startedIn` is the debate that was open when the run began. If the student
 * has moved to another one since, the result is only saved, never shown there;
 * one-off work then goes to History, because its page is gone.
 */
export async function publishResult(kind: ResultKind, result: RecordResultInput, startedIn: string | null | undefined, show: () => void): Promise<string | null> {
  const here = startedIn === undefined || startedIn === activeDebateId();
  if (here) show();
  if (here && !result.debateId) return null;
  const place = kind === 'case' ? undefined : useSessionStore.getState().resultPlaces[kind];
  const id = await recordInDebate(() => useSessionStore.getState().recordResult(kind, result));
  if (here) {
    if (id && kind !== 'case') useSessionStore.getState().resultSaved(kind, place, id);
    return id;
  }
  if (!id) {
    // Not saved, so the screen is the only place left for it.
    show();
    return null;
  }
  const motion = useDebateStore.getState().debates.find((debate) => debate.id === result.debateId)?.motion;
  toast({
    title: motion ? i18n.t('debate.savedInOther') : i18n.t('resultActions.savedToHistory'),
    description: motion,
  });
  return id;
}
