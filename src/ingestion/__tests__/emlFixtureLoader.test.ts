/** @jest-environment node */

import { afterEach, describe, expect, it } from '@jest/globals';
import type { TxnKind } from '../../domain';
import {
  listGoldenFixtures,
  loadEmlFixture,
  type GoldenExpectedFixture,
} from './helpers/emlFixtureLoader';

declare const require: (id: string) => unknown;
declare const __dirname: string;

interface NodeFsTest {
  existsSync(filePath: string): boolean;
  readFileSync(filePath: string, encoding: 'utf8'): string;
  mkdtempSync(prefix: string): string;
  writeFileSync(filePath: string, data: string, encoding: 'utf8'): void;
  rmSync(targetPath: string, options: { recursive: boolean; force: boolean }): void;
}

interface NodeOsTest {
  tmpdir(): string;
}

interface NodePathTest {
  join(...paths: string[]): string;
  resolve(...paths: string[]): string;
}

const fs = require('node:fs') as NodeFsTest;
const os = require('node:os') as NodeOsTest;
const path = require('node:path') as NodePathTest;

const FIXTURES_V1_DIR = path.resolve(
  __dirname,
  '../../../fixtures/dbs-paylah/v1',
);

const EXPECTED_FIXTURE_NAMES = [
  'bill-payment',
  'inflow',
  'merchant-payment',
  'merchant-payment-no-ref',
  'non-match-other-bank',
  'non-match-promo',
  'refund',
  'review-conflicting-kind',
  'review-invalid-amount',
  'review-invalid-timestamp',
  'review-missing-counterparty',
  'review-unrecognized-template',
  'transfer-sent',
] as const;

const VALID_TXN_KINDS = new Set<TxnKind>([
  'merchant_payment',
  'bill_payment',
  'transfer_sent',
  'refund',
  'inflow',
]);

const ALLOWED_EMAIL_DOMAINS = new Set(['example.com', 'example.invalid']);
const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;

function assertValidExpectedContract(expected: GoldenExpectedFixture): void {
  if (!expected.matches) {
    expect(Object.keys(expected)).toEqual(['matches']);
    return;
  }

  expect(expected.matches).toBe(true);
  expect(expected.parseResult).toBeDefined();

  if (expected.parseResult.status === 'ok') {
    const { txn } = expected.parseResult;
    expect(txn.providerId).toBe('dbs-paylah');
    expect(
      txn.providerRef === null || typeof txn.providerRef === 'string',
    ).toBe(true);
    expect(VALID_TXN_KINDS.has(txn.kind)).toBe(true);
    expect(Number.isInteger(txn.amountMinor)).toBe(true);
    expect(txn.amountMinor).toBeGreaterThan(0);
    expect(txn.currency).toMatch(/^[A-Z]{3}$/);
    expect(txn.counterparty.trim().length).toBeGreaterThan(0);
    expect(txn.occurredAt).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    );
    expect(Number.isNaN(Date.parse(txn.occurredAt))).toBe(false);
    expect(txn.parserVersion).toBe('dbs-paylah@1.0.0');
    return;
  }

  expect(expected.parseResult.status).toBe('review');
  expect(expected.parseResult.reason.trim().length).toBeGreaterThan(0);
  if (expected.parseResult.partial !== undefined) {
    for (const value of Object.values(expected.parseResult.partial)) {
      expect(value).not.toBeUndefined();
    }
  }
}

