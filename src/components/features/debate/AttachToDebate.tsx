import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { sameMotion, useDebateStore } from '@/lib/stores/debate-store';
import { useSessionStore } from '@/lib/stores/session-store';
import { useSparringStore } from '@/lib/stores/sparring-store';
import type { DebateItem } from './debate-items';

/** Moves one-off or older unsorted work into a debate. A debate with the same motion is preselected; the student confirms. */
export function AttachToDebate({ item }: { item: DebateItem }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const debates = useDebateStore((state) => state.debates);
  const attachItem = useSessionStore((state) => state.attachItem);
  const attachSparring = useSparringStore((state) => state.attachSessionToDebate);
  const [target, setTarget] = useState(() =>
    debates.find((debate) => [item.motion, item.title].some((text) => sameMotion(debate.motion, text)))?.id ?? '');
  const [busy, setBusy] = useState(false);
  if (debates.length === 0) return null;

  const attach = async () => {
    setBusy(true);
    try {
      if (item.kind === 'sparring') await attachSparring(item.id, target);
      else await attachItem(item.kind, item.id, target);
      toast({ title: t('debate.attached') });
    } catch {
      toast({ title: t('debate.attachFailed'), variant: 'destructive' });
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Select value={target} onValueChange={setTarget}>
        <SelectTrigger className="sm:flex-1" aria-label={t('debate.attachTo')}>
          <SelectValue placeholder={t('debate.chooseDebate')} />
        </SelectTrigger>
        <SelectContent>
          {debates.map((debate) => <SelectItem key={debate.id} value={debate.id}>{debate.motion}</SelectItem>)}
        </SelectContent>
      </Select>
      <Button size="sm" disabled={!target || busy} onClick={() => void attach()}>{t('debate.attachConfirm')}</Button>
    </div>
  );
}
