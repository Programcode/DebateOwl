import { useTranslation } from 'react-i18next';
import { Owl } from '@/components/brand/Owl';
import { CustomFormatEditor } from '@/components/free-tools/CustomFormatEditor';
import { DebateTimer } from '@/components/free-tools/DebateTimer';
import { PageHeader } from '@/components/layout/PageHeader';

export default function TimerPage() {
  const { t } = useTranslation();
  return (
    <div className="container px-4 py-8">
      <div className="mx-auto max-w-6xl">
        <PageHeader title={<span className="inline-flex items-center gap-3"><Owl pose="timekeeper" size={60} priority className="-my-3" />{t('timer.title')}</span>} />
        <DebateTimer
          storageKey="debatelab-app-timer-v1"
          variant="app"
          footer={(session, setChoice) => <CustomFormatEditor key={session.choice.id} choice={session.choice} onApply={setChoice} />}
        />
      </div>
    </div>
  );
}
