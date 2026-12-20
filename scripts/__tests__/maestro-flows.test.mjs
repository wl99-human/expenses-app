import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  REQUIRED_MAESTRO_FLOWS,
  validateMaestroFlows,
} from '../validate-maestro-flows.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

const SAMPLE_TEST_IDS_TS = `
export function expenseRowTestId(id: string): string {
  return \`expense-row-\${id}\`;
}
export function reviewRowTestId(id: string): string {
  return \`review-row-\${id}\`;
}
export const TEST_IDS = {
  onboarding: {
    screen: 'onboarding-screen',
    connectButton: 'onboarding-connect-button',
  },
  expenseList: {
    screen: 'expense-list-screen',
    monthlyTotal: 'expense-list-monthly-total',
  },
  expenseDetail: {
    screen: 'expense-detail-screen',
    categoryOption: (id: string): string => \`detail-category-\${id}\`,
  },
  needsReview: {
    screen: 'needs-review-screen',
    kindOption: (kind: string): string => \`review-kind-\${kind}\`,
    categoryOption: (id: string): string => \`review-category-\${id}\`,
  },
  settings: {
    screen: 'settings-screen',
  },
} as const;
`;

function makeCleanFlow(extraSteps = '') {
  return [
    'appId: com.wl99human.expensesapp',
    '---',
    '- launchApp:',
    '    clearState: true',
    '- extendedWaitUntil:',
    '    visible:',
    '      id: "onboarding-screen"',
    '    timeout: 10000',
    '- tapOn:',
    '    id: "onboarding-connect-button"',
    extraSteps,
  ]
    .filter(Boolean)
    .join('\n')
    .concat('\n');
}

function makeCleanMaestroRepo(overrides = {}) {
  const files = {
    'src/ui/testIds.ts': SAMPLE_TEST_IDS_TS,
    '.maestro/01-onboarding.yaml': makeCleanFlow(),
    '.maestro/02-expense-list-totals.yaml': makeCleanFlow(),
    '.maestro/03-expense-detail-edit.yaml': makeCleanFlow(),
    '.maestro/04-needs-review.yaml': makeCleanFlow(),
    '.maestro/05-settings-wipe.yaml': makeCleanFlow(),
    ...overrides,
  };

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maestro-flows-test-'));
  for (const [relPath, content] of Object.entries(files)) {
    if (content === null) continue;
    const fullPath = path.join(dir, relPath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content, 'utf8');
  }
  return dir;
}

