// src/components/features/attack/AttackForm.tsx
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card, CardContent } from '@/components/ui/card';
import { AttackInputSchema, type AttackInput } from '@/lib/ai/schemas/attack';
import { LoadingSpinner } from '@/components/ui/loading-spinner';

import { useSessionStore } from '@/lib/stores/session-store';
import { redrawnAlone } from '@/components/features/tools/redrawn-alone';
import { MoreOptions } from '@/components/features/tools/MoreOptions';
import { ModelSelector } from '@/components/ModelSelector';
import { DebateContextControl } from '@/components/features/debate/DebateContextControl';
import { requestSide } from '../../../../supabase/functions/_shared/debate-context';

interface AttackFormProps {
  /** Show which Current Debate material the request will use; off in Workspace. */
  debateContext?: boolean;
  onSubmit: (data: AttackInput) => void;
  isLoading: boolean;
}

export const AttackForm = redrawnAlone(function AttackForm({ onSubmit, isLoading, debateContext = true }: AttackFormProps) {
  const { t } = useTranslation();
  // Read, not followed: every letter changes the store, and following it would redraw the whole form.
  const { attackForm, setAttackForm } = useSessionStore.getState();
  const { register, handleSubmit, setValue, watch, formState: { errors } } = useForm<AttackInput>({
    resolver: zodResolver(AttackInputSchema),
    defaultValues: {
      caseText: '',
      aggressiveness: 'ruthless',
      judgeParadigm: 'logic',
      detectFallacies: true,
      analyzeWeighing: true,
      ...attackForm, // Override defaults with persisted state
    },
  });

  // Persist form changes
  useEffect(() => {
    const subscription = watch((value) => {
      setAttackForm(value as Partial<AttackInput>);
    });
    return () => subscription.unsubscribe();
  }, [watch, setAttackForm]);

  const [aggressiveness, judgeParadigm, detectFallacies, analyzeWeighing] = watch(['aggressiveness', 'judgeParadigm', 'detectFallacies', 'analyzeWeighing']);
  const currentValues = { aggressiveness, judgeParadigm, detectFallacies, analyzeWeighing };

  return (
    <Card>
      <CardContent className="pt-6">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
          {/* Case Text Input */}
          <div className="space-y-2">
            <Label htmlFor="caseText" className="text-sm font-medium">
              {t('attackForm.argument')} <span className="text-destructive">*</span>
            </Label>
            <Textarea
              id="caseText"
              {...register('caseText')}
              placeholder={t('attackForm.argumentPlaceholder')}
              className="min-h-[200px] resize-y"
            />
            {errors.caseText && (
              <p className="text-sm text-destructive">{t(errors.caseText.message ?? '')}</p>
            )}
          </div>

          <ModelSelector feature="attack" showLabel />

          <MoreOptions id="attack-options">
            {/* Settings Grid */}
            <div className="grid gap-4 sm:grid-cols-2">
              {/* Aggressiveness */}
              <div className="space-y-2">
                <Label id="attack-intensity-label" htmlFor="attack-intensity" className="text-sm font-medium">{t('attackForm.intensity')}</Label>
                <Select
                  value={currentValues.aggressiveness}
                  onValueChange={(value) => setValue('aggressiveness', value as AttackInput['aggressiveness'])}
                >
                  <SelectTrigger id="attack-intensity" aria-labelledby="attack-intensity-label">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="mild">{t('attackForm.intensityMild')}</SelectItem>
                    <SelectItem value="moderate">{t('attackForm.intensityModerate')}</SelectItem>
                    <SelectItem value="ruthless">{t('attackForm.intensityRuthless')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Judge Paradigm */}
              <div className="space-y-2">
                <Label id="attack-paradigm-label" htmlFor="attack-paradigm" className="text-sm font-medium">{t('attackForm.paradigm')}</Label>
                <Select
                  value={currentValues.judgeParadigm}
                  onValueChange={(value) => setValue('judgeParadigm', value as AttackInput['judgeParadigm'])}
                >
                  <SelectTrigger id="attack-paradigm" aria-labelledby="attack-paradigm-label">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="logic">{t('attackForm.paradigmLogic')}</SelectItem>
                    <SelectItem value="values">{t('attackForm.paradigmValues')}</SelectItem>
                    <SelectItem value="policy">{t('attackForm.paradigmPolicy')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Toggle Options */}
            <div className="space-y-4 rounded-lg border border-border p-4">
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <Label htmlFor="attack-detectFallacies" className="text-sm font-medium">{t('attackForm.detectFallacies')}</Label>
                  <p id="attack-detectFallacies-desc" className="text-xs text-muted-foreground">{t('attackForm.detectFallaciesDesc')}</p>
                </div>
                <Switch
                  id="attack-detectFallacies"
                  aria-describedby="attack-detectFallacies-desc"
                  checked={currentValues.detectFallacies}
                  onCheckedChange={(checked) => setValue('detectFallacies', checked)}
                />
              </div>
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <Label htmlFor="attack-analyzeWeighing" className="text-sm font-medium">{t('attackForm.analyzeWeighing')}</Label>
                  <p id="attack-analyzeWeighing-desc" className="text-xs text-muted-foreground">{t('attackForm.analyzeWeighingDesc')}</p>
                </div>
                <Switch
                  id="attack-analyzeWeighing"
                  aria-describedby="attack-analyzeWeighing-desc"
                  checked={currentValues.analyzeWeighing}
                  onCheckedChange={(checked) => setValue('analyzeWeighing', checked)}
                />
              </div>
            </div>
          </MoreOptions>

          <DebateContextControl feature="attack" side={requestSide('attack', currentValues)} hidden={!debateContext} />

          {/* Submit Button */}
          <Button type="submit" size="lg" className="w-full" disabled={isLoading} aria-busy={isLoading}>
            {isLoading ? (
              <span className="inline-flex items-center">
                <LoadingSpinner size="sm" className="mr-2" />
                <span>{t('attackForm.analyzing')}</span>
              </span>
            ) : (
              <span className="inline-flex items-center">
                <Search className="mr-2 h-4 w-4" />
                <span>{t('attackForm.submit')}</span>
              </span>
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
});
