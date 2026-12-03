import { SecurityViolationError } from '@codx/shared';
import pdfParse from 'pdf-parse';
import { extractRawText } from 'mammoth';
import { load as loadXml } from 'cheerio';
import JSZip from 'jszip';

export type SupportedMimeType =
  | 'application/pdf'
  | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  | 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  | 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  | 'text/plain'
  | 'text/markdown'
  | 'text/csv'
  | 'application/json';

export interface ExtractionResult {
  text: string;
  metadata: {
    pageCount?: number;
    sheetCount?: number;
    slideCount?: number;
    author?: string;
    createdAt?: string;
    modifiedAt?: string;
  };
  warnings: string[];
}

export interface ExtractionOptions {
  maxFileSizeBytes?: number;
  maxTextLength?: number;
  password?: string;
}

const DEFAULT_MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB
const DEFAULT_MAX_TEXT_LENGTH = 100_000; // 100 KB text

// XLSX extraction (jszip + cheerio). The previous implementation used the
// `xlsx` (SheetJS) npm package, which ships known high-severity advisories
// with no fixed release on npm. It is replaced here with jszip (ZIP reader)
// and cheerio (XML reader) — both already used elsewhere in this package —
// so untrusted spreadsheets never reach a vulnerable parser. The explicit
// expanded-size budgets below guard against zip-bomb style inputs.
const MAX_ZIP_ENTRIES = 2_000;
const MAX_ENTRY_EXPANDED_BYTES = 100 * 1024 * 1024; // 100 MB per entry
const MAX_TOTAL_EXPANDED_BYTES = 256 * 1024 * 1024; // 256 MB per document
const MAX_SHEET_COLUMNS = 256; // column-padding cap; values beyond are appended

interface XlsxExtraction {
  text: string;
  sheetCount: number;
  warnings: string[];
}

/** Convert Excel column letters ("A", "AB", "XFD") to a 0-based index; -1 if invalid. */
function columnIndexFromLetters(letters: string): number {
  let index = 0;
  for (const ch of letters.toUpperCase()) {
    const code = ch.charCodeAt(0);
    if (code < 65 || code > 90) return -1;
    index = index * 26 + (code - 64);
    if (index > 16_384) return -1; // beyond Excel's XFD column cap
  }
  return index - 1;
}

/** Resolve a workbook relationship Target to a path inside the ZIP archive. */
function resolveWorkbookPath(target: string): string {
  const trimmed = target.replace(/^\/+/, '');
  return trimmed.startsWith('xl/') ? trimmed : `xl/${trimmed}`;
}

/**
 * Parse one worksheet's XML into CSV-style row strings. Shared-string cells
 * (`t="s"`) resolve through the shared-string table, `inlineStr` cells read
 * their `<is><t>` text, booleans map to TRUE/FALSE, everything else uses the
 * raw `<v>` value. Rows whose cells are all empty are skipped. Row parsing
 * stops once the accumulated characters exceed `rowBudget` (the caller then
 * truncates anyway, so no output is lost).
 */
function parseWorksheetRows(
  xml: string,
  sharedStrings: string[],
  rowBudget: number
): { rows: string[]; chars: number; truncated: boolean } {
  const $ = loadXml(xml, { xml: true });
  const rows: string[] = [];
  let acc = 0;
  let truncated = false;

  $('row').each((_, rowEl) => {
    if (truncated) return;
    const cells: { col: number; val: string }[] = [];
    let nextCol = 0;
    $(rowEl).children('c').each((_, cellEl) => {
      const ref = $(cellEl).attr('r');
      let col = nextCol;
      const letters = ref ? /^([A-Za-z]+)/.exec(ref)?.[1] : undefined;
      if (letters) {
        const parsed = columnIndexFromLetters(letters);
        if (parsed >= 0) col = parsed;
      }
      nextCol = col + 1;

      const cellType = $(cellEl).attr('t');
      let val: string;
      if (cellType === 'inlineStr') {
        val = $(cellEl).children('is').find('t').text();
      } else {
        const raw = $(cellEl).children('v').text();
        if (cellType === 's') {
          const idx = Number(raw.trim());
          val = Number.isInteger(idx) && idx >= 0 ? (sharedStrings[idx] ?? '') : '';
        } else if (cellType === 'b') {
          val = raw.trim() === '1' ? 'TRUE' : 'FALSE';
        } else {
          val = raw;
        }
      }
      cells.push({ col, val });
    });

    if (cells.length === 0) return;
    cells.sort((a, b) => a.col - b.col);
    const parts: string[] = [];
    let cursor = 0;
    for (const cell of cells) {
      if (cell.col > MAX_SHEET_COLUMNS) {
        parts.push(cell.val); // beyond the padding cap: keep the text, skip alignment
        continue;
      }
      while (cursor < cell.col) {
        parts.push('');
        cursor += 1;
      }
      parts.push(cell.val);
      cursor = cell.col + 1;
    }
    if (!parts.some((p) => p !== '')) return;
    const line = parts.join(',');
    rows.push(line);
    acc += line.length;
    if (acc > rowBudget) truncated = true;
  });

  return { rows, chars: rows.join('\n').length, truncated };
}

