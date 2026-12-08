import { inflateRawSync, inflateSync } from 'node:zlib';

/**
 * Bounded, zero-dependency plain-text extractor for text-based PDF attachments sent by brokers (for example formal
 * German deletion confirmations attached as `Loeschbestaetigung.pdf`). Strictly capped in raw size, stream count,
 * decompressed bytes and output characters so malformed or adversarial PDFs cannot exhaust memory or CPU.
 */

const MAX_PDF_BYTES = 2 * 1024 * 1024;
const MAX_STREAMS = 64;
const MAX_STREAM_OUT = 512 * 1024;
const MAX_TOTAL_OUT = 2 * 1024 * 1024;
const MAX_TEXT_CHARS = 20_000;
const MAX_CMAP_ENTRIES = 16_384;

const STREAM_START = Buffer.from('stream');
const STREAM_END = Buffer.from('endstream');

// WinAnsi (Windows-1252) mappings for bytes 0x80..0x9F; 0xA0..0xFF match Unicode code points directly.
const WIN_ANSI_HIGH =
  '\u20AC\u0081\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u008D\u017D\u008F' +
  '\u0090\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u009D\u017E\u0178';

function winAnsiChar(byte: number): string {
  if (byte >= 0x80 && byte <= 0x9f) return WIN_ANSI_HIGH[byte - 0x80]!;
  return String.fromCharCode(byte);
}

function decodeWinAnsiBytes(bytes: readonly number[]): string {
  let out = '';
  for (const byte of bytes) out += winAnsiChar(byte);
  return out;
}

function decodeHexToUnicode(hex: string): string {
  const clean = hex.length % 2 === 1 ? `${hex}0` : hex;
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 2) {
    const value = Number.parseInt(clean.slice(i, i + 2), 16);
    if (!Number.isNaN(value)) bytes.push(value);
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes[i]! << 8) | bytes[i + 1]!);
    }
    return out;
  }
  if (bytes.length >= 2 && bytes.length % 2 === 0) {
    let out = '';
    for (let i = 0; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes[i]! << 8) | bytes[i + 1]!);
    }
    return out;
  }
  return decodeWinAnsiBytes(bytes);
}

interface CMap {
  codeBytes: number;
  entries: Map<string, string>;
}

/** Parses PDF ToUnicode CMap `beginbfchar` and `beginbfrange` sections into a hex-code lookup table. */
function parseToUnicodeCMap(source: string): CMap | null {
  const entries = new Map<string, string>();
  let codeBytes = 0;

  // beginbfchar: <srcHex> <dstUnicodeHex>
  let cursor = 0;
  while (entries.size < MAX_CMAP_ENTRIES) {
    const start = source.indexOf('beginbfchar', cursor);
    if (start === -1) break;
    const end = source.indexOf('endbfchar', start + 11);
    if (end === -1) break;
    const section = source.slice(start + 11, end);
    for (const match of section.matchAll(/<([0-9a-fA-F]{2,8})>\s{0,8}<([0-9a-fA-F]{2,32})>/g)) {
      if (entries.size >= MAX_CMAP_ENTRIES) break;
      const key = match[1]!.toUpperCase();
      if (!codeBytes) codeBytes = Math.ceil(key.length / 2);
      entries.set(key, decodeHexToUnicode(match[2]!));
    }
    cursor = end + 9;
  }

  // beginbfrange: <startHex> <endHex> <dstStartHex> | [<dst1> <dst2> ...]
  cursor = 0;
  while (entries.size < MAX_CMAP_ENTRIES) {
    const start = source.indexOf('beginbfrange', cursor);
    if (start === -1) break;
    const end = source.indexOf('endbfrange', start + 12);
    if (end === -1) break;
    const section = source.slice(start + 12, end);
    for (const line of section.split(/\r?\n/)) {
      if (entries.size >= MAX_CMAP_ENTRIES) break;
      const simple = /<([0-9a-fA-F]{2,8})>\s{0,8}<([0-9a-fA-F]{2,8})>\s{0,8}<([0-9a-fA-F]{2,16})>/.exec(line);
      if (simple) {
        const width = simple[1]!.length;
        if (!codeBytes) codeBytes = Math.ceil(width / 2);
        const from = Number.parseInt(simple[1]!, 16);
        const to = Number.parseInt(simple[2]!, 16);
        const base = Number.parseInt(simple[3]!, 16);
        const span = Math.min(to - from, 512);
        for (let offset = 0; offset <= span && entries.size < MAX_CMAP_ENTRIES; offset++) {
          const key = (from + offset).toString(16).toUpperCase().padStart(width, '0');
          const codePoint = base + offset;
          if (codePoint > 0 && codePoint <= 0x10ffff && (codePoint < 0xd800 || codePoint > 0xdfff)) {
            entries.set(key, String.fromCodePoint(codePoint));
          }
        }
        continue;
      }
      const array = /<([0-9a-fA-F]{2,8})>\s{0,8}<([0-9a-fA-F]{2,8})>\s{0,8}\[([^\]]{1,4096})\]/.exec(line);
      if (array) {
        const width = array[1]!.length;
        if (!codeBytes) codeBytes = Math.ceil(width / 2);
        const from = Number.parseInt(array[1]!, 16);
        const to = Number.parseInt(array[2]!, 16);
        const values = [...array[3]!.matchAll(/<([0-9a-fA-F]{2,32})>/g)];
        for (
          let offset = 0;
          offset < values.length && from + offset <= to && entries.size < MAX_CMAP_ENTRIES;
          offset++
        ) {
          const key = (from + offset).toString(16).toUpperCase().padStart(width, '0');
          entries.set(key, decodeHexToUnicode(values[offset]![1]!));
        }
      }
    }
    cursor = end + 10;
  }

  return entries.size ? { codeBytes: codeBytes || 2, entries } : null;
}

