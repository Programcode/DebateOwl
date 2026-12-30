// Draws an exported result as an A4 PDF that prints well: black on white, no filled boxes.
import { jsPDF } from 'jspdf';
import liberationSansBoldUrl from 'pdfjs-dist/standard_fonts/LiberationSans-Bold.ttf?url';
import liberationSansRegularUrl from 'pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf?url';
import site from '@/config/site.json';
import type { ExportDocument } from './document';

const FONT = 'LiberationSans';
const MARGIN = 22;
const BOTTOM = 20;
const INK = [15, 23, 42] as const;
const GREY = [100, 116, 139] as const;
const BLUE = [29, 78, 216] as const;
/** Line height in mm for a font size in points. */
const lineHeight = (size: number) => size * 0.3528 * 1.4;

function binaryString(bytes: Uint8Array): string {
  let value = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) value += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return value;
}

// jsPDF's own fonts have no ő or ű.
async function installFonts(doc: jsPDF): Promise<void> {
  await Promise.all(([['normal', liberationSansRegularUrl], ['bold', liberationSansBoldUrl]] as const).map(async ([style, url]) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load the PDF font (${response.status})`);
    doc.addFileToVFS(`${FONT}-${style}.ttf`, binaryString(new Uint8Array(await response.arrayBuffer())));
    doc.addFont(`${FONT}-${style}.ttf`, FONT, style);
  }));
}

export async function pdfBlob({ title, subtitle, blocks }: ExportDocument): Promise<Blob> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  await installFonts(doc);
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const width = pageWidth - MARGIN * 2;
  let y = MARGIN;

  const font = (size: number, style: 'normal' | 'bold', color: readonly [number, number, number]) => {
    doc.setFont(FONT, style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };
  const room = (height: number) => {
    if (y + height <= pageHeight - BOTTOM) return;
    doc.addPage();
    y = MARGIN;
  };
  // Every line is placed on its own, so no text ever runs off the side or the bottom of a page.
  const write = (value: string, size: number, style: 'normal' | 'bold', color: readonly [number, number, number], indent = 0) => {
    font(size, style, color);
    for (const line of doc.splitTextToSize(value, width - indent) as string[]) {
      room(lineHeight(size));
      doc.text(line, MARGIN + indent, y + lineHeight(size) * 0.75);
      y += lineHeight(size);
    }
  };
  /** "Label: text", with the label in bold on the first line. */
  const labelled = (label: string, value: string, size: number) => {
    font(size, 'bold', INK);
    const lead = `${label}: `;
    const leadWidth = doc.getTextWidth(lead);
    if (leadWidth > width / 2) {
      write(lead.trim(), size, 'bold', INK);
      write(value, size, 'normal', INK);
      return;
    }
    font(size, 'normal', INK);
    const words = value.split(/\s+/);
    let first = '';
    while (words.length && leadWidth + doc.getTextWidth(first ? `${first} ${words[0]}` : words[0]) <= width) first = first ? `${first} ${words.shift()}` : words.shift()!;
    room(lineHeight(size));
    const baseline = y + lineHeight(size) * 0.75;
    doc.text(first, MARGIN + leadWidth, baseline);
    font(size, 'bold', INK);
    doc.text(lead, MARGIN, baseline);
    y += lineHeight(size);
    if (words.length) write(words.join(' '), size, 'normal', INK);
  };

  write(title, 18, 'bold', INK);
  y += 1.5;
  write(subtitle, 10.5, 'normal', GREY);
  y += 3;

  for (const block of blocks) {
    if ('heading' in block) {
      // A heading stays with the first lines under it.
      room(28);
      y += 5;
      write(block.heading, 14, 'bold', BLUE);
      y += 1.5;
    } else if ('subheading' in block) {
      room(20);
      y += 2;
      write(block.subheading, 11.5, 'bold', INK);
      y += 0.8;
    } else if ('list' in block) {
      for (const item of block.list) {
        room(lineHeight(11));
        font(11, 'normal', INK);
        doc.text('•', MARGIN, y + lineHeight(11) * 0.75);
        write(item, 11, 'normal', INK, 5);
        y += 1;
      }
      y += 1;
    } else {
      if (block.label) labelled(block.label, block.text, 11);
      else write(block.text, 11, 'normal', INK);
      y += 2;
    }
  }

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    font(8.5, 'normal', GREY);
    doc.text(site.product, MARGIN, pageHeight - 10);
    doc.text(`${page} / ${pages}`, pageWidth - MARGIN, pageHeight - 10, { align: 'right' });
  }
  return doc.output('blob');
}
