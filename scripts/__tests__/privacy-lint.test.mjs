import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runPrivacyLint } from '../privacy-lint.mjs';

function makeTempRepo(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'privacy-lint-test-'));
  for (const [relPath, content] of Object.entries(files)) {
    const fullPath = path.join(dir, relPath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content, 'utf8');
  }
  return dir;
}

function withTempRepo(files, fn) {
  const dir = makeTempRepo(files);
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('1. rejects banned analytics/telemetry packages in package.json and passes clean manifest', () => {
  const bannedPackages = [
    '@sentry/react-native',
    'sentry-expo',
    '@react-native-firebase/analytics',
    '@react-native-firebase/crashlytics',
    'mixpanel-react-native',
    'amplitude',
    'posthog-react-native',
    'expo-insights',
    'expo-updates',
    '@segment/analytics-react-native',
  ];

  for (const pkg of bannedPackages) {
    withTempRepo(
      {
        'package.json': JSON.stringify({
          name: 'fixture-app',
          dependencies: { [pkg]: '1.0.0' },
        }),
      },
      (dir) => {
        const result = runPrivacyLint(dir);
        assert.equal(result.ok, false, `Expected ${pkg} to be rejected`);
        assert.ok(
          result.errors.some((err) => err.includes(pkg)),
          `Expected error mentioning ${pkg}, got: ${JSON.stringify(result.errors)}`
        );
      }
    );
  }

  withTempRepo(
    {
      'package.json': JSON.stringify({
        name: 'fixture-app',
        dependencies: {
          expo: '~58.1.3',
          'expo-sqlite': '~58.0.19',
          'expo-secure-store': '~58.0.4',
        },
      }),
    },
    (dir) => {
      const result = runPrivacyLint(dir);
      assert.equal(result.ok, true, JSON.stringify(result.errors));
      assert.equal(result.errors.length, 0);
    }
  );
});

test('2. rejects app.config.ts when expo-sqlite lacks useSQLCipher: true and passes when enabled', () => {
  withTempRepo(
    {
      'app.config.ts': `
        export default {
          name: 'expenses-app',
          plugins: [['expo-sqlite', { useSQLCipher: false }], 'expo-secure-store'],
        };
      `,
    },
    (dir) => {
      const result = runPrivacyLint(dir);
      assert.equal(result.ok, false);
      assert.ok(
        result.errors.some((err) => err.includes('useSQLCipher')),
        JSON.stringify(result.errors)
      );
    }
  );

  withTempRepo(
    {
      'app.config.ts': `
        export default {
          name: 'expenses-app',
          plugins: ['expo-sqlite', 'expo-secure-store'],
        };
      `,
    },
    (dir) => {
      const result = runPrivacyLint(dir);
      assert.equal(result.ok, false);
    }
  );

  withTempRepo(
    {
      'app.config.ts': `
        export default {
          name: 'expenses-app',
          plugins: [['expo-sqlite', { useSQLCipher: true }], 'expo-secure-store'],
        };
      `,
    },
    (dir) => {
      const result = runPrivacyLint(dir);
      assert.equal(result.ok, true, JSON.stringify(result.errors));
    }
  );
});

test('3. rejects forbidden Keychain accessibility identifiers in src/ and allows AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY', () => {
  const forbidden = [
    'WHEN_UNLOCKED',
    'WHEN_UNLOCKED_THIS_DEVICE_ONLY',
    'ALWAYS',
    'ALWAYS_THIS_DEVICE_ONLY',
    'AFTER_FIRST_UNLOCK',
  ];

  for (const identifier of forbidden) {
    withTempRepo(
      {
        'src/persistence/keychain.ts': `export const ACCESSIBILITY = SecureStore.${identifier};\n`,
      },
      (dir) => {
        const result = runPrivacyLint(dir);
        assert.equal(result.ok, false, `Expected ${identifier} to fail`);
        assert.ok(
          result.errors.some((err) => err.includes(identifier)),
          JSON.stringify(result.errors)
        );
      }
    );
  }

  withTempRepo(
    {
      'src/persistence/keychain.ts':
        "export const ACCESSIBILITY = 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY';\n",
    },
    (dir) => {
      const result = runPrivacyLint(dir);
      assert.equal(result.ok, true, JSON.stringify(result.errors));
    }
  );
});

test('4. rejects non-allowlisted outbound URLs in non-test src/ files and allows googleapis.com / accounts.google.com', () => {
  const badUrls = [
    'https://api.evil-tracker.example.net/collect',
    'http://gmail.googleapis.com/gmail/v1/users/me/messages',
    'https://accounts.google.com.attacker.org/oauth',
  ];

  for (const url of badUrls) {
    withTempRepo(
      {
        'src/ingestion/client.ts': `export const ENDPOINT = '${url}';\n`,
      },
      (dir) => {
        const result = runPrivacyLint(dir);
        assert.equal(result.ok, false, `Expected ${url} to be rejected`);
        assert.ok(
          result.errors.some((err) => err.includes(url)),
          JSON.stringify(result.errors)
        );
      }
    );
  }

  withTempRepo(
    {
      'src/ingestion/client.ts': [
        "export const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';",
        "export const GMAIL_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';",
        "export const WWW_GOOGLE_URL = 'https://www.googleapis.com/auth/gmail.readonly';",
      ].join('\n'),
      'src/ingestion/__tests__/client.test.ts':
        "export const TEST_URL = 'https://non-allowlisted.example.org/ignored-in-tests';\n",
    },
    (dir) => {
      const result = runPrivacyLint(dir);
      assert.equal(result.ok, true, JSON.stringify(result.errors));
    }
  );
});

test('5. rejects console.* calls referencing sensitive identifiers in non-test src/ and passes sanitized logs', () => {
  const sensitiveIds = [
    'bodyText',
    'subject',
    'counterparty',
    'providerRef',
    'amountMinor',
    'accessToken',
    'refreshToken',
    'encryptionKey',
    'dbKey',
    'rawMessage',
  ];

  for (const id of sensitiveIds) {
    withTempRepo(
      {
        'src/ingestion/sync.ts': `export function logBad(msg: any) {\n  console.log('debug', msg.${id});\n}\n`,
      },
      (dir) => {
        const result = runPrivacyLint(dir);
        assert.equal(result.ok, false, `Expected console.log with ${id} to fail`);
        assert.ok(
          result.errors.some((err) => err.includes(id)),
          JSON.stringify(result.errors)
        );
      }
    );
  }

  withTempRepo(
    {
      'src/ingestion/sync.ts': [
        'export function logSafe(count: number) {',
        "  console.info('sync_complete', { count });",
        '}',
      ].join('\n'),
      'src/ingestion/__tests__/sync.test.ts':
        "console.debug('test-only fixture', { bodyText: 'ok' });\n",
    },
    (dir) => {
      const result = runPrivacyLint(dir);
      assert.equal(result.ok, true, JSON.stringify(result.errors));
    }
  );
});

test('6. rejects real/non-example email addresses across src/, fixtures/, docs/, skills/, scripts/', () => {
  const disallowedEmail = ['alice.tan', 'gmail.com'].join('@');
  const folders = [
    'src/domain/sample.ts',
    'fixtures/paylah.eml',
    'docs/sample.md',
    'skills/sample/SKILL.md',
    'scripts/sample.mjs',
  ];

  for (const relPath of folders) {
    withTempRepo(
      {
        [relPath]: `From: ${disallowedEmail}\n`,
      },
      (dir) => {
        const result = runPrivacyLint(dir);
        assert.equal(result.ok, false, `Expected ${relPath} with real email to fail`);
        assert.ok(
          result.errors.some((err) => err.includes(disallowedEmail)),
          JSON.stringify(result.errors)
        );
      }
    );
  }

  withTempRepo(
    {
      'fixtures/paylah.eml': [
        'From: paylah.alert@example.invalid',
        'To: user@example.com',
        'Cc: bot@users.noreply.github.com',
      ].join('\n'),
      'docs/note.md': 'Contact support@example.com for synthetic examples.\n',
    },
    (dir) => {
      const result = runPrivacyLint(dir);
      assert.equal(result.ok, true, JSON.stringify(result.errors));
    }
  );
});

test('7. rejects EXPO_PUBLIC_E2E_FAKE_GMAIL in eas.json preview or production profiles and allows it in e2e-simulator', () => {
  for (const profileName of ['preview', 'production']) {
    for (const flagValue of ['1', '0']) {
      withTempRepo(
        {
          'eas.json': JSON.stringify({
            build: {
              'development-simulator': {
                extends: 'development',
                ios: { simulator: true },
              },
              'e2e-simulator': {
                extends: 'development-simulator',
                env: { EXPO_PUBLIC_E2E_FAKE_GMAIL: '1' },
              },
              [profileName]: {
                env: { EXPO_PUBLIC_E2E_FAKE_GMAIL: flagValue },
              },
            },
          }),
        },
        (dir) => {
          const result = runPrivacyLint(dir);
          assert.equal(
            result.ok,
            false,
            `Expected ${profileName} with EXPO_PUBLIC_E2E_FAKE_GMAIL=${flagValue} to fail`
          );
          assert.ok(
            result.errors.some(
              (err) =>
                err.includes(profileName) &&
                err.includes('EXPO_PUBLIC_E2E_FAKE_GMAIL')
            ),
            JSON.stringify(result.errors)
          );
        }
      );
    }
  }

  withTempRepo(
    {
      'eas.json': JSON.stringify({
        build: {
          'development-simulator': {
            extends: 'development',
            ios: { simulator: true },
          },
          'e2e-simulator': {
            extends: 'development-simulator',
            env: { EXPO_PUBLIC_E2E_FAKE_GMAIL: '1' },
          },
          preview: {
            distribution: 'internal',
          },
          production: {
            autoIncrement: true,
          },
        },
      }),
    },
    (dir) => {
      const result = runPrivacyLint(dir);
      assert.equal(result.ok, true, JSON.stringify(result.errors));
    }
  );
});
