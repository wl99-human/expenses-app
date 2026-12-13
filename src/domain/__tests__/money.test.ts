import { describe, expect, it } from '@jest/globals';
import {
  addMinor,
  assertSafeIntegerMinor,
  formatMinor,
  getCurrencyMinorExponent,
  normalizeCurrency,
  parseMajorToMinor,
  sumMinor,
  type Money,
} from '../money';

describe('money helpers', () => {
  describe('normalizeCurrency', () => {
    it('trims and uppercases valid 3-letter ISO-4217 currency codes', () => {
      expect(normalizeCurrency(' sgd ')).toBe('SGD');
      expect(normalizeCurrency('usd')).toBe('USD');
      expect(normalizeCurrency('Jpy')).toBe('JPY');
    });

    it('throws on invalid ISO-4217 currency codes', () => {
      expect(() => normalizeCurrency('')).toThrow();
      expect(() => normalizeCurrency('   ')).toThrow();
      expect(() => normalizeCurrency('SG')).toThrow();
      expect(() => normalizeCurrency('SGDD')).toThrow();
      expect(() => normalizeCurrency('123')).toThrow();
      expect(() => normalizeCurrency('SG1')).toThrow();
    });
  });

  describe('getCurrencyMinorExponent', () => {
    it('returns 0 for zero-decimal currencies', () => {
      for (const code of ['JPY', 'KRW', 'VND', 'CLP', 'ISK', 'PYG', 'UGX', 'RWF']) {
        expect(getCurrencyMinorExponent(code)).toBe(0);
      }
      expect(getCurrencyMinorExponent(' jpy ')).toBe(0);
    });

    it('returns 3 for three-decimal currencies', () => {
      for (const code of ['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']) {
        expect(getCurrencyMinorExponent(code)).toBe(3);
      }
      expect(getCurrencyMinorExponent('kwd')).toBe(3);
    });

    it('returns 2 for standard two-decimal currencies', () => {
      for (const code of ['SGD', 'USD', 'MYR', 'EUR', 'GBP']) {
        expect(getCurrencyMinorExponent(code)).toBe(2);
      }
    });

    it('throws on invalid currency codes', () => {
      expect(() => getCurrencyMinorExponent('SG')).toThrow();
      expect(() => getCurrencyMinorExponent('123')).toThrow();
      expect(() => getCurrencyMinorExponent('')).toThrow();
    });
  });

  describe('assertSafeIntegerMinor', () => {
    it('accepts safe integers including zero and negatives', () => {
      expect(() => assertSafeIntegerMinor(0)).not.toThrow();
      expect(() => assertSafeIntegerMinor(-1250)).not.toThrow();
      expect(() => assertSafeIntegerMinor(1250)).not.toThrow();
      expect(() => assertSafeIntegerMinor(Number.MAX_SAFE_INTEGER)).not.toThrow();
    });

    it('throws on floats, NaN, Infinity, and non-safe integers', () => {
      expect(() => assertSafeIntegerMinor(12.5)).toThrow();
      expect(() => assertSafeIntegerMinor(NaN)).toThrow();
      expect(() => assertSafeIntegerMinor(Infinity)).toThrow();
      expect(() => assertSafeIntegerMinor(-Infinity)).toThrow();
      expect(() => assertSafeIntegerMinor(Number.MAX_SAFE_INTEGER + 1)).toThrow();
      expect(() => assertSafeIntegerMinor(Number.MIN_SAFE_INTEGER - 1)).toThrow();
    });
  });

  describe('addMinor and sumMinor', () => {
    it('adds integer minor units accurately without float drift', () => {
      const a: Money = { amountMinor: 10, currency: 'SGD' };
      const b: Money = { amountMinor: 20, currency: ' sgd ' };
      expect(addMinor(a, b)).toEqual({ amountMinor: 30, currency: 'SGD' });
    });

    it('sums an array of Money items for a target currency', () => {
      const items: Money[] = [
        { amountMinor: 1250, currency: 'SGD' },
        { amountMinor: 8400, currency: 'sgd' },
        { amountMinor: -150, currency: ' SGD ' },
      ];
      expect(sumMinor(items, 'sgd')).toEqual({ amountMinor: 9500, currency: 'SGD' });
      expect(sumMinor([], 'SGD')).toEqual({ amountMinor: 0, currency: 'SGD' });
    });

    it('throws on mixed currencies or non-integer amounts', () => {
      expect(() =>
        addMinor({ amountMinor: 100, currency: 'SGD' }, { amountMinor: 100, currency: 'USD' }),
      ).toThrow();
      expect(() =>
        addMinor({ amountMinor: 12.5, currency: 'SGD' }, { amountMinor: 100, currency: 'SGD' }),
      ).toThrow();
      expect(() =>
        addMinor({ amountMinor: 100, currency: 'SGD' }, { amountMinor: 12.5, currency: 'SGD' }),
      ).toThrow();
      expect(() =>
        sumMinor(
          [
            { amountMinor: 100, currency: 'SGD' },
            { amountMinor: 200, currency: 'USD' },
          ],
          'SGD',
        ),
      ).toThrow();
      expect(() => sumMinor([{ amountMinor: 1.5, currency: 'SGD' }], 'SGD')).toThrow();
      expect(() =>
        addMinor(
          { amountMinor: Number.MAX_SAFE_INTEGER, currency: 'SGD' },
          { amountMinor: 1, currency: 'SGD' },
        ),
      ).toThrow();
    });
  });

  describe('parseMajorToMinor', () => {
    it('parses major-unit strings to integer minor units for 0, 2, and 3 decimal currencies', () => {
      expect(parseMajorToMinor('12.50', 'SGD')).toBe(1250);
      expect(parseMajorToMinor('-12.5', 'SGD')).toBe(-1250);
      expect(parseMajorToMinor('+12.50', 'SGD')).toBe(1250);
      expect(parseMajorToMinor('500', 'JPY')).toBe(500);
      expect(parseMajorToMinor('-500', 'JPY')).toBe(-500);
      expect(parseMajorToMinor('1.250', 'KWD')).toBe(1250);
      expect(parseMajorToMinor('1.2', 'KWD')).toBe(1200);
      expect(parseMajorToMinor(' 1,234.50 ', 'SGD')).toBe(123450);
      expect(parseMajorToMinor('.50', 'SGD')).toBe(50);
      expect(parseMajorToMinor('12.', 'SGD')).toBe(1200);
      expect(parseMajorToMinor('-0.00', 'SGD')).toBe(0);
    });

    it('rejects excessive decimals, scientific notation, empty, and malformed inputs', () => {
      expect(() => parseMajorToMinor('12.345', 'SGD')).toThrow();
      expect(() => parseMajorToMinor('5.5', 'JPY')).toThrow();
      expect(() => parseMajorToMinor('1.2345', 'KWD')).toThrow();
      expect(() => parseMajorToMinor('1e2', 'SGD')).toThrow();
      expect(() => parseMajorToMinor('', 'SGD')).toThrow();
      expect(() => parseMajorToMinor('   ', 'SGD')).toThrow();
      expect(() => parseMajorToMinor('abc', 'SGD')).toThrow();
      expect(() => parseMajorToMinor('--1', 'SGD')).toThrow();
      expect(() => parseMajorToMinor('12..34', 'SGD')).toThrow();
      expect(() => parseMajorToMinor('.', 'SGD')).toThrow();
      expect(() => parseMajorToMinor('-', 'SGD')).toThrow();
      expect(() => parseMajorToMinor('99999999999999999', 'SGD')).toThrow();
      expect(() => parseMajorToMinor('10.00', 'SG')).toThrow();
    });
  });

  describe('formatMinor', () => {
    it('formats minor units deterministically for 0, 2, and 3 decimal currencies', () => {
      expect(formatMinor(1250, 'SGD')).toBe('SGD 12.50');
      expect(formatMinor(-1250, 'sgd')).toBe('-SGD 12.50');
      expect(formatMinor(5, 'SGD')).toBe('SGD 0.05');
      expect(formatMinor(0, 'SGD')).toBe('SGD 0.00');
      expect(formatMinor(500, 'JPY')).toBe('JPY 500');
      expect(formatMinor(-500, 'JPY')).toBe('-JPY 500');
      expect(formatMinor(0, 'JPY')).toBe('JPY 0');
      expect(formatMinor(1250, 'KWD')).toBe('KWD 1.250');
      expect(formatMinor(5, 'KWD')).toBe('KWD 0.005');
      expect(formatMinor(-5, 'KWD')).toBe('-KWD 0.005');
    });

    it('throws on non-safe integer minor units or invalid currency', () => {
      expect(() => formatMinor(12.5, 'SGD')).toThrow();
      expect(() => formatMinor(100, 'SG')).toThrow();
    });
  });
});