function withTempRepo(overrides, fn) {
  const dir = makeCleanMaestroRepo(overrides);
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('1. exports REQUIRED_MAESTRO_FLOWS for the 5 MVP flows', () => {
  assert.deepEqual(REQUIRED_MAESTRO_FLOWS, [
    '01-onboarding.yaml',
    '02-expense-list-totals.yaml',
    '03-expense-detail-edit.yaml',
    '04-needs-review.yaml',
    '05-settings-wipe.yaml',
  ]);
});

test('2. rejects missing .maestro/ directory or missing required flow files', () => {
  withTempRepo(
    {
      '.maestro/01-onboarding.yaml': null,
      '.maestro/02-expense-list-totals.yaml': null,
      '.maestro/03-expense-detail-edit.yaml': null,
      '.maestro/04-needs-review.yaml': null,
      '.maestro/05-settings-wipe.yaml': null,
    },
    (dir) => {
      fs.rmSync(path.join(dir, '.maestro'), { recursive: true, force: true });
      const result = validateMaestroFlows(dir);
      assert.equal(result.ok, false);
      assert.ok(
        result.errors.some((err) => err.includes('.maestro')),
        JSON.stringify(result.errors)
      );
    }
  );

  withTempRepo(
    {
      '.maestro/04-needs-review.yaml': null,
    },
    (dir) => {
      const result = validateMaestroFlows(dir);
      assert.equal(result.ok, false);
      assert.ok(
        result.errors.some((err) => err.includes('04-needs-review.yaml')),
        JSON.stringify(result.errors)
      );
    }
  );
});

test('3. rejects wrong or missing appId and missing YAML document separator', () => {
  withTempRepo(
    {
      '.maestro/01-onboarding.yaml': [
        'appId: com.example.wrongapp',
        '---',
        '- launchApp: { clearState: true }',
      ].join('\n'),
    },
    (dir) => {
      const result = validateMaestroFlows(dir);
      assert.equal(result.ok, false);
      assert.ok(
        result.errors.some((err) => err.includes('com.wl99human.expensesapp')),
        JSON.stringify(result.errors)
      );
    }
  );

  withTempRepo(
    {
      '.maestro/02-expense-list-totals.yaml': [
        'appId: com.wl99human.expensesapp',
        '- launchApp: { clearState: true }',
      ].join('\n'),
    },
    (dir) => {
      const result = validateMaestroFlows(dir);
      assert.equal(result.ok, false);
      assert.ok(
        result.errors.some((err) => err.includes('---')),
        JSON.stringify(result.errors)
      );
    }
  );
});

test('4. rejects launchApp missing clearState: true or clearState: false', () => {
  const badLaunchVariants = [
    '- launchApp',
    '- launchApp:\n    stopApp: true',
    '- launchApp:\n    clearState: false',
    '- assertVisible:\n    id: "onboarding-screen"',
  ];

  for (const variant of badLaunchVariants) {
    withTempRepo(
      {
        '.maestro/03-expense-detail-edit.yaml': [
          'appId: com.wl99human.expensesapp',
          '---',
          variant,
        ].join('\n'),
      },
      (dir) => {
        const result = validateMaestroFlows(dir);
        assert.equal(result.ok, false, `Expected failure for: ${variant}`);
        assert.ok(
          result.errors.some((err) => err.includes('clearState: true')),
          JSON.stringify(result.errors)
        );
      }
    );
  }
});

test('5. rejects fixed sleep/wait commands while allowing extendedWaitUntil', () => {
  const badWaits = [
    '- wait: 2000',
    '- sleep: 1500',
    '- wait:\n    duration: 1000',
    '- sleep:\n    duration: 500',
  ];

  for (const badWait of badWaits) {
    withTempRepo(
      {
        '.maestro/02-expense-list-totals.yaml': makeCleanFlow(badWait),
      },
      (dir) => {
        const result = validateMaestroFlows(dir);
        assert.equal(result.ok, false, `Expected fixed wait to fail: ${badWait}`);
        assert.ok(
          result.errors.some(
            (err) => err.includes('wait') || err.includes('sleep')
          ),
          JSON.stringify(result.errors)
        );
      }
    );
  }
});

test('6. rejects non-example email addresses and allows @example.com / @example.invalid', () => {
  const disallowedEmail = ['alex.tan', 'gmail.com'].join('@');

  withTempRepo(
    {
      '.maestro/05-settings-wipe.yaml': makeCleanFlow(
        `- assertVisible: "${disallowedEmail}"`
      ),
    },
    (dir) => {
      const result = validateMaestroFlows(dir);
      assert.equal(result.ok, false);
      assert.ok(
        result.errors.some((err) => err.includes(disallowedEmail)),
        JSON.stringify(result.errors)
      );
    }
  );

  withTempRepo(
    {
      '.maestro/05-settings-wipe.yaml': makeCleanFlow(
        [
          '- assertVisible: "alex.tan@example.com"',
          '- assertVisible: "paylah.alert@example.invalid"',
        ].join('\n')
      ),
    },
    (dir) => {
      const result = validateMaestroFlows(dir);
      assert.equal(result.ok, true, JSON.stringify(result.errors));
    }
  );
});

test('7. rejects unknown id selectors and allows TEST_IDS, bootstrap IDs, and parameterized prefixes', () => {
  withTempRepo(
    {
      '.maestro/01-onboarding.yaml': makeCleanFlow(
        '- assertVisible:\n    id: "nonexistent-fake-widget"'
      ),
    },
    (dir) => {
      const result = validateMaestroFlows(dir);
      assert.equal(result.ok, false);
      assert.ok(
        result.errors.some((err) => err.includes('nonexistent-fake-widget')),
        JSON.stringify(result.errors)
      );
    }
  );

  withTempRepo(
    {
      '.maestro/01-onboarding.yaml': makeCleanFlow(
        [
          '- assertVisible:',
          '    id: app-bootstrap-loading',
          '- assertVisible:',
          '    id: "app-bootstrap-retry-button"',
          '- tapOn:',
          '    id: "expense-row-txn_001"',
          '- tapOn:',
          '    id: "review-row-rev_001"',
          '- tapOn:',
          '    id: "detail-category-cat_groceries"',
          '- tapOn:',
          '    id: "review-category-cat_food_dining"',
          '- tapOn:',
          '    id: "review-kind-merchant_payment"',
        ].join('\n')
      ),
    },
    (dir) => {
      const result = validateMaestroFlows(dir);
      assert.equal(result.ok, true, JSON.stringify(result.errors));
    }
  );
});

test('8. passes cleanly on this repository real .maestro/ flows and src/ui/testIds.ts', () => {
  const result = validateMaestroFlows(REPO_ROOT);
  assert.equal(result.ok, true, JSON.stringify(result.errors, null, 2));
  assert.equal(result.errors.length, 0);
});

test('9. enforces Release simulator build and debug-output artifacts in .github/workflows/maestro-e2e.yml', () => {
  const workflowPath = path.join(REPO_ROOT, '.github', 'workflows', 'maestro-e2e.yml');
  const workflow = fs.readFileSync(workflowPath, 'utf8');

  assert.match(workflow, /-configuration Release\b/);
  assert.doesNotMatch(workflow, /-configuration Debug\b/);
  assert.match(workflow, /ios\/build\/Build\/Products\/Release-iphonesimulator/);
  assert.doesNotMatch(workflow, /ios\/build\/Build\/Products\/Debug-iphonesimulator/);
  assert.match(workflow, /maestro test \.maestro\/[^\r\n]*--debug-output \.maestro\/artifacts\b/);
});

test('10. selects Xcode 26+ (Swift 6.3+) on macos-26 and disables Maestro CLI analytics in .github/workflows/maestro-e2e.yml', () => {
  const workflowPath = path.join(REPO_ROOT, '.github', 'workflows', 'maestro-e2e.yml');
  const workflow = fs.readFileSync(workflowPath, 'utf8');

  assert.match(workflow, /runs-on:\s*macos-26\b/);
  assert.doesNotMatch(workflow, /runs-on:\s*macos-15\b/);
  assert.match(workflow, /Xcode_26|Xcode_\(2\[6-9\]/);
  const selectIdx = workflow.search(/xcode-select\s+-s/);
  assert.ok(selectIdx !== -1, 'Expected xcode-select -s step');
  const prebuildIdx = workflow.indexOf('npx expo prebuild');
  const xcodebuildIdx = workflow.indexOf('xcodebuild \\');
  assert.ok(prebuildIdx !== -1 && selectIdx < prebuildIdx, 'xcode-select must run before expo prebuild');
  assert.ok(xcodebuildIdx !== -1 && selectIdx < xcodebuildIdx, 'xcode-select must run before xcodebuild');
  assert.match(workflow, /MAESTRO_CLI_NO_ANALYTICS:\s*"1"/);
});

test('11. preserves simulator ad-hoc signing, exports E2E env to Xcode, and sets test-output-dir in .github/workflows/maestro-e2e.yml', () => {
  const workflowPath = path.join(REPO_ROOT, '.github', 'workflows', 'maestro-e2e.yml');
  const workflow = fs.readFileSync(workflowPath, 'utf8');

  assert.doesNotMatch(workflow, /CODE_SIGNING_ALLOWED=NO/);
  assert.match(workflow, /\.env\.local/);
  assert.match(workflow, /ios\/\.xcode\.env\.local/);
  assert.match(workflow, /maestro test \.maestro\/[^\r\n]*--test-output-dir \.maestro\/artifacts\b/);
});

test('12. uses regex substring matchers for concatenated iOS Pressable labels in Maestro flows 02 and 03', () => {
  const flow02 = fs.readFileSync(
    path.join(REPO_ROOT, '.maestro', '02-expense-list-totals.yaml'),
    'utf8'
  );
  const flow03 = fs.readFileSync(
    path.join(REPO_ROOT, '.maestro', '03-expense-detail-edit.yaml'),
    'utf8'
  );

  assert.match(flow02, /\.\*Merchant Refund Example\.\*/);
  assert.match(flow02, /\.\*Wallet Top-Up Example\.\*/);
  assert.match(flow02, /\.\*Kopitiam Example\.\*/);
  assert.match(flow02, /\.\*Toast Box Example\.\*/);
  assert.match(flow03, /\.\*Kopitiam Example\.\*/);
});

test('13. toggles and verifies expense-detail-exclude-switch before opening the keyboard in 03-expense-detail-edit.yaml', () => {
  const flow03 = fs.readFileSync(
    path.join(REPO_ROOT, '.maestro', '03-expense-detail-edit.yaml'),
    'utf8'
  );

  const excludeTapIdx = flow03.indexOf('- tapOn:\n    id: "expense-detail-exclude-switch"');
  const altExcludeTapIdx = flow03.indexOf('- tapOn:\r\n    id: "expense-detail-exclude-switch"');
  const resolvedExcludeIdx = excludeTapIdx !== -1 ? excludeTapIdx : altExcludeTapIdx;
  const noteTapIdx = flow03.indexOf('- tapOn:\n    id: "expense-detail-note-input"');
  const altNoteTapIdx = flow03.indexOf('- tapOn:\r\n    id: "expense-detail-note-input"');
  const resolvedNoteIdx = noteTapIdx !== -1 ? noteTapIdx : altNoteTapIdx;

  assert.ok(resolvedExcludeIdx !== -1, 'Expected tapOn for expense-detail-exclude-switch');
  assert.ok(resolvedNoteIdx !== -1, 'Expected tapOn for expense-detail-note-input');
  assert.ok(
    resolvedExcludeIdx < resolvedNoteIdx,
    'expense-detail-exclude-switch must be toggled before opening keyboard on expense-detail-note-input'
  );
  assert.match(
    flow03,
    /id:\s*"expense-detail-remember-switch"[\s\S]{0,80}text:\s*"1"/
  );
  assert.match(
    flow03,
    /id:\s*"expense-detail-exclude-switch"[\s\S]{0,80}text:\s*"1"/
  );
  assert.doesNotMatch(flow03, /- tapOn:\s*"Note"/);
});
