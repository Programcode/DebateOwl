// Writes an exported result as a Word document with real headings and lists, so it can be restyled.
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import type { ExportBlock, ExportDocument } from './document';

function paragraphs(block: ExportBlock): Paragraph[] {
  if ('heading' in block) return [new Paragraph({ text: block.heading, heading: HeadingLevel.HEADING_1 })];
  if ('subheading' in block) return [new Paragraph({ text: block.subheading, heading: HeadingLevel.HEADING_2 })];
  if ('list' in block) return block.list.map((item) => new Paragraph({ text: item, bullet: { level: 0 } }));
  return [new Paragraph({ children: [...(block.label ? [new TextRun({ text: `${block.label}: `, bold: true })] : []), new TextRun(block.text)] })];
}

export async function docxBlob({ title, subtitle, blocks }: ExportDocument): Promise<Blob> {
  const heading = (size: number, color: string, before: number) => ({ run: { size, bold: true, color }, paragraph: { spacing: { before, after: 80 }, keepNext: true } });
  return Packer.toBlob(new Document({
    title,
    // Sizes are in half points.
    styles: {
      default: {
        document: { run: { font: 'Calibri', size: 24 }, paragraph: { spacing: { after: 120, line: 276 } } },
        title: { run: { size: 40, bold: true }, paragraph: { spacing: { after: 60 } } },
        heading1: heading(30, '1D4ED8', 320),
        heading2: heading(25, '0F172A', 160),
      },
    },
    sections: [{
      children: [
        new Paragraph({ text: title, heading: HeadingLevel.TITLE }),
        new Paragraph({ children: [new TextRun({ text: subtitle, color: '64748B', size: 21 })] }),
        ...blocks.flatMap(paragraphs),
      ],
    }],
  }));
}
