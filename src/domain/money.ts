const ISO_CURRENCY_RE = /^[A-Z]{3}$/;

const ZERO_DECIMAL_CURRENCIES = new Set([
  'JPY',
  'KRW',
  'VND',
  'CLP',
  'ISK',
  'PYG',
  'UGX',
  'RWF',
]);

const THREE_DECIMAL_CURRENCIES = new Set([
  'BHD',
  'IQD',
  'JOD',
  'KWD',
  'LYD',
  'OMR',
  'TND',
]);

export interface Money {
  amountMinor: number;
  currency: string;
}

/** Normalizes and validates an ISO-4217 3-letter currency code. */
export function normalizeCurrency(currency: string): string {
  const normalized = currency.trim().toUpperCase();
  if (!ISO_CURRENCY_RE.test(normalized)) {
    throw new Error(`Invalid ISO-4217 currency code: "${currency}"`);
  }
  return normalized;
}

/** Returns the ISO-4217 minor-unit decimal exponent (0, 2, or 3) for a currency. */
export function getCurrencyMinorExponent(currency: string): 0 | 2 | 3 {
  const normalized = normalizeCurrency(currency);
  if (ZERO_DECIMAL_CURRENCIES.has(normalized)) {
    return 0;
  }
  if (THREE_DECIMAL_CURRENCIES.has(normalized)) {
    return 3;
  }
  return 2;
}

/** Ensures a monetary minor-unit amount is a finite safe integer. */
export function assertSafeIntegerMinor(amountMinor: number): void {
  if (!Number.isSafeInteger(amountMinor)) {
    throw new Error(`Expected safe integer minor amount, received: ${String(amountMinor)}`);
  }
}

/** Adds two same-currency Money values in integer minor units. */
export function addMinor(a: Money, b: Money): Money {
  const currencyA = normalizeCurrency(a.currency);
  const currencyB = normalizeCurrency(b.currency);
  if (currencyA !== currencyB) {
    throw new Error(`Cannot add mixed currencies: ${currencyA} and ${currencyB}`);
  }
  assertSafeIntegerMinor(a.amountMinor);
  assertSafeIntegerMinor(b.amountMinor);
  const total = a.amountMinor + b.amountMinor;
  assertSafeIntegerMinor(total);
  return { amountMinor: total, currency: currencyA };
}

/** Sums Money items in integer minor units, rejecting currency mismatches. */
export function sumMinor(items: readonly Money[], currency: string): Money {
  const targetCurrency = normalizeCurrency(currency);
  let total = 0;
  for (const item of items) {
    const itemCurrency = normalizeCurrency(item.currency);
    if (itemCurrency !== targetCurrency) {
      throw new Error(
        `Currency mismatch in sumMinor: expected ${targetCurrency}, got ${itemCurrency}`,
      );
    }
    assertSafeIntegerMinor(item.amountMinor);
    total += item.amountMinor;
    assertSafeIntegerMinor(total);
  }
  return { amountMinor: total, currency: targetCurrency };
}

/** Parses a major-unit numeric string into integer minor units without floating-point math. */
export function parseMajorToMinor(majorInput: string, currency: string): number {
  const exponent = getCurrencyMinorExponent(currency);
  const trimmed = majorInput.trim();
  if (trimmed.length === 0) {
    throw new Error('Monetary amount string cannot be empty');
  }

  let sign = 1;
  let unsigned = trimmed;
  if (unsigned.startsWith('-')) {
    sign = -1;
    unsigned = unsigned.slice(1);
  } else if (unsigned.startsWith('+')) {
    unsigned = unsigned.slice(1);
  }

  const dotIndex = unsigned.indexOf('.');
  const rawWholePart = dotIndex === -1 ? unsigned : unsigned.slice(0, dotIndex);
  const rawFrac = dotIndex === -1 ? '' : unsigned.slice(dotIndex + 1);
  if (rawFrac.includes('.')) {
    throw new Error(`Invalid monetary amount: "${majorInput}"`);
  }

  const rawWhole = rawWholePart.replace(/,/g, '');

  if (rawWhole.length === 0 && rawFrac.length === 0) {
    throw new Error(`Invalid monetary amount: "${majorInput}"`);
  }
  if (!/^\d*$/.test(rawWhole) || !/^\d*$/.test(rawFrac)) {
    throw new Error(`Invalid monetary amount: "${majorInput}"`);
  }
  if (rawFrac.length > exponent) {
    throw new Error(`Too many decimal places for ${currency}: "${majorInput}"`);
  }

  const paddedFrac = rawFrac.padEnd(exponent, '0');
  const combinedDigits = `${rawWhole || '0'}${paddedFrac}`;
  const unsignedMinor = Number(combinedDigits);
  assertSafeIntegerMinor(unsignedMinor);

  if (unsignedMinor === 0) {
    return 0;
  }

  const signedMinor = sign * unsignedMinor;
  assertSafeIntegerMinor(signedMinor);
  return signedMinor;
}

/** Formats integer minor units deterministically with normalized ISO currency prefix. */
export function formatMinor(amountMinor: number, currency: string): string {
  assertSafeIntegerMinor(amountMinor);
  const normalizedCurrency = normalizeCurrency(currency);
  const exponent = getCurrencyMinorExponent(normalizedCurrency);
  const sign = amountMinor < 0 ? '-' : '';
  const absMinor = Math.abs(amountMinor);

  if (exponent === 0) {
    return `${sign}${normalizedCurrency} ${String(absMinor)}`;
  }

  const digits = String(absMinor).padStart(exponent + 1, '0');
  const splitAt = digits.length - exponent;
  const whole = digits.slice(0, splitAt);
  const frac = digits.slice(splitAt);
  return `${sign}${normalizedCurrency} ${whole}.${frac}`;
}
