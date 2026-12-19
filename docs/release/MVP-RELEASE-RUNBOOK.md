# MVP Release & Testing-Mode Distribution Runbook

- **App Identifier (iOS):** `com.wl99human.expensesapp` ([`app.config.ts`](../../app.config.ts))
- **Background Task Identifier:** `com.wl99human.expensesapp.gmail-sync`
- **Distribution Strategy:** Google OAuth **Testing** mode (`<= 100` test users) + EAS iOS builds ([ADR-0007](../adr/0007-testing-mode-oauth-distribution.md), [`eas.json`](../../eas.json))
- **Release Gate References:** [`AC-TRACEABILITY.md`](./AC-TRACEABILITY.md), [`PRIVACY-AUDIT-M7.md`](./PRIVACY-AUDIT-M7.md), [`AGENTS.md`](../../AGENTS.md)

---

## 1. Google Cloud OAuth Testing-Mode Checklist (`ADR-0007`, `AC-02`)

`expenses-app` requests the restricted scope `https://www.googleapis.com/auth/gmail.readonly`. Staying in **Testing** mode avoids Google's restricted-scope verification and annual CASA Tier 2 audit for the MVP (`<= 100` testers).

1. **Google Cloud Project & OAuth Consent Screen:**
   - User Type: **External**.
   - Publishing Status: **Testing** (do **not** publish to Production for MVP).
   - Authorized Scopes: add **only** `https://www.googleapis.com/auth/gmail.readonly` (never `gmail.modify`, `gmail.send`, `gmail.compose`, or `mail.google.com`).
   - App Domain / Privacy Policy links: point to public repository documentation as needed for Testing mode; zero developer backend URLs exist.
2. **Test User Allowlist (`<= 100` Cap):**
   - Add every tester's Google account under **OAuth consent screen -> Test users**.
   - Verify total count remains strictly `<= 100` accounts.
   - Any non-allowlisted Google account attempting sign-in receives Google's `access_denied` response and is blocked cleanly by [`GmailAuthService.signIn`](../../src/ingestion/gmailAuth.ts).
3. **iOS OAuth Client & Build Environment Variables:**
   - Create an **iOS** OAuth 2.0 Client ID bound to Bundle ID `com.wl99human.expensesapp`.
   - Record the **iOS URL scheme** (reversed client ID, e.g., `com.googleusercontent.apps.<client-id-prefix>`).
   - Supply build-time configuration strictly via EAS Secrets / CI environment variables (never commit real client IDs or schemes to git):
     - `GOOGLE_IOS_URL_SCHEME`: Reversed Google iOS client ID passed into [`app.config.ts`](../../app.config.ts) for `@react-native-google-signin/google-signin`.
     - `EAS_PROJECT_ID`: Expo EAS project UUID passed into [`app.config.ts`](../../app.config.ts) (`extra.eas.projectId`).
4. **Testing-Mode Token Lifecycle Note:**
   - Google OAuth tokens issued in **Testing** mode expire after **7 days**. When silent refresh fails, `GmailSourceAdapter` surfaces `AUTH_REQUIRED` and `sync_state.status` transitions to `auth_required`, prompting the user via **Settings** to re-authenticate without wiping local SQLCipher data (`AC-15`).

---

## 2. EAS Build Profiles & E2E Flag Isolation (`eas.json`)

[`eas.json`](../../eas.json) defines five iOS build profiles with strict separation between synthetic E2E builds and real-OAuth internal/release builds:

