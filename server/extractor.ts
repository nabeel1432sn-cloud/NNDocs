import { extractText } from 'unpdf';
import mammoth from 'mammoth';
import JSZip from 'jszip';
import crypto from 'node:crypto';
import type { DocumentChunk, RagDocument } from '../src/types/rag.ts';
import { buildPdfFromText } from './pdfConverter.ts';

export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
export const ALLOWED_EXTENSIONS = ['.pdf', '.txt', '.md', '.csv', '.json'] as const;
export const CONVERTIBLE_EXTENSIONS = [
  '.docx',
  '.pptx',
  '.xlsx',
  '.odt',
  '.html',
  '.htm',
  '.xml',
  '.rtf',
  '.tsv',
  '.log',
  '.yaml',
  '.yml',
  '.ini',
  '.conf',
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.py',
  '.java',
  '.c',
  '.cpp',
  '.cs',
  '.go',
  '.rs',
  '.sql',
  '.sh',
] as const;

export const CHUNK_SIZE_CHARS = 680;
export const CHUNK_OVERLAP_CHARS = 120;
const MAX_EXTRACTED_TEXT_CHARS = 2_000_000;

export class FileValidationError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, code = 'INVALID_FILE', statusCode = 400) {
    super(message);
    this.name = 'FileValidationError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function getExtension(filename: string): string {
  const clean = filename.trim().toLowerCase();
  const lastDot = clean.lastIndexOf('.');
  if (lastDot === -1) return '';
  return clean.slice(lastDot);
}

export function sanitizeDisplayFilename(raw: string): string {
  const base = raw.split(/[\\/]/).pop() || 'document.txt';
  return base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').slice(0, 140) || 'document.txt';
}

export function replaceExtWithPdf(filename: string): string {
  const ext = getExtension(filename);
  const base = ext ? filename.slice(0, -ext.length) : filename;
  const cleaned = base.replace(/\.+$/, '').trim() || 'document';
  return `${cleaned.slice(0, 130)}.pdf`;
}

export function deriveTitleFromFilename(filename: string): string {
  const ext = getExtension(filename);
  const withoutExt = ext ? filename.slice(0, -ext.length) : filename;
  const spaced = withoutExt.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return spaced.length > 0 ? spaced.slice(0, 90) : 'Untitled Document';
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    });
}

