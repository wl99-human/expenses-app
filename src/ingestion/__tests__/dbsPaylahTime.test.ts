import { describe, expect, it } from '@jest/globals';
import { parsePaylahTimestampToUtc } from '../dbsPaylahTime';

describe('parsePaylahTimestampToUtc', () => {
  it('parses 24-hour DD Mon YYYY SGT timestamps to UTC ISO strings', () => {
    expect(parsePaylahTimestampToUtc('01 Jan 2026 12:30 SGT')).toBe(
      '2026-01-01T04:30:00.000Z',
    );
    expect(parsePaylahTimestampToUtc('  15   Dec   2026   23:59:45   +08:00  ')).toBe(
      '2026-12-15T15:59:45.000Z',
    );
    expect(parsePaylahTimestampToUtc('1 Apr 2026 00:05 UTC+8')).toBe(
      '2026-03-31T16:05:00.000Z',
    );
  });

  it('parses 12-hour AM/PM DD Mon YYYY timestamps including midnight and noon edges', () => {
    expect(parsePaylahTimestampToUtc('02 Jan 2026, 2:15 PM SGT')).toBe(
      '2026-01-02T06:15:00.000Z',
    );
    expect(parsePaylahTimestampToUtc('02 Jan 2026, 12:00 AM SGT')).toBe(
      '2026-01-01T16:00:00.000Z',
    );
    expect(parsePaylahTimestampToUtc('02 Jan 2026, 12:30 PM SGT')).toBe(
      '2026-01-02T04:30:00.000Z',
    );
    expect(parsePaylahTimestampToUtc('02 Jan 2026, 1:05:09 am +08:00')).toBe(
      '2026-01-01T17:05:09.000Z',
    );
  });

  it('parses ISO-like YYYY-MM-DD timestamps and leap-year Feb 29', () => {
    expect(parsePaylahTimestampToUtc('2026-01-03 19:45:30 +08:00')).toBe(
      '2026-01-03T11:45:30.000Z',
    );
    expect(parsePaylahTimestampToUtc('2024-02-29 09:00:00 SGT')).toBe(
      '2024-02-29T01:00:00.000Z',
    );
    expect(parsePaylahTimestampToUtc('2026-05-10 08:00 SGT')).toBe(
      '2026-05-10T00:00:00.000Z',
    );
  });

  it('returns null for invalid calendar dates, out-of-range times, and malformed inputs', () => {
    const invalidInputs = [
      '31 Feb 2026 12:00 SGT',
      '29 Feb 2026 12:00 SGT',
      '31 Apr 2026 12:00 SGT',
      '32 Jan 2026 12:00 SGT',
      '00 Jan 2026 12:00 SGT',
      '01 Foo 2026 12:00 SGT',
      '01 Foo 2026, 12:00 PM SGT',
      '01 Jan 2026 25:00 SGT',
      '01 Jan 2026 12:60 SGT',
      '01 Jan 2026 12:00:60 SGT',
      '01 Jan 2026, 13:00 PM SGT',
      '01 Jan 2026, 0:30 AM SGT',
      '2026-13-01 12:00 SGT',
      '2026-00-01 12:00 SGT',
      '2026-02-29 12:00 SGT',
      '2026-01-01 24:00 SGT',
      '',
      '   ',
      'not a date',
    ];

    for (const input of invalidInputs) {
      expect(parsePaylahTimestampToUtc(input)).toBeNull();
    }
  });
});
