import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { FlaskConical } from 'lucide-react';
import { getActiveEnv } from '@/lib/supabase/env';

const BANNER_HEIGHT = '2.25rem'; // h-9

/** Marks every page of a build that is pinned to staging, so nobody takes it for the live site. */
export function StagingBanner() {
  const { t } = useTranslation();
  const staging = getActiveEnv() === 'staging';
  // Fixed and sticky headers offset themselves by this height so the strip
  // never covers them and they never cover it.
  useEffect(() => {
    if (!staging) return;
    document.documentElement.style.setProperty('--staging-banner-height', BANNER_HEIGHT);
    return () => {
      document.documentElement.style.removeProperty('--staging-banner-height');
    };
  }, [staging]);
  if (!staging) return null;

  return (
    <div
      role="status"
      className="sticky top-0 z-60 flex h-9 items-center justify-center gap-2 border-b border-amber-500/60 bg-amber-100 px-3 text-sm font-medium text-amber-950 dark:bg-amber-950 dark:text-amber-100"
    >
      <FlaskConical className="h-4 w-4" aria-hidden="true" />
      {t('settings.stagingBanner', 'Staging backend')}
    </div>
  );
}
