/** @jest-environment node */

import { describe, expect, it } from '@jest/globals';
import type { ParseResult, RawMessage } from '../../index';

declare const require: (id: string) => unknown;

interface NodeDirEntry {
  readonly name: string;
  isFile(): boolean;
}

interface NodeFs {
  existsSync(filePath: string): boolean;
  readFileSync(filePath: string, encoding: 'utf8'): string;
  readdirSync(
    dirPath: string,
    options: { readonly withFileTypes: true },
  ): NodeDirEntry[];
}

interface NodePath {
  basename(filePath: string, suffix?: string): string;
  join(...paths: string[]): string;
}

const fs = require('node:fs') as NodeFs;
const path = require('node:path') as NodePath;

export type GoldenExpectedFixture =
  | { readonly matches: false }
  | { readonly matches: true; readonly parseResult: ParseResult };

export interface GoldenFixtureEntry {
  readonly name: string;
  readonly emlPath: string;
  readonly expectedPath: string;
  readonly message: RawMessage;
  readonly expected: GoldenExpectedFixture;
}

const FIXTURE_SOURCE_ID = 'fixture-eml';

function normalizeLineEndings(raw: string): string {
  return raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function parseRfc5322Headers(headerBlock: string): Map<string, string> {
  const unfolded = headerBlock.replace(/\n[ \t]+/g, ' ');
  const headers = new Map<string, string>();

  for (const line of unfolded.split('\n')) {
    if (line.length === 0) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;
    const name = line.slice(0, colonIdx).trim().toLowerCase();
    const value = line.slice(colonIdx + 1).trim();
    if (!headers.has(name)) {
      headers.set(name, value);
    }
  }

  return headers;
}

function requireHeader(
  headers: ReadonlyMap<string, string>,
  name: string,
  emlPath: string,
): string {
  const value = headers.get(name.toLowerCase());
  if (value === undefined || value.length === 0) {
    throw new Error(`Missing required "${name}" header in ${emlPath}`);
  }
  return value;
}

function extractSourceMessageId(
  headers: ReadonlyMap<string, string>,
  emlPath: string,
): string {
  const rawMessageId = headers.get('message-id');
  if (rawMessageId !== undefined) {
    const stripped = rawMessageId.trim().replace(/^<|>$/g, '').trim();
    if (stripped.length > 0) {
      return stripped;
    }
  }
  return path.basename(emlPath, '.eml');
}

/**
 * Loads a synthetic/redacted RFC-5322 `.eml` fixture into a `RawMessage`.
 */
export function loadEmlFixture(emlPath: string): RawMessage {
  const rawContent = fs.readFileSync(emlPath, 'utf8');
  const normalized = normalizeLineEndings(rawContent);
  const separatorIdx = normalized.indexOf('\n\n');

  if (separatorIdx < 0) {
    throw new Error(
      `Invalid .eml fixture (missing header/body blank line separator): ${emlPath}`,
    );
  }

  const headerBlock = normalized.slice(0, separatorIdx);
  const bodyText = normalized.slice(separatorIdx + 2);
  const headers = parseRfc5322Headers(headerBlock);

  const from = requireHeader(headers, 'From', emlPath);
  const subject = requireHeader(headers, 'Subject', emlPath);
  const dateRaw = requireHeader(headers, 'Date', emlPath);

  const parsedMs = Date.parse(dateRaw);
  if (Number.isNaN(parsedMs)) {
    throw new Error(`Invalid "Date" header "${dateRaw}" in ${emlPath}`);
  }

  return {
    sourceId: FIXTURE_SOURCE_ID,
    sourceMessageId: extractSourceMessageId(headers, emlPath),
    receivedAt: new Date(parsedMs).toISOString(),
    from,
    subject,
    bodyText,
  };
}

/**
 * Discovers all `.eml` + `.expected.json` golden fixture pairs in `dirPath` sorted by name.
 */
export function listGoldenFixtures(dirPath: string): GoldenFixtureEntry[] {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const emlFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.eml'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  return emlFiles.map((fileName) => {
    const name = fileName.slice(0, -'.eml'.length);
    const emlPath = path.join(dirPath, fileName);
    const expectedPath = path.join(dirPath, `${name}.expected.json`);

    if (!fs.existsSync(expectedPath)) {
      throw new Error(
        `Missing matching expected fixture file "${name}.expected.json" for ${emlPath}`,
      );
    }

    const expected = JSON.parse(
      fs.readFileSync(expectedPath, 'utf8'),
    ) as GoldenExpectedFixture;

    return {
      name,
      emlPath,
      expectedPath,
      message: loadEmlFixture(emlPath),
      expected,
    };
  });
}

if (
  typeof expect === 'function' &&
  typeof expect.getState === 'function' &&
  expect.getState().testPath?.endsWith('emlFixtureLoader.ts')
) {
  describe('emlFixtureLoader helper', () => {
    it('exports loadEmlFixture and listGoldenFixtures', () => {
      expect(typeof loadEmlFixture).toBe('function');
      expect(typeof listGoldenFixtures).toBe('function');
    });
  });
}
