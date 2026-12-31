import type { Dispatch, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Flame } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { CrossfireAction } from '@/lib/crossfire/reducer';
import { MAX_CROSSFIRE_ARGUMENT_CHARS, MAX_CROSSFIRE_RESOLUTION_CHARS, type CrossfireState } from '@/lib/crossfire/schemas';
import { useDebateStore } from '@/lib/stores/debate-store';
import { useSessionStore } from '@/lib/stores/session-store';
import { DebateContextControl } from '@/components/features/debate/DebateContextControl';
import { VoiceModeToggle } from '@/components/features/voice/VoiceModeToggle';
import type { SessionQuotaState } from '@/hooks/use-session-quota';
import { SessionCostNote } from '@/components/features/subscription';
import { cn } from '@/lib/utils';

const MODES = ['question-ai', 'ai-questions-user'] as const;
const STYLES = ['cooperative', 'evasive', 'aggressive'] as const;
const DURATIONS = [180, 300, 480] as const;

function handleRadioKeys<T extends string>(
  event: ReactKeyboardEvent<HTMLButtonElement>,
  values: readonly T[],
  current: T,
  testIdPrefix: string,
  onChange: (value: T) => void,
): void {
  const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
  const backward = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
  if (!forward && !backward && event.key !== 'Home' && event.key !== 'End') return;
  event.preventDefault();
  const currentIndex = values.indexOf(current);
  const nextIndex = event.key === 'Home'
    ? 0
    : event.key === 'End'
      ? values.length - 1
      : (currentIndex + (forward ? 1 : -1) + values.length) % values.length;
  const next = values[nextIndex];
  onChange(next);
  event.currentTarget.parentElement
    ?.querySelector<HTMLElement>(`[data-testid="${testIdPrefix}-${next}"]`)
    ?.focus();
}