function formatDelimitedAsReadableText(raw: string, delimiter: ',' | '\t'): string {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return '';

  const parseRow = (row: string): string[] => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < row.length; i += 1) {
      const ch = row[i];
      if (ch === '"') {
        if (inQuotes && row[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  };

  const headers = parseRow(lines[0]);
  if (lines.length === 1) return headers.join(', ');
  return lines
    .slice(1)
    .map((line, idx) => {
      const cols = parseRow(line);
      const pairs = headers
        .map((header, colIdx) => `${header || `Column ${colIdx + 1}`}: ${cols[colIdx] ?? ''}`)
        .join(' | ');
      return `Row ${idx + 1}: ${pairs}`;
    })
    .join('\n');
}

function stripHtmlToText(raw: string): string {
  return decodeXmlEntities(
    raw
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<\/(p|div|h[1-6]|li|tr|section|article|header|footer|br)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  );
}

function stripRtfToText(raw: string): string {
  return raw
    .replace(/\\par[d]?/g, '\n')
    .replace(/\\line/g, '\n')
    .replace(/\\tab/g, '\t')
    .replace(/\\'[0-9a-fA-F]{2}/g, (match) => {
      const code = parseInt(match.slice(2), 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/\{\\[^{}]*\}/g, ' ')
    .replace(/\\[a-zA-Z]+-?\d* ?/g, '')
    .replace(/[{}]/g, '');
}

async function extractTextFromDocx(buffer: Buffer, filename: string): Promise<string> {
  try {
    const result = await mammoth.extractRawText({ buffer });
    return result.value || '';
  } catch {
    throw new FileValidationError(
      `Could not convert "${filename}". The Word document may be corrupted or encrypted.`,
      'DOCX_PARSE_FAILED',
      422
    );
  }
}

async function extractTextFromPptx(buffer: Buffer, filename: string): Promise<string> {
  try {
    const zip = await JSZip.loadAsync(buffer);
    const slideNames = Object.keys(zip.files)
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort((a, b) => {
        const na = parseInt(a.match(/slide(\d+)/i)?.[1] ?? '0', 10);
        const nb = parseInt(b.match(/slide(\d+)/i)?.[1] ?? '0', 10);
        return na - nb;
      });

    if (slideNames.length === 0) return '';
    const sections: string[] = [];
    let totalChars = 0;

    for (const slideName of slideNames) {
      const xml = await zip.files[slideName].async('text');
      const slideNum = slideName.match(/slide(\d+)/i)?.[1] ?? '?';
      const texts = Array.from(xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)).map((m) =>
        decodeXmlEntities(m[1]).trim()
      );
      const joined = texts.filter(Boolean).join(' ');
      if (joined) {
        const block = `# Slide ${slideNum}\n${joined}`;
        totalChars += block.length;
        if (totalChars > MAX_EXTRACTED_TEXT_CHARS) break;
        sections.push(block);
      }
    }
    return sections.join('\n\n');
  } catch {
    throw new FileValidationError(
      `Could not convert "${filename}". The PowerPoint file may be corrupted or encrypted.`,
      'PPTX_PARSE_FAILED',
      422
    );
  }
}

async function extractTextFromXlsx(buffer: Buffer, filename: string): Promise<string> {
  try {
    const zip = await JSZip.loadAsync(buffer);
    const sharedStrings: string[] = [];
    const ssFile = zip.files['xl/sharedStrings.xml'];
    if (ssFile) {
      const ssXml = await ssFile.async('text');
      const siBlocks = ssXml.match(/<si[\s\S]*?<\/si>/g) ?? [];
      for (const si of siBlocks) {
        const parts = Array.from(si.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)).map((m) =>
          decodeXmlEntities(m[1])
        );
        sharedStrings.push(parts.join(''));
      }
    }

    const sheetNames = Object.keys(zip.files)
      .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
      .sort((a, b) => {
        const na = parseInt(a.match(/sheet(\d+)/i)?.[1] ?? '0', 10);
        const nb = parseInt(b.match(/sheet(\d+)/i)?.[1] ?? '0', 10);
        return na - nb;
      });

    const sections: string[] = [];
    let totalChars = 0;

    for (const sheetName of sheetNames) {
      const sheetNum = sheetName.match(/sheet(\d+)/i)?.[1] ?? '?';
      const xml = await zip.files[sheetName].async('text');
      const rows = xml.match(/<row[\s\S]*?<\/row>/g) ?? [];
      const rowLines: string[] = [];

      for (const row of rows) {
        const cells = Array.from(row.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g));
        const values: string[] = [];
        for (const [, attrs, inner] of cells) {
          const isShared = /\bt="s"/.test(attrs);
          const isInline = /\bt="inlineStr"/.test(attrs);
          if (isInline) {
            const tMatch = inner.match(/<t[^>]*>([\s\S]*?)<\/t>/);
            if (tMatch) values.push(decodeXmlEntities(tMatch[1]).trim());
          } else {
            const vMatch = inner.match(/<v[^>]*>([\s\S]*?)<\/v>/);
            if (vMatch) {
              const rawVal = decodeXmlEntities(vMatch[1]).trim();
              if (isShared) {
                const idx = parseInt(rawVal, 10);
                values.push((sharedStrings[idx] ?? '').trim());
              } else {
                values.push(rawVal);
              }
            }
          }
        }
        const nonEmpty = values.filter(Boolean);
        if (nonEmpty.length > 0) rowLines.push(nonEmpty.join(' | '));
      }

      if (rowLines.length > 0) {
        const block = `# Sheet ${sheetNum}\n${rowLines.join('\n')}`;
        totalChars += block.length;
        if (totalChars > MAX_EXTRACTED_TEXT_CHARS) break;
        sections.push(block);
      }
    }
    return sections.join('\n\n');
  } catch {
    throw new FileValidationError(
      `Could not convert "${filename}". The Excel spreadsheet may be corrupted or encrypted.`,
      'XLSX_PARSE_FAILED',
      422
    );
  }
}