function decodeWithCMap(bytes: readonly number[], cmap: CMap | null): string {
  if (!cmap) {
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      let out = '';
      for (let i = 2; i + 1 < bytes.length; i += 2) {
        out += String.fromCharCode((bytes[i]! << 8) | bytes[i + 1]!);
      }
      return out;
    }
    return decodeWinAnsiBytes(bytes);
  }
  const step = cmap.codeBytes;
  let out = '';
  for (let i = 0; i < bytes.length; i += step) {
    let key = '';
    for (let j = 0; j < step && i + j < bytes.length; j++) {
      key += bytes[i + j]!.toString(16).toUpperCase().padStart(2, '0');
    }
    const mapped = cmap.entries.get(key);
    if (mapped !== undefined) out += mapped;
    else if (step === 1 && bytes[i] !== undefined) out += winAnsiChar(bytes[i]!);
    else if (step === 2 && i + 1 < bytes.length) {
      const code = (bytes[i]! << 8) | bytes[i + 1]!;
      if (code >= 0x20 && code < 0xd800) out += String.fromCharCode(code);
    }
  }
  return out;
}

/** Reads a PDF literal string `(...)` starting at `start` (pointing at `(`) and returns its bytes + next index. */
function readLiteralString(source: string, start: number): { bytes: number[]; next: number } {
  const bytes: number[] = [];
  let depth = 1;
  let i = start + 1;
  while (i < source.length && depth > 0) {
    const ch = source[i]!;
    if (ch === '\\' && i + 1 < source.length) {
      const next = source[i + 1]!;
      if (next === 'n') {
        bytes.push(0x0a);
        i += 2;
      } else if (next === 'r') {
        bytes.push(0x0d);
        i += 2;
      } else if (next === 't') {
        bytes.push(0x09);
        i += 2;
      } else if (next === 'b') {
        bytes.push(0x08);
        i += 2;
      } else if (next === 'f') {
        bytes.push(0x0c);
        i += 2;
      } else if (next === '\r' || next === '\n') {
        // Line continuation backslash inside literal string.
        i += next === '\r' && source[i + 2] === '\n' ? 3 : 2;
      } else if (next >= '0' && next <= '7') {
        let octal = next;
        let len = 1;
        while (len < 3 && i + 1 + len < source.length) {
          const d = source[i + 1 + len]!;
          if (d >= '0' && d <= '7') {
            octal += d;
            len++;
          } else {
            break;
          }
        }
        bytes.push(Number.parseInt(octal, 8) & 0xff);
        i += 1 + len;
      } else {
        bytes.push(next.charCodeAt(0) & 0xff);
        i += 2;
      }
      continue;
    }
    if (ch === '(') {
      depth++;
      bytes.push(0x28);
    } else if (ch === ')') {
      depth--;
      if (depth > 0) bytes.push(0x29);
    } else {
      bytes.push(ch.charCodeAt(0) & 0xff);
    }
    i++;
  }
  return { bytes, next: i };
}

