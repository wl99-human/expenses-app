const SGT_OFFSET_MS = 8 * 60 * 60 * 1000;

const MONTH_INDEX_BY_ABBR: Readonly<Record<string, number>> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

const FORMAT_24H_NAMED_MONTH_RE =
  /^(\d{1,2}) ([A-Za-z]{3}) (\d{4}),? (\d{1,2}):(\d{2})(?::(\d{2}))? (?:SGT|UTC\+8|\+08:00)$/i;
const FORMAT_12H_NAMED_MONTH_RE =
  /^(\d{1,2}) ([A-Za-z]{3}) (\d{4}),? (\d{1,2}):(\d{2})(?::(\d{2}))? (AM|PM) (?:SGT|UTC\+8|\+08:00)$/i;
const FORMAT_ISO_LIKE_RE =
  /^(\d{4})-(\d{2})-(\d{2}) (\d{1,2}):(\d{2})(?::(\d{2}))? (?:SGT|UTC\+8|\+08:00)$/i;

function toUtcIsoFromSgt(
  year: number,
  monthIndex: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
): string | null {
  if (hour > 23 || minute > 59 || second > 59) {
    return null;
  }

  const sgtAsUtcMs = Date.UTC(year, monthIndex, day, hour, minute, second);
  const check = new Date(sgtAsUtcMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== monthIndex ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return new Date(sgtAsUtcMs - SGT_OFFSET_MS).toISOString();
}

function parseOptionalSeconds(raw: string | undefined): number {
  return raw === undefined ? 0 : Number(raw);
}

/**
 * Deterministically parses DBS PayLah! Singapore Time (SGT / +08:00) timestamps
 * into ISO-8601 UTC strings, rejecting invalid calendar dates and times.
 */
export function parsePaylahTimestampToUtc(rawTimestamp: string): string | null {
  const normalized = rawTimestamp.trim().replace(/\s+/g, ' ');
  if (normalized.length === 0) {
    return null;
  }

  const match12h = FORMAT_12H_NAMED_MONTH_RE.exec(normalized);
  if (match12h !== null) {
    const monthIndex = MONTH_INDEX_BY_ABBR[String(match12h[2]).toLowerCase()];
    if (monthIndex === undefined) {
      return null;
    }
    const hour12 = Number(match12h[4]);
    if (hour12 < 1 || hour12 > 12) {
      return null;
    }
    const isAm = String(match12h[7]).toUpperCase() === 'AM';
    const hour24 = isAm
      ? hour12 === 12
        ? 0
        : hour12
      : hour12 === 12
        ? 12
        : hour12 + 12;

    return toUtcIsoFromSgt(
      Number(match12h[3]),
      monthIndex,
      Number(match12h[1]),
      hour24,
      Number(match12h[5]),
      parseOptionalSeconds(match12h[6]),
    );
  }

  const match24h = FORMAT_24H_NAMED_MONTH_RE.exec(normalized);
  if (match24h !== null) {
    const monthIndex = MONTH_INDEX_BY_ABBR[String(match24h[2]).toLowerCase()];
    if (monthIndex === undefined) {
      return null;
    }
    return toUtcIsoFromSgt(
      Number(match24h[3]),
      monthIndex,
      Number(match24h[1]),
      Number(match24h[4]),
      Number(match24h[5]),
      parseOptionalSeconds(match24h[6]),
    );
  }

  const matchIso = FORMAT_ISO_LIKE_RE.exec(normalized);
  if (matchIso !== null) {
    return toUtcIsoFromSgt(
      Number(matchIso[1]),
      Number(matchIso[2]) - 1,
      Number(matchIso[3]),
      Number(matchIso[4]),
      Number(matchIso[5]),
      parseOptionalSeconds(matchIso[6]),
    );
  }

  return null;
}
