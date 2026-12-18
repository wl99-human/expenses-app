#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const BANNED_ANALYTICS_PACKAGES = new Set([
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
]);

const ALLOWED_EMAIL_DOMAINS = new Set([
  'example.com',
  'example.invalid',
  'users.noreply.github.com',
]);

const FORBIDDEN_KEYCHAIN_RE =
  /\b(WHEN_UNLOCKED_THIS_DEVICE_ONLY|WHEN_UNLOCKED|ALWAYS_THIS_DEVICE_ONLY|ALWAYS|AFTER_FIRST_UNLOCK(?!_THIS_DEVICE_ONLY))\b/g;

const SENSITIVE_LOG_IDENTIFIERS_RE =
  /\b(bodyText|subject|counterparty|providerRef|amountMinor|accessToken|refreshToken|encryptionKey|dbKey|rawMessage)\b/;

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;
const URL_RE = /https?:\/\/[^\s'"`<>)\]}]+/gi;
const CONSOLE_CALL_RE = /\bconsole\.(log|info|warn|error|debug)\s*\(/g;

const IGNORED_DIRS = new Set(['node_modules', '.git', 'coverage', 'dist', '.expo']);
const CODE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.md',
  '.eml',
  '.txt',
  '.yml',
  '.yaml',
]);

function toPosixRel(rootDir, fullPath) {
  return path.relative(rootDir, fullPath).split(path.sep).join('/');
}

function isTestFile(relPath) {
  return (
    /(?:^|\/)__(?:tests|mocks)__\//.test(relPath) ||
    /\.(?:test|spec)\.[jt]sx?$/.test(relPath) ||
    /\.d\.ts$/.test(relPath)
  );
}

function walkFiles(dir, { skipPrivateFixtures = false } = {}, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (skipPrivateFixtures && entry.name === 'private') continue;
      walkFiles(fullPath, { skipPrivateFixtures }, out);
    } else if (entry.isFile()) {
      if (skipPrivateFixtures && entry.name.endsWith('.local.eml')) continue;
      out.push(fullPath);
    }
  }
  return out;
}

/**
 * Strip // and /* * / comments while preserving string/template literals untouched.
 */
function stripJsComments(source) {
  let out = '';
  let i = 0;
  const len = source.length;
  let quote = null;

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < len) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      i += 1;
      continue;
    }

    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n' && source[i] !== '\r') {
        i += 1;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n';
        i += 1;
      }
      i += 2;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

function isAllowedOutboundUrl(rawUrl) {
  const cleaned = rawUrl.replace(/[,;.]+$/, '');
  if (cleaned.startsWith('http://www.w3.org/')) {
    return true;
  }
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'accounts.google.com' || /^(?:[a-z0-9-]+\.)+googleapis\.com$/.test(host);
  } catch {
    return false;
  }
}

function extractBalancedCallArgs(code, openParenIndex) {
  let depth = 1;
  let i = openParenIndex + 1;
  let quote = null;

  while (i < code.length && depth > 0) {
    const ch = code[i];
    if (quote) {
      if (ch === '\\' && i + 1 < code.length) {
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      i += 1;
      continue;
    }

    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
    } else if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth === 0) {
        return code.slice(openParenIndex + 1, i);
      }
    }
    i += 1;
  }

  return code.slice(openParenIndex + 1);
}

function checkPackageJson(rootDir, errors, scanned) {
  const pkgPath = path.join(rootDir, 'package.json');
  if (!fs.existsSync(pkgPath)) return;
  scanned.add(pkgPath);

  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  } catch (err) {
    errors.push(`package.json: failed to parse JSON (${err.message})`);
    return;
  }

  const sections = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
  for (const section of sections) {
    const deps = pkg?.[section];
    if (!deps || typeof deps !== 'object') continue;
    for (const name of Object.keys(deps)) {
      if (BANNED_ANALYTICS_PACKAGES.has(name)) {
        errors.push(
          `package.json: banned analytics/telemetry dependency "${name}" in ${section}.`
        );
      }
    }
  }
}