describe('emlFixtureLoader & DBS PayLah v1 golden fixtures', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('discovers all 13 .eml fixtures with matching .expected.json files and valid contracts', () => {
    const entries = listGoldenFixtures(FIXTURES_V1_DIR);

    expect(entries).toHaveLength(13);
    expect(entries.map((e) => e.name).sort()).toEqual([
      ...EXPECTED_FIXTURE_NAMES,
    ]);

    for (const entry of entries) {
      expect(fs.existsSync(entry.emlPath)).toBe(true);
      expect(fs.existsSync(entry.expectedPath)).toBe(true);

      const rawEml = fs.readFileSync(entry.emlPath, 'utf8');
      EMAIL_REGEX.lastIndex = 0;
      let match: RegExpExecArray | null;
      const foundEmails: string[] = [];
      while ((match = EMAIL_REGEX.exec(rawEml)) !== null) {
        foundEmails.push(match[0]);
        const domain = (match[1] ?? '').toLowerCase();
        expect(ALLOWED_EMAIL_DOMAINS.has(domain)).toBe(true);
      }
      expect(foundEmails.length).toBeGreaterThan(0);

      expect(entry.message.sourceId).toBe('fixture-eml');
      expect(entry.message.sourceMessageId.length).toBeGreaterThan(0);
      expect(entry.message.from.length).toBeGreaterThan(0);
      expect(entry.message.subject.length).toBeGreaterThan(0);
      expect(entry.message.receivedAt).toMatch(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
      );
      expect(entry.message.bodyText).not.toContain('\r\n');

      assertValidExpectedContract(entry.expected);
    }
  });

  it('parses RFC-5322 headers, folded lines, CRLF line endings, UTC Date, and Message-ID fallback', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eml-loader-test-'));
    tempDirs.push(tmpDir);

    const crlfWithMessageId = path.join(tmpDir, 'with-id.eml');
    fs.writeFileSync(
      crlfWithMessageId,
      [
        'From: DBS PayLah! <paylah.alert@example.com>',
        'To: user@example.com',
        'Subject: DBS PayLah! - Folded',
        ' Subject Line',
        'Date: Thu, 01 Jan 2026 12:30:00 +0800',
        'Message-ID: <synth-test-001@example.invalid>',
        '',
        'Payment Made via PayLah!',
        'Amount: SGD 12.50',
        '',
      ].join('\r\n'),
      'utf8',
    );

    const msgWithId = loadEmlFixture(crlfWithMessageId);
    expect(msgWithId).toEqual({
      sourceId: 'fixture-eml',
      sourceMessageId: 'synth-test-001@example.invalid',
      receivedAt: '2026-01-01T04:30:00.000Z',
      from: 'DBS PayLah! <paylah.alert@example.com>',
      subject: 'DBS PayLah! - Folded Subject Line',
      bodyText: 'Payment Made via PayLah!\nAmount: SGD 12.50\n',
    });

    const withoutMessageId = path.join(tmpDir, 'fallback-name.eml');
    fs.writeFileSync(
      withoutMessageId,
      [
        'From: Alerts <card.alerts@example.invalid>',
        'Subject: Card Transaction Alert',
        'Date: Sat, 03 Jan 2026 19:45:30 +0800',
        '',
        'Line 1',
        'Line 2',
      ].join('\n'),
      'utf8',
    );

    const msgWithoutId = loadEmlFixture(withoutMessageId);
    expect(msgWithoutId).toEqual({
      sourceId: 'fixture-eml',
      sourceMessageId: 'fallback-name',
      receivedAt: '2026-01-03T11:45:30.000Z',
      from: 'Alerts <card.alerts@example.invalid>',
      subject: 'Card Transaction Alert',
      bodyText: 'Line 1\nLine 2',
    });
  });

  it('throws descriptive errors for malformed .eml files or missing .expected.json', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eml-loader-err-'));
    tempDirs.push(tmpDir);

    const missingExpectedEml = path.join(tmpDir, 'orphan.eml');
    fs.writeFileSync(
      missingExpectedEml,
      [
        'From: DBS PayLah! <paylah.alert@example.com>',
        'Subject: Test',
        'Date: Thu, 01 Jan 2026 12:30:00 +0800',
        '',
        'Body',
      ].join('\n'),
      'utf8',
    );
    expect(() => listGoldenFixtures(tmpDir)).toThrow(/orphan\.expected\.json/);

    const badDateEml = path.join(tmpDir, 'bad-date.eml');
    fs.writeFileSync(
      badDateEml,
      [
        'From: DBS PayLah! <paylah.alert@example.com>',
        'Subject: Test',
        'Date: not-a-valid-date',
        '',
        'Body',
      ].join('\n'),
      'utf8',
    );
    expect(() => loadEmlFixture(badDateEml)).toThrow(/Date/i);

    const noSeparatorEml = path.join(tmpDir, 'no-sep.eml');
    fs.writeFileSync(
      noSeparatorEml,
      'From: DBS PayLah! <paylah.alert@example.com>',
      'utf8',
    );
    expect(() => loadEmlFixture(noSeparatorEml)).toThrow(/header/i);
  });
});
