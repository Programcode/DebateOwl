import i18n from '@/i18n';
import { captureProductEvent } from '@/lib/observability';
import { saveBlob } from '@/lib/save-blob';
import type { ExportDocument } from './document';

/** "This House would ban homework - Case, In favor.pdf": the motion first, so files sort by debate. */
function fileName({ title, subtitle }: ExportDocument, extension: string): string {
  const about = subtitle.split(' · ').slice(0, 2).join(', ');
  const name = `${title.slice(0, 80).trim()}${about ? ` - ${about}` : ''}`;
  // Characters Windows, macOS or Android refuse in a file name.
  return `${name.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').trim() || i18n.t('debate.kinds.case')}.${extension}`;
}

/** Builds the file and saves it. The PDF and Word libraries load only now. */
export async function saveDocument(format: 'PDF' | 'DOCX', document: ExportDocument): Promise<void> {
  const blob = format === 'PDF'
    ? await (await import('./pdf')).pdfBlob(document)
    : await (await import('./docx')).docxBlob(document);
  saveBlob(blob, fileName(document, format.toLowerCase()));
  captureProductEvent('content_exported', { format: format === 'PDF' ? 'pdf' : 'docx', tool: document.tool });
}
