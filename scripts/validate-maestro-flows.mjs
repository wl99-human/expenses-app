#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REQUIRED_MAESTRO_FLOWS = Object.freeze([
  '01-onboarding.yaml',
  '02-expense-list-totals.yaml',
  '03-expense-detail-edit.yaml',
  '04-needs-review.yaml',
  '05-settings-wipe.yaml',
]);

const EXPECTED_APP_ID = 'com.wl99human.expensesapp';
const ALLOWED_EMAIL_DOMAINS = new Set(['example.com', 'example.invalid']);
const BOOTSTRAP_TEST_IDS = new Set([
  'app-bootstrap-loading',
  'app-bootstrap-retry-button',
]);
const ALLOWED_ID_PREFIXES = [
  'expense-row-',
  'review-row-',
  'detail-category-',
  'review-category-',
  'review-kind-',
];

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;
const DOC_SEPARATOR_RE = /^\s*---\s*$/m;
const APP_ID_RE = /^\s*appId\s*:\s*(?:"([^"]+)"|'([^']+)'|([^\s#]+))\s*$/m;
const FIXED_WAIT_CMD_RE = /^\s*-\s*(wait|sleep)\b(?:\s*:|\s*$)/i;
const ID_SELECTOR_RE =
  /(?:^|[\s{,])id\s*:\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_.*-]+))/g;

function stripYamlComments(content) {
  return content
    .split(/\r?\n/)
    .map((line) => {
      let quote = null;
      for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (quote) {
          if (ch === '\\' && quote === '"' && i + 1 < line.length) {
            i += 1;
            continue;
          }
          if (ch === quote) {
            quote = null;
          }
          continue;
        }
        if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
          return line.slice(0, i);
        }
      }
      return line;
    })
    .join('\n');
}

function loadAllowedTestIds(rootDir, errors) {
  const allowed = new Set(BOOTSTRAP_TEST_IDS);
  const testIdsPath = path.join(rootDir, 'src', 'ui', 'testIds.ts');
  if (!fs.existsSync(testIdsPath)) {
    errors.push('src/ui/testIds.ts is missing.');
    return allowed;
  }

  const source = fs.readFileSync(testIdsPath, 'utf8');
  const testIdsMatch = source.match(
    /export\s+const\s+TEST_IDS\s*=\s*\{([\s\S]*?)\}\s*as\s+const/
  );
  if (!testIdsMatch) {
    errors.push('src/ui/testIds.ts: unable to locate TEST_IDS export.');
    return allowed;
  }

  const stringLiteralRe = /['"]([a-z0-9][a-z0-9-]*)['"]/g;
  let match;
  while ((match = stringLiteralRe.exec(testIdsMatch[1])) !== null) {
    allowed.add(match[1]);
  }
  return allowed;
}

function isAllowedTestId(selectorId, staticIds) {
  if (staticIds.has(selectorId)) {
    return true;
  }
  return ALLOWED_ID_PREFIXES.some(
    (prefix) => selectorId.startsWith(prefix) && selectorId.length > prefix.length
  );
}

function hasValidLaunchAppClearState(stepsText) {
  const lines = stepsText.split(/\r?\n/);
  let launchCount = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const match = lines[i].match(/^(\s*)-\s*launchApp\b(.*)$/);
    if (!match) continue;

    launchCount += 1;
    const baseIndent = match[1].length;
    const remainder = match[2].trim();
    let blockText = remainder;

    let j = i + 1;
    while (j < lines.length) {
      const nextLine = lines[j];
      if (nextLine.trim() === '') {
        j += 1;
        continue;
      }
      const indentMatch = nextLine.match(/^(\s*)/);
      const nextIndent = indentMatch ? indentMatch[1].length : 0;
      if (nextIndent <= baseIndent && /^\s*-/.test(nextLine)) {
        break;
      }
      if (nextIndent <= baseIndent) {
        break;
      }
      blockText += `\n${nextLine}`;
      j += 1;
    }

    const hasClearTrue = /\bclearState\s*:\s*true\b/.test(blockText);
    const hasClearFalse = /\bclearState\s*:\s*false\b/.test(blockText);
    if (!hasClearTrue || hasClearFalse) {
      return false;
    }
  }

  return launchCount > 0;
}

