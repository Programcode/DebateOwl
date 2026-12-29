import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { ExportDocument } from '@/lib/export/document';

export type FileFormat = 'PDF' | 'DOCX';

/** Saves a result as a file and says how it ended. `exporting` is the format being made now. */
export function useFileExport() {
  const { t } = useTranslation();
  const [exporting, setExporting] = useState<FileFormat | null>(null);
  const exportFile = async (format: FileFormat, build: () => ExportDocument): Promise<void> => {
    setExporting(format);
    try {
      await (await import('@/lib/export/files')).saveDocument(format, build());
      toast.success(t('export.done', { format }));
    } catch (error) {
      console.error(`Failed to export to ${format}:`, error);
      toast.error(t('export.failed', { format }));
    } finally {
      setExporting(null);
    }
  };
  return { exportFile, exporting };
}
