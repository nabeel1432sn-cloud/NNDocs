import fs from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export const CONVERTED_DIR = process.env.VERCEL
  ? path.resolve('/tmp', 'nndocs-data', 'converted')
  : path.resolve(process.cwd(), 'data', 'converted');
const SAFE_DOC_ID_REGEX = /^doc-[a-f0-9-]{8,64}$/i;

function sanitizeForWinAnsi(input: string): string {
  return input
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201C|\u201D/g, '"')
    .replace(/\u2013|\u2014/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/\u20B9/g, 'INR ')
    .replace(/\t/g, '    ')
    // Replace characters outside WinAnsi printable range so pdf-lib never throws
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

function wrapTextLine(
  text: string,
  font: Awaited<ReturnType<PDFDocument['embedFont']>>,
  fontSize: number,
  maxWidth: number
): string[] {
  const clean = text.trimEnd();
  if (!clean) return [''];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
      continue;
    }

    if (current) {
      lines.push(current);
      current = '';
    }

    // Handle a single very long token exceeding maxWidth
    if (font.widthOfTextAtSize(word, fontSize) <= maxWidth) {
      current = word;
    } else {
      let chunk = '';
      for (const ch of word) {
        const nextChunk = chunk + ch;
        if (font.widthOfTextAtSize(nextChunk, fontSize) <= maxWidth) {
          chunk = nextChunk;
        } else {
          if (chunk) lines.push(chunk);
          chunk = ch;
        }
      }
      current = chunk;
    }
  }

  if (current) lines.push(current);
  return lines;
}

export async function buildPdfFromText(params: {
  title: string;
  sourceFilename: string;
  originalExt: string;
  text: string;
}): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const safeTitle = sanitizeForWinAnsi(params.title || 'Converted Document').slice(0, 120);
  const safeSource = sanitizeForWinAnsi(params.sourceFilename || 'document').slice(0, 140);

  pdfDoc.setTitle(safeTitle);
  pdfDoc.setSubject(`Auto-converted from ${params.originalExt} to PDF`);
  pdfDoc.setCreator('NNDocs RAG Assistant');
  pdfDoc.setProducer('pdf-lib');

  const bodyFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28; // A4 width (pt)
  const pageHeight = 841.89; // A4 height (pt)
  const marginX = 50;
  const marginTop = 56;
  const marginBottom = 54;
  const contentWidth = pageWidth - marginX * 2;
  const bodySize = 10.5;
  const bodyLineHeight = 15;

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight - marginTop;

  // Header on page 1
  const titleLines = wrapTextLine(safeTitle, boldFont, 16, contentWidth).slice(0, 3);
  for (const line of titleLines) {
    page.drawText(line, {
      x: marginX,
      y: cursorY,
      size: 16,
      font: boldFont,
      color: rgb(0.06, 0.09, 0.16),
    });
    cursorY -= 21;
  }

  const metaLine = sanitizeForWinAnsi(
    `Converted automatically from ${params.originalExt.toUpperCase()} (${safeSource})`
  );
  page.drawText(metaLine.slice(0, 100), {
    x: marginX,
    y: cursorY,
    size: 8.5,
    font: bodyFont,
    color: rgb(0.39, 0.45, 0.55),
  });
  cursorY -= 14;

  page.drawLine({
    start: { x: marginX, y: cursorY },
    end: { x: pageWidth - marginX, y: cursorY },
    thickness: 0.75,
    color: rgb(0.88, 0.91, 0.94),
  });
  cursorY -= 20;

  // Body lines (cap to avoid runaway PDFs from massive logs)
  const safeBody = sanitizeForWinAnsi(params.text);
  const rawLines = safeBody.split('\n');
  const maxPages = 120;

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      cursorY -= 8;
      if (cursorY < marginBottom && pdfDoc.getPageCount() < maxPages) {
        page = pdfDoc.addPage([pageWidth, pageHeight]);
        cursorY = pageHeight - marginTop;
      }
      continue;
    }

    const isHeading = trimmed.startsWith('#');
    const displayLine = isHeading ? trimmed.replace(/^#+\s*/, '') : trimmed;
    const font = isHeading ? boldFont : bodyFont;
    const size = isHeading ? 12 : bodySize;
    const lineHeight = isHeading ? 17 : bodyLineHeight;

    const wrapped = wrapTextLine(displayLine, font, size, contentWidth);
    for (const line of wrapped) {
      if (cursorY < marginBottom) {
        if (pdfDoc.getPageCount() >= maxPages) break;
        page = pdfDoc.addPage([pageWidth, pageHeight]);
        cursorY = pageHeight - marginTop;
      }
      page.drawText(line, {
        x: marginX,
        y: cursorY,
        size,
        font,
        color: isHeading ? rgb(0.06, 0.09, 0.16) : rgb(0.12, 0.16, 0.23),
      });
      cursorY -= lineHeight;
    }
    if (isHeading) cursorY -= 3;
    if (pdfDoc.getPageCount() >= maxPages && cursorY < marginBottom) break;
  }

  // Footer page numbers
  const pages = pdfDoc.getPages();
  const total = pages.length;
  pages.forEach((p, idx) => {
    const label = `Page ${idx + 1} of ${total}`;
    const width = bodyFont.widthOfTextAtSize(label, 8.5);
    p.drawText(label, {
      x: pageWidth - marginX - width,
      y: 28,
      size: 8.5,
      font: bodyFont,
      color: rgb(0.45, 0.5, 0.58),
    });
  });

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}

export function resolveSafeConvertedPath(docId: string): string | null {
  if (!SAFE_DOC_ID_REGEX.test(docId)) return null;
  const resolved = path.resolve(CONVERTED_DIR, `${docId}.pdf`);
  if (!resolved.startsWith(CONVERTED_DIR + path.sep)) return null;
  return resolved;
}

export async function saveConvertedPdf(docId: string, pdfBuffer: Buffer): Promise<string | null> {
  const target = resolveSafeConvertedPath(docId);
  if (!target) return null;
  await fs.mkdir(CONVERTED_DIR, { recursive: true });
  await fs.writeFile(target, pdfBuffer);
  return target;
}

export async function deleteConvertedPdf(docId: string): Promise<void> {
  const target = resolveSafeConvertedPath(docId);
  if (!target) return;
  try {
    await fs.unlink(target);
  } catch {
    // Missing file is fine on delete
  }
}