async function extractXlsx(buffer: Buffer, maxTextLength: number): Promise<XlsxExtraction> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    // Not a ZIP archive: degrade to raw text so bad input never crashes the caller.
    const raw = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
    return {
      text: raw.slice(0, maxTextLength),
      sheetCount: 0,
      warnings: ['Input is not a valid XLSX (ZIP) archive; extracted raw bytes as text'],
    };
  }

  const entryNames = Object.keys(zip.files).filter((name) => !zip.files[name]?.dir);
  if (entryNames.length > MAX_ZIP_ENTRIES) {
    throw new SecurityViolationError(
      'EXTRACTION_FAILED',
      `XLSX archive contains ${entryNames.length} entries (maximum ${MAX_ZIP_ENTRIES})`
    );
  }

  const warnings: string[] = [];
  let expandedBytes = 0;
  let budgetExhausted = false;

  const readEntry = async (name: string): Promise<string | null> => {
    const entry = zip.files[name];
    if (!entry || entry.dir || budgetExhausted) return null;
    const claimed = (entry as unknown as { _data?: { uncompressedSize?: number } })._data
      ?.uncompressedSize;
    if (typeof claimed === 'number' && claimed >= 0) {
      if (claimed > MAX_ENTRY_EXPANDED_BYTES) {
        throw new SecurityViolationError(
          'FILE_TOO_LARGE',
          `XLSX entry ${name} expands to ${claimed} bytes (maximum ${MAX_ENTRY_EXPANDED_BYTES})`
        );
      }
      if (expandedBytes + claimed > MAX_TOTAL_EXPANDED_BYTES) {
        budgetExhausted = true;
        return null;
      }
      expandedBytes += claimed;
    }
    try {
      return await entry.async('string');
    } catch (err) {
      throw new SecurityViolationError(
        'EXTRACTION_FAILED',
        `Failed to read XLSX entry ${name}: ${(err as Error).message}`
      );
    }
  };

  const workbookXml = await readEntry('xl/workbook.xml');
  const relsXml = await readEntry('xl/_rels/workbook.xml.rels');
  const sharedXml = await readEntry('xl/sharedStrings.xml');

  const sharedStrings: string[] = [];
  if (sharedXml) {
    const $shared = loadXml(sharedXml, { xml: true });
    $shared('si').each((_, el) => {
      sharedStrings.push($shared(el).find('t').text());
    });
  }

  const sheetNames: string[] = [];
  const sheetRids: string[] = [];
  if (workbookXml) {
    const $workbook = loadXml(workbookXml, { xml: true });
    $workbook('sheet').each((_, el) => {
      sheetNames.push($workbook(el).attr('name') ?? '');
      sheetRids.push($workbook(el).attr('r:id') ?? '');
    });
  }

  const ridToTarget = new Map<string, string>();
  if (relsXml) {
    const $rels = loadXml(relsXml, { xml: true });
    $rels('Relationship').each((_, el) => {
      const id = $rels(el).attr('Id');
      const target = $rels(el).attr('Target');
      if (id && target) ridToTarget.set(id, target);
    });
  }

  const worksheetEntries = entryNames
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
    .sort((a, b) => {
      const na = Number(/sheet(\d+)\.xml$/.exec(a)?.[1] ?? '0');
      const nb = Number(/sheet(\d+)\.xml$/.exec(b)?.[1] ?? '0');
      return na - nb;
    });

  const planned: { name: string; path: string | null }[] = [];
  if (sheetNames.length > 0) {
    sheetNames.forEach((name, i) => {
      const rid = sheetRids[i];
      const target = rid ? ridToTarget.get(rid) : undefined;
      const path = target ? resolveWorkbookPath(target) : (worksheetEntries[i] ?? null);
      planned.push({ name: name || `Sheet${i + 1}`, path });
    });
  } else {
    worksheetEntries.forEach((path, i) => planned.push({ name: `Sheet${i + 1}`, path }));
  }

  const readable = planned.filter(
    (item): item is { name: string; path: string } => Boolean(item.path && zip.files[item.path])
  );

  const sections: string[] = [];
  let collected = 0;
  let budgetStopped = false;
  for (const item of readable) {
    if (budgetExhausted) {
      budgetStopped = true;
      break;
    }
    const xml = await readEntry(item.path);
    if (xml === null) {
      budgetStopped = true;
      break;
    }
    const parsed = parseWorksheetRows(xml, sharedStrings, maxTextLength);
    sections.push(`--- Sheet: ${item.name} ---\n${parsed.rows.join('\n')}`);
    collected += parsed.chars;
    // Remaining content would be cut by the final slice anyway.
    if (parsed.truncated || collected >= maxTextLength) break;
  }

  if (budgetStopped) {
    warnings.push('XLSX expanded-size budget reached; remaining sheets were omitted');
  }
  if (readable.length === 0 && !budgetStopped) {
    warnings.push('XLSX archive contains no readable worksheets');
  }

  const full = sections.join('\n\n');
  const text = full.slice(0, maxTextLength);
  if (full.length > maxTextLength) {
    warnings.push(`XLSX text truncated to ${maxTextLength} characters`);
  }

  return { text, sheetCount: readable.length, warnings };
}