async function extractTextFromOdt(buffer: Buffer, filename: string): Promise<string> {
  try {
    const zip = await JSZip.loadAsync(buffer);
    const contentFile = zip.files['content.xml'];
    if (!contentFile) return '';
    const xml = await contentFile.async('text');
    return stripHtmlToText(xml);
  } catch {
    throw new FileValidationError(
      `Could not convert "${filename}". The ODT document may be corrupted or encrypted.`,
      'ODT_PARSE_FAILED',
      422
    );
  }
}

async function extractConvertibleText(
  buffer: Buffer,
  ext: string,
  safeFilename: string
): Promise<string> {
  if (ext === '.docx') return extractTextFromDocx(buffer, safeFilename);
  if (ext === '.pptx') return extractTextFromPptx(buffer, safeFilename);
  if (ext === '.xlsx') return extractTextFromXlsx(buffer, safeFilename);
  if (ext === '.odt') return extractTextFromOdt(buffer, safeFilename);
  if (ext === '.html' || ext === '.htm' || ext === '.xml') {
    return stripHtmlToText(buffer.toString('utf8'));
  }
  if (ext === '.rtf') {
    return stripRtfToText(buffer.toString('utf8'));
  }
  if (ext === '.tsv') {
    return formatDelimitedAsReadableText(buffer.toString('utf8'), '\t');
  }
  return buffer.toString('utf8');
}

export interface ExtractedUploadResult {
  text: string;
  fileType: RagDocument['fileType'];
  safeFilename: string;
  originalFilename: string;
  convertedFrom?: string;
  convertedPdfBuffer?: Buffer;
  effectiveSizeBytes: number;
}