function validateFlowFile(relPath, rawContent, staticIds, errors) {
  EMAIL_RE.lastIndex = 0;
  let emailMatch;
  while ((emailMatch = EMAIL_RE.exec(rawContent)) !== null) {
    const domain = emailMatch[1].toLowerCase();
    if (!ALLOWED_EMAIL_DOMAINS.has(domain)) {
      errors.push(
        `${relPath}: disallowed non-example email "${emailMatch[0]}" (only @example.com and @example.invalid are permitted).`
      );
    }
  }

  const stripped = stripYamlComments(rawContent);
  const sepMatch = DOC_SEPARATOR_RE.exec(stripped);
  if (!sepMatch) {
    errors.push(`${relPath}: missing Maestro YAML document separator "---".`);
    return;
  }

  const header = stripped.slice(0, sepMatch.index);
  const steps = stripped.slice(sepMatch.index + sepMatch[0].length);

  const appIdMatch = header.match(APP_ID_RE);
  const appId = appIdMatch ? (appIdMatch[1] ?? appIdMatch[2] ?? appIdMatch[3]) : null;
  if (appId !== EXPECTED_APP_ID) {
    errors.push(
      `${relPath}: appId must be "${EXPECTED_APP_ID}" (found "${appId ?? 'missing'}").`
    );
  }

  if (!hasValidLaunchAppClearState(steps)) {
    errors.push(
      `${relPath}: every launchApp command must set "clearState: true".`
    );
  }

  for (const line of steps.split(/\r?\n/)) {
    const waitMatch = line.match(FIXED_WAIT_CMD_RE);
    if (waitMatch) {
      errors.push(
        `${relPath}: forbidden fixed "${waitMatch[1]}" delay command; use extendedWaitUntil instead.`
      );
    }
  }

  ID_SELECTOR_RE.lastIndex = 0;
  let idMatch;
  while ((idMatch = ID_SELECTOR_RE.exec(steps)) !== null) {
    const selectorId = idMatch[1] ?? idMatch[2] ?? idMatch[3];
    if (!isAllowedTestId(selectorId, staticIds)) {
      errors.push(
        `${relPath}: unknown testID selector "${selectorId}" (not exported in src/ui/testIds.ts or allowed prefixes).`
      );
    }
  }
}

export function validateMaestroFlows(rootDir) {
  const resolvedRoot = path.resolve(rootDir);
  const errors = [];
  const staticIds = loadAllowedTestIds(resolvedRoot, errors);
  const maestroDir = path.join(resolvedRoot, '.maestro');

  if (!fs.existsSync(maestroDir) || !fs.statSync(maestroDir).isDirectory()) {
    errors.push('.maestro/ directory is missing.');
    return { ok: false, errors, filesScanned: 0 };
  }

  const existingFiles = new Set(
    fs
      .readdirSync(maestroDir, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
  );

  for (const requiredFlow of REQUIRED_MAESTRO_FLOWS) {
    if (!existingFiles.has(requiredFlow)) {
      errors.push(`.maestro/${requiredFlow}: required Maestro flow file is missing.`);
    }
  }

  const yamlFiles = [...existingFiles]
    .filter((name) => name.endsWith('.yaml') || name.endsWith('.yml'))
    .sort();

  for (const fileName of yamlFiles) {
    const relPath = `.maestro/${fileName}`;
    const content = fs.readFileSync(path.join(maestroDir, fileName), 'utf8');
    validateFlowFile(relPath, content, staticIds, errors);
  }

  return {
    ok: errors.length === 0,
    errors,
    filesScanned: yamlFiles.length,
  };
}

const isMain =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const result = validateMaestroFlows(repoRoot);
  if (!result.ok) {
    console.error(`Maestro flow validation failed with ${result.errors.length} error(s):`);
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  console.log(
    `Maestro flow validation passed (${result.filesScanned} flow(s) scanned, 0 errors).`
  );
}
