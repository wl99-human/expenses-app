import type { RawMessage } from './index';

export interface GmailMessageHeader {
  readonly name?: string | undefined;
  readonly value?: string | undefined;
}

export interface GmailMessagePartBody {
  readonly data?: string | undefined;
  readonly size?: number | undefined;
}

export interface GmailMessagePart {
  readonly partId?: string | undefined;
  readonly mimeType?: string | undefined;
  readonly filename?: string | undefined;
  readonly headers?: readonly GmailMessageHeader[] | undefined;
  readonly body?: GmailMessagePartBody | undefined;
  readonly parts?: readonly GmailMessagePart[] | undefined;
}

export interface GmailApiMessage {
  readonly id: string;
  readonly threadId?: string | undefined;
  readonly historyId?: string | undefined;
  readonly internalDate?: string | undefined;
  readonly snippet?: string | undefined;
  readonly payload?: GmailMessagePart | undefined;
}

const UTF8_REPLACEMENT = '\uFFFD';
const EPOCH_ISO = '1970-01-01T00:00:00.000Z';
const INTEGER_STRING_RE = /^-?\d+$/;

const BASE64URL_LOOKUP = new Uint8Array(128).fill(255);
{
  const alphabet =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  for (let i = 0; i < alphabet.length; i += 1) {
    BASE64URL_LOOKUP[alphabet.charCodeAt(i)] = i;
  }
  BASE64URL_LOOKUP['+'.charCodeAt(0)] = 62;
  BASE64URL_LOOKUP['/'.charCodeAt(0)] = 63;
}

const NAMED_HTML_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

const HTML_ENTITY_RE = /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi;

function lookupBase64Value(charCode: number): number {
  if (charCode >= 128) {
    return -1;
  }
  const value = BASE64URL_LOOKUP[charCode] as number;
  return value === 255 ? -1 : value;
}

function decodeBase64UrlToBytes(encoded: string): Uint8Array {
  const unpadded = encoded.replace(/\s+/g, '').replace(/=+$/, '');
  if (unpadded.length === 0) {
    return new Uint8Array(0);
  }

  const bytes: number[] = [];
  for (let i = 0; i < unpadded.length; i += 4) {
    const c0 = lookupBase64Value(unpadded.charCodeAt(i));
    const c1 =
      i + 1 < unpadded.length
        ? lookupBase64Value(unpadded.charCodeAt(i + 1))
        : -1;
    if (c0 < 0 || c1 < 0) {
      break;
    }
    bytes.push((c0 << 2) | (c1 >> 4));

    if (i + 2 < unpadded.length) {
      const c2 = lookupBase64Value(unpadded.charCodeAt(i + 2));
      if (c2 < 0) {
        break;
      }
      bytes.push(((c1 & 0x0f) << 4) | (c2 >> 2));

      if (i + 3 < unpadded.length) {
        const c3 = lookupBase64Value(unpadded.charCodeAt(i + 3));
        if (c3 < 0) {
          break;
        }
        bytes.push(((c2 & 0x03) << 6) | c3);
      }
    }
  }

  return new Uint8Array(bytes);
}

function isContinuationByte(byte: number): boolean {
  return (byte & 0xc0) === 0x80;
}

function decodeUtf8Bytes(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  const len = bytes.length;

  while (i < len) {
    const b0 = bytes[i] as number;

    if (b0 <= 0x7f) {
      out += String.fromCharCode(b0);
      i += 1;
      continue;
    }

    if (b0 >= 0xc2 && b0 <= 0xdf) {
      if (i + 1 < len) {
        const b1 = bytes[i + 1] as number;
        if (isContinuationByte(b1)) {
          out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
          i += 2;
          continue;
        }
      }
      out += UTF8_REPLACEMENT;
      i += 1;
      continue;
    }

    if (b0 >= 0xe0 && b0 <= 0xef) {
      if (i + 2 < len) {
        const b1 = bytes[i + 1] as number;
        const b2 = bytes[i + 2] as number;
        const validLeadPair =
          isContinuationByte(b1) &&
          isContinuationByte(b2) &&
          !(b0 === 0xe0 && b1 < 0xa0) &&
          !(b0 === 0xed && b1 > 0x9f);
        if (validLeadPair) {
          out += String.fromCharCode(
            ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f),
          );
          i += 3;
          continue;
        }
      }
      out += UTF8_REPLACEMENT;
      i += 1;
      continue;
    }

    if (b0 >= 0xf0 && b0 <= 0xf4) {
      if (i + 3 < len) {
        const b1 = bytes[i + 1] as number;
        const b2 = bytes[i + 2] as number;
        const b3 = bytes[i + 3] as number;
        const validLeadGroup =
          isContinuationByte(b1) &&
          isContinuationByte(b2) &&
          isContinuationByte(b3) &&
          !(b0 === 0xf0 && b1 < 0x90) &&
          !(b0 === 0xf4 && b1 > 0x8f);
        if (validLeadGroup) {
          const codePoint =
            ((b0 & 0x07) << 18) |
            ((b1 & 0x3f) << 12) |
            ((b2 & 0x3f) << 6) |
            (b3 & 0x3f);
          out += String.fromCodePoint(codePoint);
          i += 4;
          continue;
        }
      }
      out += UTF8_REPLACEMENT;
      i += 1;
      continue;
    }

    out += UTF8_REPLACEMENT;
    i += 1;
  }

  return out;
}

