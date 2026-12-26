import i18n from '@/i18n';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.mjs?url';

const MAX_FILE_BYTES = 8_000_000;
const MAX_EXTRACTED_CHARS = 120_000;

export interface SourceFileImportResult {
  title: string;
  content: string;
  type: 'file';
  origin: string;
  wordCount: number;
  fileType: 'text' | 'markdown' | 'csv' | 'json' | 'pdf' | 'docx';
  warnings: string[];
}

export class SourceFileImportError extends Error {
  constructor(message: string, public code: 'unsupported' | 'too-large' | 'empty') {
    super(message);
    this.name = 'SourceFileImportError';
  }
}

const extensionFor = (file: File) => file.name.split('.').pop()?.toLowerCase() || '';

function detectFileType(file: File): SourceFileImportResult['fileType'] | null {
  const extension = extensionFor(file);
  const mime = file.type.toLowerCase();

  if (['txt'].includes(extension) || mime === 'text/plain') return 'text';
  if (['md', 'markdown'].includes(extension) || mime === 'text/markdown') return 'markdown';
  if (extension === 'csv' || mime === 'text/csv') return 'csv';
  if (extension === 'json' || mime === 'application/json') return 'json';
  if (extension === 'pdf' || mime === 'application/pdf') return 'pdf';
  if (
    extension === 'docx' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }
  if (mime.startsWith('text/')) return 'text';
  return null;
}

function cleanExtractedText(raw: string) {
  return raw
    .replace(/\r\n/g, '\n')
    .replaceAll(String.fromCharCode(0), '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}

function finalizeImport(file: File, fileType: SourceFileImportResult['fileType'], rawContent: string, warnings: string[] = []): SourceFileImportResult {
  let content = cleanExtractedText(rawContent);
  if (!content) {
    throw new SourceFileImportError(i18n.t('libraryPage.fileEmpty'), 'empty');
  }
  if (content.length > MAX_EXTRACTED_CHARS) {
    let cut = MAX_EXTRACTED_CHARS;
    const finalCodeUnit = content.charCodeAt(cut - 1);
    if (finalCodeUnit >= 0xD800 && finalCodeUnit <= 0xDBFF) cut -= 1;
    content = content.slice(0, cut).trim();
    warnings.push(i18n.t('libraryPage.warningTruncated'));
  }

  const wordCount = content.split(/\s+/).filter(Boolean).length;
  if (wordCount < 25) {
    warnings.push(i18n.t('libraryPage.warningShort'));
  }

  return {
    title: file.name.replace(/\.[^.]+$/, '') || file.name,
    content,
    type: 'file',
    origin: file.name,
    wordCount,
    fileType,
    warnings,
  };
}

async function readTextLikeFile(file: File, fileType: SourceFileImportResult['fileType']) {
  const text = await file.text();
  if (fileType !== 'json') return finalizeImport(file, fileType, text);

  try {
    const parsed = JSON.parse(text) as unknown;
    return finalizeImport(file, fileType, JSON.stringify(parsed, null, 2));
  } catch {
    return finalizeImport(file, fileType, text, [i18n.t('libraryPage.warningInvalidJson')]);
  }
}

async function readDocxFile(file: File) {
  const mammoth = await import('mammoth');
  const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  // The reader's own notes are English and technical, such as an unknown paragraph style.
  return finalizeImport(file, 'docx', result.value, result.messages?.length ? [i18n.t('libraryPage.warningDocx')] : []);
}

async function readPdfFile(file: File) {
  type PdfjsModule = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
  let pdfLoadingTask: ReturnType<PdfjsModule['getDocument']> | undefined;
  let pdfDocument: Awaited<ReturnType<PdfjsModule['getDocument']>['promise']> | undefined;
  try {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

    pdfLoadingTask = pdfjs.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      useWorkerFetch: false,
    });
    pdfDocument = await pdfLoadingTask.promise;

    const pages: string[] = [];
    const maxPages = Math.min(pdfDocument.numPages, 80);
    for (let pageNumber = 1; pageNumber <= maxPages; pageNumber += 1) {
      const page = await pdfDocument.getPage(pageNumber);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ');
      pages.push(pageText);
      page.cleanup();
    }

    const warnings = pdfDocument.numPages > maxPages
      ? [i18n.t('libraryPage.warningPdfPages', { pages: pdfDocument.numPages, imported: maxPages })]
      : [];
    return finalizeImport(file, 'pdf', pages.join('\n\n'), warnings);
  } finally {
    await pdfLoadingTask?.destroy();
  }
}

export async function importSourceFile(file: File): Promise<SourceFileImportResult> {
  if (file.size > MAX_FILE_BYTES) {
    throw new SourceFileImportError(i18n.t('libraryPage.fileTooLarge', { megabytes: MAX_FILE_BYTES / 1_000_000 }), 'too-large');
  }

  const fileType = detectFileType(file);
  if (!fileType) {
    throw new SourceFileImportError(i18n.t('libraryPage.fileUnsupported'), 'unsupported');
  }

  if (fileType === 'pdf') return readPdfFile(file);
  if (fileType === 'docx') return readDocxFile(file);
  return readTextLikeFile(file, fileType);
}