function checkAppConfig(rootDir, errors, scanned) {
  const configPath = path.join(rootDir, 'app.config.ts');
  if (!fs.existsSync(configPath)) return;
  scanned.add(configPath);

  const raw = fs.readFileSync(configPath, 'utf8');
  const stripped = stripJsComments(raw);
  const hasSqlCipher =
    /\[\s*['"]expo-sqlite['"]\s*,\s*\{[^}]*\buseSQLCipher\s*:\s*true\b[^}]*\}\s*\]/s.test(
      stripped
    );

  if (!hasSqlCipher) {
    errors.push(
      "app.config.ts: 'expo-sqlite' plugin must explicitly configure { useSQLCipher: true }."
    );
  }
}

function checkEasConfig(rootDir, errors, scanned) {
  const easPath = path.join(rootDir, 'eas.json');
  if (!fs.existsSync(easPath)) return;
  scanned.add(easPath);

  let easConfig;
  try {
    easConfig = JSON.parse(fs.readFileSync(easPath, 'utf8'));
  } catch (err) {
    errors.push(`eas.json: failed to parse JSON (${err.message})`);
    return;
  }

  for (const profileName of ['preview', 'production']) {
    const profile = easConfig?.build?.[profileName];
    if (
      profile?.env &&
      Object.prototype.hasOwnProperty.call(profile.env, 'EXPO_PUBLIC_E2E_FAKE_GMAIL')
    ) {
      errors.push(
        `eas.json: build.${profileName}.env must not define EXPO_PUBLIC_E2E_FAKE_GMAIL (restricted to e2e-simulator builds).`
      );
    }
  }
}

function checkSrcCode(rootDir, errors, scanned) {
  const srcDir = path.join(rootDir, 'src');
  const files = walkFiles(srcDir).filter((filePath) =>
    CODE_EXTENSIONS.has(path.extname(filePath).toLowerCase())
  );

  for (const filePath of files) {
    scanned.add(filePath);
    const relPath = toPosixRel(rootDir, filePath);
    const raw = fs.readFileSync(filePath, 'utf8');
    const code = stripJsComments(raw);

    // 3. Keychain accessibility check across src/
    FORBIDDEN_KEYCHAIN_RE.lastIndex = 0;
    let kcMatch;
    while ((kcMatch = FORBIDDEN_KEYCHAIN_RE.exec(code)) !== null) {
      errors.push(
        `${relPath}: forbidden Keychain accessibility constant "${kcMatch[1]}" (use AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY).`
      );
    }

    if (isTestFile(relPath)) continue;

    // 4. Outbound URL allowlist in non-test src/
    URL_RE.lastIndex = 0;
    let urlMatch;
    while ((urlMatch = URL_RE.exec(code)) !== null) {
      const candidate = urlMatch[0];
      if (!isAllowedOutboundUrl(candidate)) {
        errors.push(
          `${relPath}: disallowed outbound URL "${candidate}" (only https://accounts.google.com and https://*.googleapis.com are permitted).`
        );
      }
    }

    // 5. Sensitive console.* log hygiene in non-test src/
    CONSOLE_CALL_RE.lastIndex = 0;
    let consoleMatch;
    while ((consoleMatch = CONSOLE_CALL_RE.exec(code)) !== null) {
      const openParenIndex = consoleMatch.index + consoleMatch[0].length - 1;
      const argsText = extractBalancedCallArgs(code, openParenIndex);
      const sensitiveMatch = argsText.match(SENSITIVE_LOG_IDENTIFIERS_RE);
      if (sensitiveMatch) {
        errors.push(
          `${relPath}: console.${consoleMatch[1]} references sensitive identifier "${sensitiveMatch[1]}".`
        );
      }
    }
  }
}

function checkSyntheticEmails(rootDir, errors, scanned) {
  const targetDirs = ['src', 'fixtures', 'docs', 'skills', 'scripts'];

  for (const dirName of targetDirs) {
    const absDir = path.join(rootDir, dirName);
    const files = walkFiles(absDir, { skipPrivateFixtures: dirName === 'fixtures' }).filter(
      (filePath) => TEXT_EXTENSIONS.has(path.extname(filePath).toLowerCase())
    );

    for (const filePath of files) {
      scanned.add(filePath);
      const relPath = toPosixRel(rootDir, filePath);
      const content = fs.readFileSync(filePath, 'utf8');
      EMAIL_RE.lastIndex = 0;
      let emailMatch;
      while ((emailMatch = EMAIL_RE.exec(content)) !== null) {
        const domain = emailMatch[1].toLowerCase();
        if (!ALLOWED_EMAIL_DOMAINS.has(domain)) {
          errors.push(
            `${relPath}: disallowed non-synthetic email address "${emailMatch[0]}" (use @example.com, @example.invalid, or @users.noreply.github.com).`
          );
        }
      }
    }
  }
}

export function runPrivacyLint(rootDir) {
  const resolvedRoot = path.resolve(rootDir);
  const errors = [];
  const scanned = new Set();

  checkPackageJson(resolvedRoot, errors, scanned);
  checkAppConfig(resolvedRoot, errors, scanned);
  checkEasConfig(resolvedRoot, errors, scanned);
  checkSrcCode(resolvedRoot, errors, scanned);
  checkSyntheticEmails(resolvedRoot, errors, scanned);

  return {
    ok: errors.length === 0,
    errors,
    filesScanned: scanned.size,
  };
}

const isMain =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const result = runPrivacyLint(repoRoot);
  if (!result.ok) {
    console.error(`Privacy lint failed with ${result.errors.length} error(s):`);
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  console.log(`Privacy lint passed (${result.filesScanned} file(s) scanned, 0 errors).`);
}