export async function extractTextFromUpload(
  buffer: Buffer,
  originalFilename: string,
  mimeType?: string,
  options?: { autoConvertToPdf?: boolean; titleOverride?: string }
): Promise<ExtractedUploadResult> {
  const autoConvertToPdf = options?.autoConvertToPdf !== false;
  const safeFilename = sanitizeDisplayFilename(originalFilename);
  const ext = getExtension(safeFilename);
  const lowerMime = (mimeType || '').toLowerCase();

  const isPdfByMime = !ext && lowerMime === 'application/pdf';
  const effectiveExt = isPdfByMime ? '.pdf' : ext;

  const isNative = ALLOWED_EXTENSIONS.includes(
    effectiveExt as (typeof ALLOWED_EXTENSIONS)[number]
  );
  const isConvertible = CONVERTIBLE_EXTENSIONS.includes(
    effectiveExt as (typeof CONVERTIBLE_EXTENSIONS)[number]
  );

  if (buffer.length === 0) {
    throw new FileValidationError(
      `The file "${safeFilename}" is empty. Please upload a document containing readable text.`,
      'EMPTY_FILE',
      400
    );
  }

  if (buffer.length > MAX_FILE_SIZE_BYTES) {
    throw new FileValidationError(
      `The file "${safeFilename}" exceeds the 10 MB upload limit.`,
      'FILE_TOO_LARGE',
      413
    );
  }

  if (!isNative && !(autoConvertToPdf && isConvertible)) {
    const supportedList = isConvertible
      ? 'Auto-convert to PDF is currently turned off. Re-enable it to convert this file, or upload a PDF (.pdf), TXT (.txt), MD (.md), CSV (.csv), or JSON (.json) file.'
      : `Unsupported file format "${ext || mimeType || 'unknown'}". Supported directly: PDF, TXT, MD, CSV, JSON. Auto-convertible to PDF: DOCX, PPTX, XLSX, ODT, HTML, RTF, XML, TSV, LOG, YAML, and common code files.`;
    throw new FileValidationError(supportedList, 'UNSUPPORTED_FILE_TYPE', 400);
  }

  // Handle auto-conversion of unsupported document formats -> real PDF
  if (!isNative && isConvertible) {
    const rawExtracted = await extractConvertibleText(buffer, effectiveExt, safeFilename);
    const normalized = normalizeText(rawExtracted).slice(0, MAX_EXTRACTED_TEXT_CHARS);

    if (normalized.length < 20) {
      throw new FileValidationError(
        `Could not extract enough readable text from "${safeFilename}" (${effectiveExt}) to convert to PDF (minimum 20 characters).`,
        'INSUFFICIENT_TEXT',
        422
      );
    }

    const pdfFilename = replaceExtWithPdf(safeFilename);
    const pdfTitle =
      options?.titleOverride?.trim() || deriveTitleFromFilename(safeFilename);

    let convertedPdfBuffer: Buffer;
    try {
      convertedPdfBuffer = await buildPdfFromText({
        title: pdfTitle,
        sourceFilename: safeFilename,
        originalExt: effectiveExt,
        text: normalized,
      });
    } catch {
      throw new FileValidationError(
        `Failed to generate a PDF from "${safeFilename}". Please try exporting it as PDF directly.`,
        'PDF_CONVERSION_FAILED',
        500
      );
    }

    return {
      text: normalized,
      fileType: 'pdf',
      safeFilename: pdfFilename,
      originalFilename: safeFilename,
      convertedFrom: effectiveExt,
      convertedPdfBuffer,
      effectiveSizeBytes: convertedPdfBuffer.length,
    };
  }

  // Native formats
  let text = '';
  let fileType: RagDocument['fileType'] = 'txt';

  if (effectiveExt === '.pdf') {
    fileType = 'pdf';
    // Per PDF spec, %PDF- header may appear within the first 1024 bytes
    const prefix = buffer.subarray(0, 1024).toString('latin1');
    if (!prefix.includes('%PDF-')) {
      throw new FileValidationError(
        `"${safeFilename}" does not appear to be a valid PDF file. Please verify the file and try again.`,
        'CORRUPT_PDF',
        400
      );
    }
    try {
      const result = await extractText(new Uint8Array(buffer), { mergePages: true });
      text = typeof result.text === 'string' ? result.text : String(result.text ?? '');
    } catch (parseErr) {
      const errMsg = parseErr instanceof Error ? parseErr.message.toLowerCase() : '';
      const detail = errMsg.includes('password')
        ? 'The PDF is password-protected. Please remove the password and try again.'
        : 'The PDF may be corrupted or use an unsupported encoding.';
      throw new FileValidationError(
        `Could not read text from "${safeFilename}". ${detail}`,
        'PDF_PARSE_FAILED',
        422
      );
    }
  } else if (effectiveExt === '.md') {
    fileType = 'md';
    text = buffer.toString('utf8');
  } else if (effectiveExt === '.csv') {
    fileType = 'csv';
    text = formatDelimitedAsReadableText(buffer.toString('utf8'), ',');
  } else if (effectiveExt === '.json') {
    fileType = 'json';
    try {
      const parsed = JSON.parse(buffer.toString('utf8'));
      text = JSON.stringify(parsed, null, 2);
    } catch {
      throw new FileValidationError(
        `"${safeFilename}" contains invalid JSON syntax and could not be indexed.`,
        'INVALID_JSON',
        400
      );
    }
  } else {
    fileType = 'txt';
    text = buffer.toString('utf8');
  }

  const normalized = normalizeText(text).slice(0, MAX_EXTRACTED_TEXT_CHARS);
  if (normalized.length < 20) {
    throw new FileValidationError(
      effectiveExt === '.pdf'
        ? `"${safeFilename}" contains little or no selectable text. Scanned image-only PDFs require OCR before uploading.`
        : `"${safeFilename}" does not contain enough readable text to index (minimum 20 characters).`,
      'INSUFFICIENT_TEXT',
      422
    );
  }

  return {
    text: normalized,
    fileType,
    safeFilename,
    originalFilename: safeFilename,
    effectiveSizeBytes: buffer.length,
  };
}