export const SUPPORTED_MIME_TYPES: SupportedMimeType[] = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
];

export function isSupportedMimeType(mimeType: string): mimeType is SupportedMimeType {
  return SUPPORTED_MIME_TYPES.includes(mimeType as SupportedMimeType);
}

export function getExtensionFromMimeType(mimeType: string): string {
  const map: Record<SupportedMimeType, string> = {
    'application/pdf': '.pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
    'text/plain': '.txt',
    'text/markdown': '.md',
    'text/csv': '.csv',
    'application/json': '.json',
  };
  return map[mimeType as SupportedMimeType] ?? '.bin';
}

export async function extractDocument(
  buffer: Buffer,
  mimeType: SupportedMimeType,
  options: ExtractionOptions = {}
): Promise<ExtractionResult> {
  const maxFileSize = options.maxFileSizeBytes ?? DEFAULT_MAX_FILE_SIZE;
  const maxTextLength = options.maxTextLength ?? DEFAULT_MAX_TEXT_LENGTH;

  if (buffer.length > maxFileSize) {
    throw new SecurityViolationError(
      'FILE_TOO_LARGE',
      `File size ${buffer.length} bytes exceeds maximum ${maxFileSize} bytes`
    );
  }

  const warnings: string[] = [];
  let text = '';
  const metadata: ExtractionResult['metadata'] = {};

  try {
    switch (mimeType) {
      case 'application/pdf': {
        const pdfData = await pdfParse(buffer, {
          max: maxTextLength,
        });
        text = pdfData.text.slice(0, maxTextLength);
        metadata.pageCount = pdfData.numpages;
        metadata.author = pdfData.info?.Author;
        metadata.createdAt = pdfData.info?.CreationDate?.toISOString();
        metadata.modifiedAt = pdfData.info?.ModDate?.toISOString();
        if (pdfData.text.length > maxTextLength) {
          warnings.push(`PDF text truncated to ${maxTextLength} characters`);
        }
        break;
      }

      case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
        const result = await extractRawText({ buffer });
        text = result.value.slice(0, maxTextLength);
        if (result.messages && result.messages.length > 0) {
          warnings.push(...result.messages.map(m => m.message));
        }
        if (result.value.length > maxTextLength) {
          warnings.push(`DOCX text truncated to ${maxTextLength} characters`);
        }
        break;
      }

      case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
        const result = await extractXlsx(buffer, maxTextLength);
        text = result.text;
        metadata.sheetCount = result.sheetCount;
        warnings.push(...result.warnings);
        break;
      }

      case 'application/vnd.openxmlformats-officedocument.presentationml.presentation': {
        // PPTX extraction - using basic approach since no native PPTX parser
        // This is a placeholder - a real implementation would use a PPTX parser
        warnings.push('PPTX extraction not fully implemented; returning empty text');
        text = '';
        break;
      }

      case 'text/plain':
      case 'text/markdown':
      case 'text/csv':
      case 'application/json': {
        const decoder = new TextDecoder('utf-8', { fatal: false });
        text = decoder.decode(buffer).slice(0, maxTextLength);
        if (decoder.decode(buffer).length > maxTextLength) {
          warnings.push(`Text truncated to ${maxTextLength} characters`);
        }
        break;
      }

      default: {
        throw new SecurityViolationError(
          'UNSUPPORTED_FILE_TYPE',
          `Unsupported MIME type: ${mimeType}`
        );
      }
    }
  } catch (err) {
    if (err instanceof SecurityViolationError) throw err;
    throw new SecurityViolationError(
      'EXTRACTION_FAILED',
      `Failed to extract ${mimeType}: ${(err as Error).message}`
    );
  }

  return { text, metadata, warnings };
}

export async function extractDocumentWithFallback(
  buffer: Buffer,
  mimeType: string,
  options: ExtractionOptions = {}
): Promise<ExtractionResult> {
  if (!isSupportedMimeType(mimeType)) {
    // Try to extract as plain text as fallback
    const decoder = new TextDecoder('utf-8', { fatal: false });
    const text = decoder.decode(buffer).slice(0, options.maxTextLength ?? DEFAULT_MAX_TEXT_LENGTH);
    return {
      text,
      metadata: {},
      warnings: [`Unsupported MIME type ${mimeType}; extracted as plain text`],
    };
  }

  return extractDocument(buffer, mimeType, options);
}