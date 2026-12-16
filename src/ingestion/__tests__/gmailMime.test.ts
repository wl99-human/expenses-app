import { describe, expect, it } from '@jest/globals';
import {
  decodeBase64UrlToUtf8,
  extractGmailBodyText,
  extractGmailHeader,
  mapGmailMessageToRawMessage,
  stripHtmlToPlainText,
  type GmailApiMessage,
  type GmailMessagePart,
} from '../gmailMime';

function encodeBytesToBase64Url(bytes: readonly number[]): string {
  const alphabet =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1] ?? 0;
    const b2 = bytes[i + 2] ?? 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += alphabet[(triple >> 18) & 0x3f];
    out += alphabet[(triple >> 12) & 0x3f];
    if (i + 1 < bytes.length) {
      out += alphabet[(triple >> 6) & 0x3f];
    }
    if (i + 2 < bytes.length) {
      out += alphabet[triple & 0x3f];
    }
  }
  return out;
}

function encodeUtf8ToBase64Url(text: string): string {
  const bytes = Array.from(new TextEncoder().encode(text));
  return encodeBytesToBase64Url(bytes);
}

describe('gmailMime', () => {
  describe('decodeBase64UrlToUtf8', () => {
    it('decodes empty and whitespace-only strings to empty string', () => {
      expect(decodeBase64UrlToUtf8('')).toBe('');
      expect(decodeBase64UrlToUtf8('  \r\n\t ')).toBe('');
    });

    it('decodes ASCII payloads with omitted padding, explicit padding, and whitespace', () => {
      expect(decodeBase64UrlToUtf8('SGVsbG8')).toBe('Hello');
      expect(decodeBase64UrlToUtf8('SGVsbG8=')).toBe('Hello');
      expect(decodeBase64UrlToUtf8('SGVs\r\n bG8h \tIQ==')).toBe('Hello!!');
      // 1-byte and 2-byte remainders without padding
      expect(decodeBase64UrlToUtf8('QQ')).toBe('A');
      expect(decodeBase64UrlToUtf8('QUI')).toBe('AB');
    });

    it('decodes base64url - and _ characters as well as + and /', () => {
      const bytes = [0xfb, 0xef, 0xff];
      const base64url = encodeBytesToBase64Url(bytes);
      expect(base64url).toContain('-');
      expect(base64url).toContain('_');
      expect(decodeBase64UrlToUtf8(base64url)).toBe('\uFFFD\uFFFD\uFFFD');

      // Standard base64 + and / for ASCII/UTF-8 bytes [0xC3, 0xBE] -> U+00FE ('þ')
      // 0xC3 0xBE => base64 'w74=' (with '/'? Try [0x3E, 0x3F] => 'Pj8=', [0xFB, 0xEF] => '++8=')
      expect(decodeBase64UrlToUtf8('++8/')).toBe('\uFFFD\uFFFD?');
    });

    it('decodes multi-byte UTF-8 sequences for SGD/symbols, CJK, and emoji', () => {
      const text = 'S$12.50 © € 新加坡美食 🍜🎉';
      const encoded = encodeUtf8ToBase64Url(text);
      expect(decodeBase64UrlToUtf8(encoded)).toBe(text);
    });

    it('replaces invalid UTF-8 byte sequences with U+FFFD', () => {
      // Lone continuation byte, invalid lead >= 0xF5
      expect(decodeBase64UrlToUtf8(encodeBytesToBase64Url([0x80]))).toBe('\uFFFD');
      expect(decodeBase64UrlToUtf8(encodeBytesToBase64Url([0xf5, 0x80, 0x80, 0x80]))).toBe(
        '\uFFFD\uFFFD\uFFFD\uFFFD',
      );

      // 2-byte overlong (0xC0 0xAF), truncated 2-byte, bad continuation
      expect(decodeBase64UrlToUtf8(encodeBytesToBase64Url([0xc0, 0xaf]))).toBe('\uFFFD\uFFFD');
      expect(decodeBase64UrlToUtf8(encodeBytesToBase64Url([0xc2]))).toBe('\uFFFD');
      expect(decodeBase64UrlToUtf8(encodeBytesToBase64Url([0xc2, 0x41]))).toBe('\uFFFDA');

      // 3-byte overlong (0xE0 0x80 0xAF), surrogate (0xED 0xA0 0x80), truncated, bad continuation
      expect(decodeBase64UrlToUtf8(encodeBytesToBase64Url([0xe0, 0x80, 0xaf]))).toBe(
        '\uFFFD\uFFFD\uFFFD',
      );
      expect(decodeBase64UrlToUtf8(encodeBytesToBase64Url([0xed, 0xa0, 0x80]))).toBe(
        '\uFFFD\uFFFD\uFFFD',
      );
      expect(decodeBase64UrlToUtf8(encodeBytesToBase64Url([0xe2, 0x82]))).toBe('\uFFFD\uFFFD');
      expect(decodeBase64UrlToUtf8(encodeBytesToBase64Url([0xe2, 0x41, 0xac]))).toBe(
        '\uFFFDA\uFFFD',
      );
      expect(decodeBase64UrlToUtf8(encodeBytesToBase64Url([0xe2, 0x82, 0x41]))).toBe(
        '\uFFFD\uFFFDA',
      );

      // 4-byte overlong (0xF0 0x80 0x80 0x80), > U+10FFFF (0xF4 0x90 0x80 0x80), truncated, bad continuation
      expect(decodeBase64UrlToUtf8(encodeBytesToBase64Url([0xf0, 0x80, 0x80, 0x80]))).toBe(
        '\uFFFD\uFFFD\uFFFD\uFFFD',
      );
      expect(decodeBase64UrlToUtf8(encodeBytesToBase64Url([0xf4, 0x90, 0x80, 0x80]))).toBe(
        '\uFFFD\uFFFD\uFFFD\uFFFD',
      );
      expect(decodeBase64UrlToUtf8(encodeBytesToBase64Url([0xf0, 0x9f, 0x92]))).toBe(
        '\uFFFD\uFFFD\uFFFD',
      );
      expect(decodeBase64UrlToUtf8(encodeBytesToBase64Url([0xf0, 0x41, 0x92, 0x9c]))).toBe(
        '\uFFFDA\uFFFD\uFFFD',
      );
      expect(decodeBase64UrlToUtf8(encodeBytesToBase64Url([0xf0, 0x9f, 0x41, 0x9c]))).toBe(
        '\uFFFD\uFFFDA\uFFFD',
      );
      expect(decodeBase64UrlToUtf8(encodeBytesToBase64Url([0xf0, 0x9f, 0x92, 0x41]))).toBe(
        '\uFFFD\uFFFD\uFFFDA',
      );
    });

    it('handles invalid base64 characters and non-ASCII characters safely', () => {
      expect(decodeBase64UrlToUtf8('A')).toBe('');
      expect(decodeBase64UrlToUtf8('SG*s')).toBe('H');
      expect(decodeBase64UrlToUtf8('SGV*')).toBe('He');
      expect(decodeBase64UrlToUtf8('SGVs*A')).toBe('Hel');
      expect(decodeBase64UrlToUtf8('SGVs\u00e9')).toBe('Hel');
    });

    it('works without global Buffer or atob (Hermes-safe)', () => {
      const globalRecord = globalThis as Record<string, unknown>;
      const savedBuffer = globalRecord.Buffer;
      const savedAtob = globalRecord.atob;
      try {
        delete globalRecord.Buffer;
        delete globalRecord.atob;
        const text = 'Payment Made via PayLah! S$9.90 🍜';
        expect(decodeBase64UrlToUtf8(encodeUtf8ToBase64Url(text))).toBe(text);
      } finally {
        globalRecord.Buffer = savedBuffer;
        globalRecord.atob = savedAtob;
      }
    });
  });

  describe('stripHtmlToPlainText', () => {
    it('returns empty string for empty or tag-only HTML', () => {
      expect(stripHtmlToPlainText('')).toBe('');
      expect(
        stripHtmlToPlainText(
          '<style>.a { color: red; }</style><script>console.info("x");</script><p>&nbsp;</p>',
        ),
      ).toBe('');
    });

    it('strips script, style, comments, converts block breaks and table cells, and normalizes whitespace', () => {
      const html = `
        <html>
          <head>
            <style type="text/css">
              body { font-family: sans-serif; }
            </style>
          </head>
          <body>
            <!-- hidden preheader -->
            <h1>Payment Made via PayLah!</h1>
            <div><span>Merchant:</span> Kopitiam &amp; Co<br /></div>
            <table>
              <tr><td>Amount:</td><td>S$12.50</td></tr>
              <tr><th>Ref:</th><td>PAYLAH-01</td></tr>
            </table>
            <ul><li>Date &amp; Time: 01 Jan 2026 12:30 SGT</li></ul>
            <p>Thank you</p>
            <script>window.alert('xss');</script>
          </body>
        </html>
      `;
      expect(stripHtmlToPlainText(html)).toBe(
        [
          'Payment Made via PayLah!',
          'Merchant: Kopitiam & Co',
          'Amount: S$12.50',
          'Ref: PAYLAH-01',
          'Date & Time: 01 Jan 2026 12:30 SGT',
          'Thank you',
        ].join('\n'),
      );
    });

    it('decodes named, decimal, and hex HTML entities without double-decoding', () => {
      const html =
        '<p>&lt;a&gt; &quot;quoted&quot; &#39;single&#39; &apos;apos&apos; &amp;lt; &nbsp; &#8364; &#x20AC; &#X1F35C; &#0; &#xD800; &#x110000;</p>';
      expect(stripHtmlToPlainText(html)).toBe(
        '<a> "quoted" \'single\' \'apos\' &lt; € € 🍜 \uFFFD \uFFFD \uFFFD',
      );
    });
  });

  describe('extractGmailHeader', () => {
    it('performs case-insensitive lookup and falls back to empty string', () => {
      expect(extractGmailHeader(undefined, 'From')).toBe('');
      const headers = [
        { name: undefined, value: 'ignored' },
        { name: 'From', value: 'paylah.alert@example.com' },
        { name: 'Subject', value: 'PayLah! Alert' },
        { name: 'X-Empty', value: undefined },
      ];
      expect(extractGmailHeader(headers, 'from')).toBe('paylah.alert@example.com');
      expect(extractGmailHeader(headers, 'SUBJECT')).toBe('PayLah! Alert');
      expect(extractGmailHeader(headers, 'X-Empty')).toBe('');
      expect(extractGmailHeader(headers, 'Date')).toBe('');
    });
  });

  describe('extractGmailBodyText', () => {
    it('returns empty string for undefined or non-text payloads', () => {
      expect(extractGmailBodyText(undefined)).toBe('');
      expect(
        extractGmailBodyText({
          mimeType: 'application/pdf',
          body: { data: encodeUtf8ToBase64Url('%PDF-1.4') },
        }),
      ).toBe('');
      expect(extractGmailBodyText({ mimeType: 'text/plain' })).toBe('');
      expect(extractGmailBodyText({ mimeType: 'text/html', body: { data: '' } })).toBe('');
    });

    it('extracts single-part text/plain and text/html payloads', () => {
      const plainPayload: GmailMessagePart = {
        mimeType: 'text/plain; charset=utf-8',
        body: { data: encodeUtf8ToBase64Url('Amount: S$5.00') },
      };
      expect(extractGmailBodyText(plainPayload)).toBe('Amount: S$5.00');

      const htmlPayload: GmailMessagePart = {
        mimeType: 'text/html',
        body: { data: encodeUtf8ToBase64Url('<p>Amount: <b>S$5.00</b></p>') },
      };
      expect(extractGmailBodyText(htmlPayload)).toBe('Amount: S$5.00');
    });

    it('recursively prefers first non-empty text/plain over text/html in multipart trees', () => {
      const payload: GmailMessagePart = {
        mimeType: 'multipart/mixed',
        parts: [
          {
            mimeType: 'multipart/alternative',
            parts: [
              {
                mimeType: 'text/html',
                body: { data: encodeUtf8ToBase64Url('<p>HTML version</p>') },
              },
              {
                mimeType: 'text/plain',
                body: { data: encodeUtf8ToBase64Url('Plain version') },
              },
            ],
          },
          {
            mimeType: 'application/octet-stream',
            filename: 'statement.bin',
            body: { data: encodeUtf8ToBase64Url('binary') },
          },
        ],
      };
      expect(extractGmailBodyText(payload)).toBe('Plain version');
    });

    it('falls back to first non-empty stripped text/html when text/plain is absent or whitespace-only', () => {
      const payload: GmailMessagePart = {
        mimeType: 'multipart/alternative',
        parts: [
          {
            mimeType: 'text/plain',
            body: { data: encodeUtf8ToBase64Url('   \r\n  ') },
          },
          {
            mimeType: 'text/html',
            body: { data: encodeUtf8ToBase64Url('<div>   </div>') },
          },
          {
            mimeType: 'text/html',
            body: { data: encodeUtf8ToBase64Url('<p>Fallback HTML</p>') },
          },
        ],
      };
      expect(extractGmailBodyText(payload)).toBe('Fallback HTML');
    });
  });

  describe('mapGmailMessageToRawMessage', () => {
    it('maps headers, bodyText, default sourceId, and internalDate ms to RawMessage', () => {
      const message: GmailApiMessage = {
        id: 'gmail-msg-001',
        internalDate: '1767241860000',
        payload: {
          mimeType: 'text/plain',
          headers: [
            { name: 'From', value: 'DBS PayLah! <paylah.alert@example.com>' },
            { name: 'Subject', value: 'PayLah! Transaction Alert' },
            { name: 'Date', value: 'Thu, 01 Jan 2026 04:30:00 +0000' },
          ],
          body: {
            data: encodeUtf8ToBase64Url('Payment Made via PayLah!\nAmount: S$12.50'),
          },
        },
      };

      expect(mapGmailMessageToRawMessage(message)).toEqual({
        sourceId: 'gmail',
        sourceMessageId: 'gmail-msg-001',
        receivedAt: '2026-01-01T04:31:00.000Z',
        from: 'DBS PayLah! <paylah.alert@example.com>',
        subject: 'PayLah! Transaction Alert',
        bodyText: 'Payment Made via PayLah!\nAmount: S$12.50',
      });
    });

    it('falls back to Date header when internalDate is missing or invalid, then epoch UTC', () => {
      const withDateFallback: GmailApiMessage = {
        id: 'gmail-msg-002',
        internalDate: 'not-a-number',
        payload: {
          mimeType: 'text/plain',
          headers: [
            { name: 'From', value: 'ibanking.alert@example.invalid' },
            { name: 'Date', value: 'Thu, 01 Jan 2026 04:31:00 +0000' },
          ],
          body: { data: encodeUtf8ToBase64Url('Body') },
        },
      };
      expect(mapGmailMessageToRawMessage(withDateFallback, 'gmail-work')).toEqual({
        sourceId: 'gmail-work',
        sourceMessageId: 'gmail-msg-002',
        receivedAt: '2026-01-01T04:31:00.000Z',
        from: 'ibanking.alert@example.invalid',
        subject: '',
        bodyText: 'Body',
      });

      const outOfRangeInternalDate: GmailApiMessage = {
        id: 'gmail-msg-003',
        internalDate: '99999999999999999',
        payload: {
          headers: [{ name: 'Date', value: 'invalid-date' }],
        },
      };
      expect(mapGmailMessageToRawMessage(outOfRangeInternalDate)).toEqual({
        sourceId: 'gmail',
        sourceMessageId: 'gmail-msg-003',
        receivedAt: '1970-01-01T00:00:00.000Z',
        from: '',
        subject: '',
        bodyText: '',
      });

      const minimalMessage: GmailApiMessage = {
        id: 'gmail-msg-004',
      };
      expect(mapGmailMessageToRawMessage(minimalMessage)).toEqual({
        sourceId: 'gmail',
        sourceMessageId: 'gmail-msg-004',
        receivedAt: '1970-01-01T00:00:00.000Z',
        from: '',
        subject: '',
        bodyText: '',
      });
    });
  });
});