/** Reads a PDF hex string `<...>` starting at `start` (pointing at `<`) and returns its bytes + next index. */
function readHexString(source: string, start: number): { bytes: number[]; next: number } {
  const end = source.indexOf('>', start + 1);
  if (end === -1) return { bytes: [], next: source.length };
  let hex = '';
  for (let i = start + 1; i < end; i++) {
    const ch = source[i]!;
    if ((ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f') || (ch >= 'A' && ch <= 'F')) hex += ch;
  }
  if (hex.length % 2 === 1) hex += '0';
  const bytes: number[] = [];
  for (let i = 0; i < hex.length; i += 2) {
    bytes.push(Number.parseInt(hex.slice(i, i + 2), 16));
  }
  return { bytes, next: end + 1 };
}

/** Extracts text operands from a single PDF content stream using active font CMaps when available. */
function extractContentStreamText(
  stream: string,
  fontCMapByName: ReadonlyMap<string, CMap>,
  fallbackCMap: CMap | null,
): string {
  const chunks: string[] = [];
  let total = 0;
  let cursor = 0;

  while (cursor < stream.length && total < MAX_TEXT_CHARS) {
    const bt = stream.indexOf('BT', cursor);
    if (bt === -1) break;
    // Ensure BT is an operator token, not part of a word like "SUBTYPE".
    const prev = bt > 0 ? stream[bt - 1]! : ' ';
    const next = stream[bt + 2] ?? ' ';
    if (!/[\s[\]()<>/]/.test(prev) || !/[\s[\]()<>/]/.test(next)) {
      cursor = bt + 2;
      continue;
    }
    const et = stream.indexOf('ET', bt + 2);
    const blockEnd = et === -1 ? stream.length : et;
    const block = stream.slice(bt + 2, blockEnd);
    cursor = et === -1 ? stream.length : et + 2;

    let i = 0;
    let currentFont = '';
    let lastBytes: number[] | null = null;
    let lastArray: Array<number[] | number> | null = null;
    let line = '';
    const cmap = () => fontCMapByName.get(currentFont) ?? fallbackCMap;
    const flushLine = () => {
      const trimmed = line.replace(/\s+/g, ' ').trim();
      if (trimmed) {
        chunks.push(trimmed);
        total += trimmed.length + 1;
      }
      line = '';
    };

    while (i < block.length && total < MAX_TEXT_CHARS) {
      const ch = block[i]!;
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      if (ch === '%') {
        const nl = block.indexOf('\n', i);
        i = nl === -1 ? block.length : nl + 1;
        continue;
      }
      if (ch === '(') {
        const lit = readLiteralString(block, i);
        lastBytes = lit.bytes;
        lastArray = null;
        i = lit.next;
        continue;
      }
      if (ch === '<') {
        if (block[i + 1] === '<') {
          const endDict = block.indexOf('>>', i + 2);
          i = endDict === -1 ? block.length : endDict + 2;
          continue;
        }
        const hex = readHexString(block, i);
        lastBytes = hex.bytes;
        lastArray = null;
        i = hex.next;
        continue;
      }
      if (ch === '[') {
        const items: Array<number[] | number> = [];
        i++;
        while (i < block.length && block[i] !== ']') {
          const itemCh = block[i]!;
          if (/\s/.test(itemCh)) {
            i++;
          } else if (itemCh === '(') {
            const lit = readLiteralString(block, i);
            items.push(lit.bytes);
            i = lit.next;
          } else if (itemCh === '<') {
            const hex = readHexString(block, i);
            items.push(hex.bytes);
            i = hex.next;
          } else {
            const startNum = i;
            while (i < block.length && !/[\s[\]()<>/]/.test(block[i]!)) i++;
            const num = Number(block.slice(startNum, i));
            if (!Number.isNaN(num)) items.push(num);
          }
        }
        if (block[i] === ']') i++;
        lastArray = items;
        lastBytes = null;
        continue;
      }
      if (ch === '/') {
        const startName = i + 1;
        i++;
        while (i < block.length && !/[\s[\]()<>/]/.test(block[i]!)) i++;
        const name = block.slice(startName, i);
        // Remember font name in case a Tf operator follows shortly.
        if (name) currentFont = name;
        continue;
      }
      const startTok = i;
      while (i < block.length && !/[\s[\]()<>/]/.test(block[i]!)) i++;
      const tok = block.slice(startTok, i);
      if (tok === 'Tj' || tok === "'" || tok === '"') {
        if (tok === "'" || tok === '"') flushLine();
        if (lastBytes) {
          line += decodeWithCMap(lastBytes, cmap());
          lastBytes = null;
        }
      } else if (tok === 'TJ') {
        if (lastArray) {
          for (const item of lastArray) {
            if (typeof item === 'number') {
              // Negative kerning adjustments wider than ~150 units indicate a word space in PDF typography.
              if (item < -150 && line && !line.endsWith(' ')) line += ' ';
            } else {
              line += decodeWithCMap(item, cmap());
            }
          }
          lastArray = null;
        }
      } else if (tok === 'T*' || tok === 'Td' || tok === 'TD' || tok === 'Tm') {
        if (line.trim()) flushLine();
      }
    }
    flushLine();
  }
  return chunks.join('\n');
}

function inflateBounded(raw: Buffer): Buffer | null {
  try {
    return inflateSync(raw, { maxOutputLength: MAX_STREAM_OUT });
  } catch {
    try {
      return inflateRawSync(raw, { maxOutputLength: MAX_STREAM_OUT });
    } catch {
      return null;
    }
  }
}

/**
 * Extracts readable plain text from a PDF buffer. Returns an empty string for non-PDF, encrypted, image-only,
 * oversized or malformed documents and never throws.
 */
export function extractPdfText(buffer: Buffer): string {
  if (!buffer.length || buffer.length > MAX_PDF_BYTES) return '';
  const headerSlice = buffer.subarray(0, Math.min(1024, buffer.length)).toString('latin1');
  if (!headerSlice.includes('%PDF-')) return '';

  // Map font resource names (/F1 -> fontObjNum) and font object ToUnicode references (fontObjNum -> cmapObjNum)
  // using indexOf scans so work stays strictly linear even on large binary buffers.
  const rawAscii = buffer.toString('latin1');
  const fontToCMapObj = new Map<number, number>();
  let toUnicodeCursor = 0;
  while (toUnicodeCursor < rawAscii.length) {
    const idx = rawAscii.indexOf('/ToUnicode', toUnicodeCursor);
    if (idx === -1) break;
    toUnicodeCursor = idx + 10;
    const refMatch = /^\s{1,8}(\d{1,7})\s{1,4}0\s{1,4}R\b/.exec(rawAscii.slice(idx + 10, idx + 40));
    if (!refMatch) continue;
    const before = rawAscii.slice(Math.max(0, idx - 1200), idx);
    let fontObj: number | null = null;
    for (const m of before.matchAll(/(\d{1,7})\s{1,4}0\s{1,4}obj\b/g)) fontObj = Number(m[1]);
    if (fontObj !== null) fontToCMapObj.set(fontObj, Number(refMatch[1]));
  }
  const fontNameToObj = new Map<string, number>();
  let fontCursor = 0;
  while (fontCursor < rawAscii.length) {
    const idx = rawAscii.indexOf('/Font', fontCursor);
    if (idx === -1) break;
    fontCursor = idx + 5;
    const dictOpen = rawAscii.indexOf('<<', idx + 5);
    if (dictOpen === -1 || dictOpen > idx + 20) continue;
    const dictClose = rawAscii.indexOf('>>', dictOpen + 2);
    if (dictClose === -1 || dictClose - dictOpen > 2000) continue;
    const section = rawAscii.slice(dictOpen + 2, dictClose);
    for (const ref of section.matchAll(/\/([A-Za-z0-9_+.-]{1,32})\s{1,4}(\d{1,7})\s{1,4}0\s{1,4}R\b/g)) {
      fontNameToObj.set(ref[1]!, Number(ref[2]));
    }
    fontCursor = dictClose + 2;
  }

  const streams: Array<{ objNum: number | null; text: string }> = [];
  let pos = 0;
  let totalDecompressed = 0;

  while (pos < buffer.length && streams.length < MAX_STREAMS && totalDecompressed < MAX_TOTAL_OUT) {
    const start = buffer.indexOf(STREAM_START, pos);
    if (start === -1) break;
    // Require whitespace or >> right before `stream` so we do not match `endstream`.
    const prevByte = start > 0 ? buffer[start - 1]! : 0x20;
    if (prevByte !== 0x20 && prevByte !== 0x0a && prevByte !== 0x0d && prevByte !== 0x09 && prevByte !== 0x3e) {
      pos = start + 6;
      continue;
    }
    let dataStart = start + 6;
    if (buffer[dataStart] === 0x0d && buffer[dataStart + 1] === 0x0a) dataStart += 2;
    else if (buffer[dataStart] === 0x0a) dataStart += 1;
    else {
      pos = start + 6;
      continue;
    }
    const end = buffer.indexOf(STREAM_END, dataStart);
    if (end === -1) break;
    pos = end + 9;

    const dictStart = Math.max(0, start - 512);
    const dict = buffer.subarray(dictStart, start).toString('latin1');
    // Skip binary image streams immediately.
    if (/\/Subtype\s*\/Image\b|\/DCTDecode\b|\/JPXDecode\b|\/JBIG2Decode\b|\/CCITTFaxDecode\b/.test(dict)) continue;

    let dataEnd = end;
    if (dataEnd > dataStart && buffer[dataEnd - 1] === 0x0a) dataEnd--;
    if (dataEnd > dataStart && buffer[dataEnd - 1] === 0x0d) dataEnd--;
    const slice = buffer.subarray(dataStart, dataEnd);
    if (!slice.length) continue;

    const flate = /\/FlateDecode\b/.test(dict);
    const decoded = flate ? inflateBounded(slice) : slice.length <= MAX_STREAM_OUT ? slice : null;
    if (!decoded) continue;
    totalDecompressed += decoded.length;

    const objMatch = /(\d{1,7})\s+0\s+obj\b/g;
    let objNum: number | null = null;
    for (const m of dict.matchAll(objMatch)) objNum = Number(m[1]);
    streams.push({ objNum, text: decoded.toString('latin1') });
  }

  const cmapsByObj = new Map<number, CMap>();
  let fallbackCMap: CMap | null = null;
  for (const item of streams) {
    if (!item.text.includes('beginbfchar') && !item.text.includes('beginbfrange')) continue;
    const parsed = parseToUnicodeCMap(item.text);
    if (!parsed) continue;
    if (item.objNum !== null) cmapsByObj.set(item.objNum, parsed);
    if (!fallbackCMap) fallbackCMap = parsed;
  }

  const fontCMapByName = new Map<string, CMap>();
  for (const [name, fontObj] of fontNameToObj) {
    const cmapObj = fontToCMapObj.get(fontObj);
    const cmap = cmapObj !== undefined ? cmapsByObj.get(cmapObj) : undefined;
    if (cmap) fontCMapByName.set(name, cmap);
  }

  const pages: string[] = [];
  let length = 0;
  for (const item of streams) {
    if (length >= MAX_TEXT_CHARS) break;
    if (item.text.includes('beginbfchar') || item.text.includes('beginbfrange')) continue;
    if (!item.text.includes('BT')) continue;
    const extracted = extractContentStreamText(item.text, fontCMapByName, fontCMapByName.size ? null : fallbackCMap);
    if (extracted) {
      pages.push(extracted);
      length += extracted.length + 2;
    }
  }
  return pages
    .join('\n\n')
    .replaceAll('\0', '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_TEXT_CHARS);
}