function RadioGroupField<T extends string>({
  legend,
  values,
  value,
  testIdPrefix,
  groupClassName,
  optionClassName,
  onChange,
  renderOption,
}: {
  legend: string;
  values: readonly T[];
  value: T;
  testIdPrefix: string;
  groupClassName: string;
  optionClassName: (selected: boolean) => string;
  onChange: (next: T) => void;
  renderOption: (item: T, selected: boolean) => ReactNode;
}) {
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium">{legend}</legend>
      <div className={groupClassName} role="radiogroup">
        {values.map((item) => {
          const selected = value === item;
          return (
            <button
              key={item}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              data-testid={`${testIdPrefix}-${item}`}
              onClick={() => onChange(item)}
              onKeyDown={(event) => handleRadioKeys(event, values, value, testIdPrefix, onChange)}
              className={optionClassName(selected)}
            >
              {renderOption(item, selected)}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

const cardOptionClass = (selected: boolean) => cn(
  'rounded-lg border p-4 text-left transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
  selected ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
);

export function CrossfireSetupForm({
  state,
  dispatch,
  inWorkspace,
  checkingQuota,
  sessionQuota,
  onStart,
}: {
  state: Extract<CrossfireState, { phase: 'setup' }>;
  dispatch: Dispatch<CrossfireAction>;
  inWorkspace: boolean;
  checkingQuota: boolean;
  sessionQuota: SessionQuotaState;
  onStart: () => void;
}) {
  const { t } = useTranslation();
  const sourceDebateId = useDebateStore((debates) => (debates.oneOff ? null : debates.currentDebateId));
  const activeSourceCount = useSessionStore((session) => (sourceDebateId
    ? session.sourceLibrary.filter((source) => source.isActive && source.debateId === sourceDebateId).length
    : 0));
  const patchConfig = (patch: Partial<CrossfireState['config']>) => dispatch({ type: 'config-patched', patch });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('crossfire.setupTitle')}</CardTitle>
        <CardDescription>{t('crossfire.setupDescription')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-7">
        <div className="space-y-2">
          <Label htmlFor="crossfire-resolution">{t('crossfire.resolutionLabel')}</Label>
          <Textarea
            id="crossfire-resolution"
            data-testid="crossfire-resolution"
            value={state.config.resolution}
            maxLength={MAX_CROSSFIRE_RESOLUTION_CHARS}
            onChange={(event) => patchConfig({ resolution: event.target.value })}
            placeholder={t('crossfire.resolutionPlaceholder')}
            className="min-h-24 resize-y"
          />
          <p className="text-xs text-muted-foreground">{t('crossfire.resolutionHint')}</p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="crossfire-argument">{t('crossfire.argumentLabel')}</Label>
          <Textarea
            id="crossfire-argument"
            data-testid="crossfire-argument"
            value={state.config.argument}
            maxLength={MAX_CROSSFIRE_ARGUMENT_CHARS}
            onChange={(event) => patchConfig({ argument: event.target.value })}
            placeholder={t('crossfire.argumentPlaceholder')}
            className="min-h-48 resize-y"
          />
          <p className="text-xs text-muted-foreground">{t('crossfire.argumentHint')}</p>
        </div>

        <RadioGroupField
          legend={t('crossfire.modeLabel')}
          values={MODES}
          value={state.config.mode}
          testIdPrefix="mode"
          groupClassName="grid gap-3 sm:grid-cols-2"
          optionClassName={cardOptionClass}
          onChange={(mode) => patchConfig({ mode })}
          renderOption={(mode, selected) => (
            <>
              <span className="flex items-center justify-between gap-3 font-medium">
                {mode === 'question-ai' ? t('crossfire.modeQuestionAi') : t('crossfire.modeAiQuestionsUser')}
                {selected && <Check className="h-4 w-4 text-primary" />}
              </span>
              <span className="mt-1 block text-sm text-muted-foreground">
                {mode === 'question-ai' ? t('crossfire.modeQuestionAiDesc') : t('crossfire.modeAiQuestionsUserDesc')}
              </span>
            </>
          )}
        />

        <RadioGroupField
          legend={t('crossfire.styleLabel')}
          values={STYLES}
          value={state.config.style}
          testIdPrefix="style"
          groupClassName="grid gap-3 sm:grid-cols-3"
          optionClassName={cardOptionClass}
          onChange={(style) => patchConfig({ style })}
          renderOption={(style) => {
            const styleKey = `crossfire.style${style[0].toUpperCase()}${style.slice(1)}`;
            return (
              <>
                <span className="font-medium">{t(styleKey)}</span>
                <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{t(`${styleKey}Desc`)}</span>
              </>
            );
          }}
        />

        <RadioGroupField
          legend={t('crossfire.durationLabel')}
          values={['180', '300', '480'] as const}
          value={String(state.config.durationSeconds) as '180' | '300' | '480'}
          testIdPrefix="duration"
          groupClassName="flex flex-wrap gap-2"
          optionClassName={(selected) => cn(
            'min-h-11 rounded-md border px-4 text-sm font-medium focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
            selected ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-muted',
          )}
          onChange={(duration) => patchConfig({ durationSeconds: Number(duration) as (typeof DURATIONS)[number] })}
          renderOption={(duration) => t(`crossfire.duration${Number(duration) / 60}`)}
        />

        {state.config.seedQuestions.length > 0 && (
          <section className="space-y-2" aria-label={t('crossfire.seedQuestionsLabel')}>
            <h3 className="text-sm font-medium">{t('crossfire.seedQuestionsLabel')}</h3>
            <ul className="space-y-2 rounded-lg bg-muted/45 p-4 text-sm">
              {state.config.seedQuestions.map((question, index) => <li key={`${question}-${index}`}>{question}</li>)}
            </ul>
          </section>
        )}

        <div className="flex items-start gap-3 rounded-lg border border-border/70 p-4">
          <Checkbox
            id="source-grounding"
            data-testid="source-grounding"
            checked={state.config.useSourceLibrary}
            onCheckedChange={(checked) => patchConfig({ useSourceLibrary: checked === true })}
          />
          <div className="space-y-1">
            <Label htmlFor="source-grounding" className="cursor-pointer">{t('crossfire.sourceLibraryLabel')}</Label>
            <p className="text-sm text-muted-foreground">{t('crossfire.sourceLibraryDesc')}</p>
            {activeSourceCount === 0 && <p className="text-xs text-muted-foreground">{t('crossfire.sourceLibraryEmpty')}</p>}
          </div>
        </div>

        {!inWorkspace && (
          <VoiceModeToggle
            id="crossfire-voice"
            checked={Boolean(state.voice)}
            onCheckedChange={(voice) => dispatch({ type: 'voice-toggled', voice })}
            description={t('voiceRound.mode.crossfireDescription')}
          />
        )}

        <DebateContextControl feature="crossfire" side="both" includeSources={state.config.useSourceLibrary} hidden={inWorkspace} />

        <div className="space-y-2">
          <Button data-testid="start-crossfire" size="lg" onClick={onStart} disabled={checkingQuota} className="w-full sm:w-auto">
            <Flame className="mr-2 h-4 w-4" />
            {t('crossfire.start')}
          </Button>
          <SessionCostNote units={sessionQuota.units} remaining={sessionQuota.remaining} blocked={sessionQuota.blocked} />
        </div>
      </CardContent>
    </Card>
  );
}
