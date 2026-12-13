import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { ESLint } from 'eslint';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

async function lintSnippet(relPath, code) {
  const eslint = new ESLint({ cwd: ROOT });
  const [result] = await eslint.lintText(code, {
    filePath: path.join(ROOT, relPath),
  });
  return result;
}

function assertRestrictedImportError(result, context) {
  const restricted = result.messages.filter(
    (msg) => msg.ruleId === 'no-restricted-imports' && msg.severity === 2
  );
  assert.ok(
    restricted.length > 0,
    `Expected no-restricted-imports error for ${context}, got: ${JSON.stringify(result.messages)}`
  );
}

test('src/domain rejects react-native, expo-sqlite, and other src layers', async () => {
  const forbiddenImports = [
    "import { View } from 'react-native';\nexport const x = View;\n",
    "import * as SQLite from 'expo-sqlite';\nexport const x = SQLite;\n",
    "import { x } from '../ingestion';\nexport { x };\n",
    "import { x } from '../persistence';\nexport { x };\n",
    "import { x } from '../ui';\nexport { x };\n",
  ];

  for (const code of forbiddenImports) {
    const result = await lintSnippet('src/domain/sample.ts', code);
    assertRestrictedImportError(result, code.trim());
  }

  const valid = await lintSnippet(
    'src/domain/sample.ts',
    "export type TxnKind = 'merchant_payment';\nexport const DEFAULT_CURRENCY = 'SGD' as const;\n"
  );
  assert.equal(valid.errorCount, 0, JSON.stringify(valid.messages));
});

test('src/ingestion rejects react-native and ../ui while allowing ../domain', async () => {
  const forbiddenImports = [
    "import { Text } from 'react-native';\nexport const x = Text;\n",
    "import { App } from '../ui';\nexport const x = App;\n",
  ];

  for (const code of forbiddenImports) {
    const result = await lintSnippet('src/ingestion/sample.ts', code);
    assertRestrictedImportError(result, code.trim());
  }

  const valid = await lintSnippet(
    'src/ingestion/sample.ts',
    "import type { TxnKind } from '../domain';\nexport const kind: TxnKind = 'merchant_payment';\n"
  );
  assert.equal(valid.errorCount, 0, JSON.stringify(valid.messages));
});

test('src/persistence rejects react-native, ../ui, and ../ingestion while allowing ../domain', async () => {
  const forbiddenImports = [
    "import { View } from 'react-native';\nexport const x = View;\n",
    "import { App } from '../ui';\nexport const x = App;\n",
    "import { parse } from '../ingestion';\nexport const x = parse;\n",
  ];

  for (const code of forbiddenImports) {
    const result = await lintSnippet('src/persistence/sample.ts', code);
    assertRestrictedImportError(result, code.trim());
  }

  const valid = await lintSnippet(
    'src/persistence/sample.ts',
    "import type { TxnKind } from '../domain';\nexport const kind: TxnKind = 'merchant_payment';\n"
  );
  assert.equal(valid.errorCount, 0, JSON.stringify(valid.messages));
});

test('src/ui rejects direct expo-sqlite, drizzle-orm, and expo-secure-store while allowing layers and react-native', async () => {
  const forbiddenImports = [
    "import * as SQLite from 'expo-sqlite';\nexport const x = SQLite;\n",
    "import { sqliteTable } from 'drizzle-orm/sqlite-core';\nexport const x = sqliteTable;\n",
    "import * as SecureStore from 'expo-secure-store';\nexport const x = SecureStore;\n",
  ];

  for (const code of forbiddenImports) {
    const result = await lintSnippet('src/ui/sample.tsx', code);
    assertRestrictedImportError(result, code.trim());
  }

  const valid = await lintSnippet(
    'src/ui/sample.tsx',
    [
      "import { View } from 'react-native';",
      "import { DEFAULT_CURRENCY } from '../domain';",
      "import { DATABASE_FILENAME } from '../persistence';",
      "import { isAllowedNetworkHost } from '../ingestion';",
      'export const Screen = () => View ?? DEFAULT_CURRENCY ?? DATABASE_FILENAME ?? isAllowedNetworkHost;',
      '',
    ].join('\n')
  );
  assert.equal(valid.errorCount, 0, JSON.stringify(valid.messages));
});