export function normalizeText(raw: string): string {
  return raw
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function detectHeading(paragraph: string): string | null {
  const firstLine = paragraph.split('\n')[0]?.trim() ?? '';
  if (!firstLine) return null;
  if (firstLine.startsWith('#')) {
    return firstLine.replace(/^#+\s*/, '').trim().slice(0, 80);
  }
  if (/^\d+\.\s+[A-Z][^\n]{2,68}$/.test(firstLine) && !firstLine.endsWith('.')) {
    return firstLine.slice(0, 80);
  }
  return null;
}

export function chunkDocument(
  docId: string,
  docTitle: string,
  rawText: string,
  chunkSize = CHUNK_SIZE_CHARS,
  overlap = CHUNK_OVERLAP_CHARS
): DocumentChunk[] {
  const text = normalizeText(rawText);
  if (!text) return [];

  const paragraphs = text.split(/\n{2,}/);
  const chunks: DocumentChunk[] = [];
  let activeHeading = 'Overview';
  let buffer = '';
  let bufferStart = 0;
  let cursor = 0;

  const pushChunk = (content: string, start: number, end: number, heading: string) => {
    const trimmed = content.trim();
    if (trimmed.length < 15) return;
    const index = chunks.length;
    chunks.push({
      id: `${docId}-c${index}-${crypto.createHash('sha1').update(`${index}:${start}:${trimmed.slice(0, 40)}`).digest('hex').slice(0, 6)}`,
      docId,
      docTitle,
      index,
      text: trimmed,
      charStart: start,
      charEnd: end,
      sectionHeading: heading || 'General',
    });
  };

  for (const para of paragraphs) {
    const heading = detectHeading(para);
    const paraStart = text.indexOf(para, cursor);
    const actualStart = paraStart >= 0 ? paraStart : cursor;
    cursor = actualStart + para.length;

    if (buffer && buffer.length + para.length + 2 > chunkSize) {
      pushChunk(buffer, bufferStart, bufferStart + buffer.length, activeHeading);
      if (heading) activeHeading = heading;

      let tail = '';
      if (overlap > 0 && buffer.length > overlap) {
        const rawTail = buffer.slice(-overlap);
        const spaceIdx = rawTail.indexOf(' ');
        tail = spaceIdx >= 0 ? rawTail.slice(spaceIdx + 1) : rawTail;
      }

      buffer = tail ? `${tail}\n\n${para}` : para;
      bufferStart = Math.max(0, actualStart - (tail ? tail.length + 2 : 0));
    } else {
      if (!buffer && heading) activeHeading = heading;
      else if (heading && !buffer.trim()) activeHeading = heading;
      if (!buffer) bufferStart = actualStart;
      buffer = buffer ? `${buffer}\n\n${para}` : para;
      if (heading && buffer === para) activeHeading = heading;
    }

    while (buffer.length > chunkSize * 1.35) {
      let splitAt = buffer.lastIndexOf('. ', chunkSize);
      if (splitAt < chunkSize * 0.45) splitAt = buffer.lastIndexOf(' ', chunkSize);
      if (splitAt < chunkSize * 0.35) splitAt = chunkSize;
      else splitAt += 1;

      const slice = buffer.slice(0, splitAt).trim();
      pushChunk(slice, bufferStart, bufferStart + splitAt, activeHeading);
      const nextStartOffset = Math.max(0, splitAt - overlap);
      buffer = buffer.slice(nextStartOffset).trim();
      bufferStart += nextStartOffset;
    }
  }

  if (buffer.trim()) {
    pushChunk(buffer, bufferStart, bufferStart + buffer.length, activeHeading);
  }

  return chunks;
}
