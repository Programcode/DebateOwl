import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

/** Runs a file export and says how it ended. The exporters resolve to false when they fail. */
export function useFileExport() {
  const { t } = useTranslation();
  return async (format: 'PDF' | 'DOCX', run: () => Promise<boolean>): Promise<void> => {
    if (await run().catch(() => false)) toast.success(t('export.done', { format }));
    else toast.error(t('export.failed', { format }));
  };
}