| Profile | Base / Distribution | `EXPO_PUBLIC_E2E_FAKE_GMAIL` | Purpose |
| --- | --- | --- | --- |
| `development` | `developmentClient: true`, `distribution: "internal"` | **Unset** (Real Gmail OAuth) | Physical iOS device dev client for debugging, `BGTaskScheduler`, and `AC-02`/`AC-04`/`AC-17` testing |
| `development-simulator` | Extends `development`, `ios.simulator: true` | **Unset** | Local macOS iOS Simulator dev client |
| `e2e-simulator` | Extends `development-simulator` | `"1"` (**Allowed here only**) | Deterministic Maestro E2E suite using synthetic `@example.com` fixtures (`src/ui/e2eSyntheticFixtures.ts`) |
| `preview` | `distribution: "internal"` | **BANNED** (Check #7) | Internal TestFlight / ad-hoc device distribution for Testing-mode users (`<= 100`) |
| `production` | `autoIncrement: true` | **BANNED** (Check #7) | Production-channel EAS build (requires Google OAuth Production + CASA audit before public App Store launch > 100 users) |

### Why `EXPO_PUBLIC_E2E_FAKE_GMAIL` Is Restricted

- When `EXPO_PUBLIC_E2E_FAKE_GMAIL=1`, [`src/ui/appRuntime.ts`](../../src/ui/appRuntime.ts) substitutes `FakeSourceAdapter` seeded with synthetic SGT-month PayLah! receipts so Maestro E2E flows run deterministically without live Google credentials.
- Shipping `preview` or `production` with `EXPO_PUBLIC_E2E_FAKE_GMAIL` would bypass real Google OAuth. [`scripts/privacy-lint.mjs`](../../scripts/privacy-lint.mjs) Check #7 (`checkEasConfig`) automatically fails CI if `eas.json` defines `EXPO_PUBLIC_E2E_FAKE_GMAIL` in `preview` or `production`.

### Building with EAS CLI

```bash
# 1. Verify prebuild & privacy config before triggering EAS build
npm run privacy-lint
npx expo config --type prebuild --json > /dev/null

# 2. Internal physical iOS dev build (real OAuth, BGTaskScheduler, SQLCipher inspection)
EAS_PROJECT_ID="<uuid>" GOOGLE_IOS_URL_SCHEME="<reversed-ios-client-id>" \
  eas build --profile development --platform ios

# 3. Internal preview distribution for allowlisted Testing-mode users
EAS_PROJECT_ID="<uuid>" GOOGLE_IOS_URL_SCHEME="<reversed-ios-client-id>" \
  eas build --profile preview --platform ios
```

---

## 3. Running Maestro iOS E2E (`macos-26` CI & Local macOS Simulator)

### 3.1 Automated GitHub Actions Workflow ([`.github/workflows/maestro-e2e.yml`](../../.github/workflows/maestro-e2e.yml))

The `Maestro iOS E2E` workflow runs on `macos-26` under three triggers:
- **Nightly schedule:** `0 3 * * *` (03:00 UTC daily)
- **Manual dispatch:** `workflow_dispatch` from the GitHub Actions UI
- **Release PRs targeting `main`:** PRs labeled `release` or whose head branch starts with `release/`

Workflow steps:
1. Selects latest Xcode 26+ (Swift 6.3+, e.g., Xcode 26.6 on `macos-26`, required by Expo SDK 58 `expo-modules-jsi`) via `xcode-select -s`.
2. Static preflight: `npm run validate:maestro` (`5/5` flows) and `npm run privacy-lint`.
3. Native iOS prebuild with fake Gmail adapter enabled: `EXPO_PUBLIC_E2E_FAKE_GMAIL=1 npx expo prebuild --platform ios --clean`.
4. Available iPhone Simulator selection (`xcrun simctl list devices available -j`).
5. Simulator Release build via `xcodebuild` (`-configuration Release`, `-sdk iphonesimulator`, preserving ad-hoc simulator signing so `expo-secure-store` Keychain works without `CODE_SIGNING_ALLOWED=NO`) after writing `EXPO_PUBLIC_E2E_FAKE_GMAIL=1` to `.env.local` and `ios/.xcode.env.local` so the bundle phase inlines it cleanly.
6. Maestro CLI install + execution of all 5 flows with CLI analytics disabled (`MAESTRO_CLI_NO_ANALYTICS=1`, `MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true`): `maestro test .maestro/ --format junit --output .maestro/artifacts/results.xml --test-output-dir .maestro/artifacts --debug-output .maestro/artifacts`.
7. Uploads `maestro-ios-artifacts` (`.maestro/artifacts`, including `failure-screen.png` on error) even on failure for screenshot/log triage.

### 3.2 Local macOS Simulator Execution

```bash
# 1. Run static Maestro flow validation
npm run validate:maestro

# 2. Prebuild iOS native project with E2E synthetic Gmail adapter
EXPO_PUBLIC_E2E_FAKE_GMAIL=1 npx expo prebuild --platform ios --clean

# 3. Boot an iOS Simulator, build Release binary, and run Maestro
EXPO_PUBLIC_E2E_FAKE_GMAIL=1 npx expo run:ios --configuration Release
maestro test .maestro/ --format junit --output .maestro/artifacts/results.xml --test-output-dir .maestro/artifacts --debug-output .maestro/artifacts
```

---

## 4. Pre-Release & Post-Release Verification Checklist

### 4.1 Pre-Release Automated Gate (Run on Release Candidate Commit)

- [ ] `npm run typecheck` passes (`0` errors).
- [ ] `npm run lint` passes (`0` errors).
- [ ] `npm run test:coverage` passes (`100%` lines on `src/domain/**` and `src/ingestion/**`, `>= 80%` overall).
- [ ] `npm run test:scripts` passes (`19/19`).
- [ ] `npm run validate:maestro` passes (`5/5` flows, `0` errors).
- [ ] `npm run privacy-lint` passes (`0` errors, including Check #7 `checkEasConfig`).
- [ ] `npm run validate:docs` passes (`0` errors).
- [ ] [`.github/workflows/docs-ci.yml`](../../.github/workflows/docs-ci.yml) (`gitleaks`) and [`.github/workflows/app-ci.yml`](../../.github/workflows/app-ci.yml) pass on the PR.
- [ ] [`.github/workflows/maestro-e2e.yml`](../../.github/workflows/maestro-e2e.yml) passes on `macos-26` (label the release PR `release` or use `release/*` branch / `workflow_dispatch`).

### 4.2 Mandatory Physical Device Sign-Offs (Before Merging Release PR to `main`)

Complete and record tester signatures in [`docs/release/AC-TRACEABILITY.md`](./AC-TRACEABILITY.md#3-physical-ios-device-manual-verification-pending-manual-physical-ios-device-sign-off):
- [ ] **`AC-02` Signed:** Physical iOS build completes real Google OAuth Testing-mode sign-in (`gmail.readonly` only, allowlisted tester `<= 100`, non-allowlisted account rejected).
- [ ] **`AC-04` Signed:** Physical iOS build executes `com.wl99human.expensesapp.gmail-sync` (`BGTaskScheduler`) while device is locked (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`) and writes zero PII to device logs.
- [ ] **`AC-17` Signed:** Downloaded app container `expenses.db` starts with non-plaintext encrypted bytes (no `SQLite format 3\0` header) and fails to open in unencrypted `sqlite3`.

### 4.3 Post-Release / Tester Onboarding Smoke Verification

1. Distribute the signed `preview` build to allowlisted Testing-mode users (`<= 100`).
2. Confirm tester completes **Onboarding -> Connect Gmail -> Expense List** (`AC-01`, `AC-02`, `AC-13`) and pull-to-refresh (`AC-03`).
3. Confirm **Settings** displays connected synthetic/tester status, last sync timestamp, and **Disconnect & Wipe** cleanly returns to **Onboarding** with zero retained data (`AC-15`, `AC-16`).
4. Obtain **Human Product Owner** final approval before merging the release PR into `main` ([`AGENTS.md`](../../AGENTS.md)).