/**
 * Pure JS RFC-4648 base64url + UTF-8 decoder compatible with Hermes and Node
 * without relying on global `Buffer` or `atob`.
 */
export function decodeBase64UrlToUtf8(encoded: string): string {
  return decodeUtf8Bytes(decodeBase64UrlToBytes(encoded));
}

function toValidHtmlCodePoint(codePoint: number): string {
  if (
    codePoint > 0 &&
    codePoint <= 0x10ffff &&
    !(codePoint >= 0xd800 && codePoint <= 0xdfff)
  ) {
    return String.fromCodePoint(codePoint);
  }
  return UTF8_REPLACEMENT;
}

function decodeHtmlEntity(token: string): string {
  const lower = token.toLowerCase();
  if (lower.startsWith('#x')) {
    return toValidHtmlCodePoint(Number.parseInt(lower.slice(2), 16));
  }
  if (lower.startsWith('#')) {
    return toValidHtmlCodePoint(Number.parseInt(lower.slice(1), 10));
  }
  return NAMED_HTML_ENTITIES[lower] as string;
}

/**
 * Strips scripts, styles, comments, and tags from an HTML email body while
 * preserving block line breaks and decoding common HTML entities.
 */
export function stripHtmlToPlainText(html: string): string {
  if (html.length === 0) {
    return '';
  }

  const withoutBlocks = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|tr|li|h[1-6])\s*>/gi, '\n')
    .replace(/<\/(?:td|th)\s*>/gi, ' ')
    .replace(/<[^>]+>/g, '');

  const decoded = withoutBlocks.replace(
    HTML_ENTITY_RE,
    (_fullMatch, token: string) => decodeHtmlEntity(token),
  );

  return decoded
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t\f\v\u00a0]+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n');
}

/**
 * Performs a case-insensitive lookup in Gmail message headers.
 */
export function extractGmailHeader(
  headers: readonly GmailMessageHeader[] | undefined,
  name: string,
): string {
  if (headers === undefined) {
    return '';
  }
  const target = name.toLowerCase();
  for (const header of headers) {
    if (header.name !== undefined && header.name.toLowerCase() === target) {
      return header.value ?? '';
    }
  }
  return '';
}

function normalizeMimeType(mimeType: string | undefined): string {
  const raw = (mimeType ?? '').toLowerCase();
  const semiIdx = raw.indexOf(';');
  return (semiIdx >= 0 ? raw.slice(0, semiIdx) : raw).trim();
}

function findPreferredBodyText(part: GmailMessagePart): {
  plain: string | null;
  html: string | null;
} {
  const mimeType = normalizeMimeType(part.mimeType);

  if (mimeType === 'text/plain') {
    const data = part.body?.data;
    if (data !== undefined && data.length > 0) {
      const decoded = decodeBase64UrlToUtf8(data);
      if (decoded.trim().length > 0) {
        return { plain: decoded, html: null };
      }
    }
    return { plain: null, html: null };
  }

  if (mimeType === 'text/html') {
    const data = part.body?.data;
    if (data !== undefined && data.length > 0) {
      const stripped = stripHtmlToPlainText(decodeBase64UrlToUtf8(data));
      if (stripped.length > 0) {
        return { plain: null, html: stripped };
      }
    }
    return { plain: null, html: null };
  }

  let firstHtml: string | null = null;
  if (part.parts !== undefined) {
    for (const child of part.parts) {
      const found = findPreferredBodyText(child);
      if (found.plain !== null) {
        return { plain: found.plain, html: null };
      }
      if (firstHtml === null && found.html !== null) {
        firstHtml = found.html;
      }
    }
  }

  return { plain: null, html: firstHtml };
}

/**
 * Recursively extracts the first non-empty `text/plain` body from a Gmail
 * MIME payload tree, falling back to stripped `text/html` if no plain text
 * part is present.
 */
export function extractGmailBodyText(
  payload: GmailMessagePart | undefined,
): string {
  if (payload === undefined) {
    return '';
  }
  const found = findPreferredBodyText(payload);
  return found.plain ?? found.html ?? '';
}

function resolveReceivedAtIso(message: GmailApiMessage): string {
  const rawInternalDate = message.internalDate?.trim();
  if (
    rawInternalDate !== undefined &&
    INTEGER_STRING_RE.test(rawInternalDate)
  ) {
    const ms = Number(rawInternalDate);
    const date = new Date(ms);
    if (!Number.isNaN(date.getTime())) {
      return date.toISOString();
    }
  }

  const rawDateHeader = extractGmailHeader(
    message.payload?.headers,
    'Date',
  ).trim();
  if (rawDateHeader.length > 0) {
    const parsedMs = Date.parse(rawDateHeader);
    if (!Number.isNaN(parsedMs)) {
      return new Date(parsedMs).toISOString();
    }
  }

  return EPOCH_ISO;
}

/**
 * Maps a Gmail API `messages.get` (`format=full`) payload to a `RawMessage`.
 */
export function mapGmailMessageToRawMessage(
  message: GmailApiMessage,
  sourceId = 'gmail',
): RawMessage {
  return {
    sourceId,
    sourceMessageId: message.id,
    receivedAt: resolveReceivedAtIso(message),
    from: extractGmailHeader(message.payload?.headers, 'From'),
    subject: extractGmailHeader(message.payload?.headers, 'Subject'),
    bodyText: extractGmailBodyText(message.payload),
  };
}
