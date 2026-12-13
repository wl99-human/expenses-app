# M0: Foundation & Bootstrap — Design Specification

- **Date:** 2026-12-13
- **Milestone:** M0 (Foundation & Bootstrap)
- **Stage:** Stage 1 — Design (`architect`)
- **Branch:** `feat/m0-foundation-bootstrap`
- **Governing Docs:** [AGENTS.md](../../../AGENTS.md) · [PLAN.md](../../PLAN.md) · [architecture.md](../../architecture.md) · [privacy.md](../../privacy.md) · [acceptance-criteria.md](../../acceptance-criteria.md) · [ADR-0003](../../adr/0003-expo-typescript-eas.md) · [ADR-0008](../../adr/0008-strict-quality-gates.md)

---

## 1. Intent & Why

Bootstrap the `expenses-app` repository from a docs-only workspace into an executable, strict TypeScript **Expo development build** codebase with hard layer boundaries, automated privacy lint, secret scanning, and coverage gates so subsequent milestones (`M1`–`M7`) execute safely under the TDD Iron Law.

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- Configure an iOS-first **Expo SDK 58** (`expo ~58.1.3`, React `19.3.0`, React Native `0.88.2`) development-build project (`development`, `development-simulator`, `preview`, `production` EAS profiles; zero Expo Go reliance).
- Wire native config plugins in `app.config.ts` with `expo-sqlite` (`useSQLCipher: true`), `expo-secure-store`, `expo-background-task`, and `@react-native-google-signin/google-signin` using env-driven non-secret configuration (`EAS_PROJECT_ID`, `GOOGLE_IOS_URL_SCHEME`).
- Establish strict TypeScript (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitReturns`, `noFallthroughCasesInSwitch`) and directional `src/` module boundaries enforced via ESLint 9 flat config.
- Scaffold minimal, 100%-tested foundation stubs for `src/domain/`, `src/ingestion/`, `src/persistence/`, and `src/ui/` plus Jest + RNTL coverage gates (`100%` lines on `src/domain/**` and `src/ingestion/**`, `>= 80%` global).
- Implement a TDD-tested zero-dependency static privacy linter (`scripts/privacy-lint.mjs`) and `.github/workflows/app-ci.yml` alongside `.github/workflows/docs-ci.yml`.

### Non-Goals (Deferred to Later Milestones)
- SQLCipher DB initialization, Drizzle schema, or Keychain read/write implementation (`M1`).
- Ingestion pipeline orchestrator or `DbsPaylahParser` implementation (`M2`, `M3`).
- Live Google OAuth sign-in or Gmail API fetching (`M4`, `M5`).
- The 5 MVP screens and React Navigation stack (`M6`).
- Maestro E2E flows (`M7`).

### Anti-Goals
- No Expo Go fallback or unencrypted SQLite configuration.
- No real OAuth client IDs, bundle secrets, email addresses, or PayLah! fixtures committed to git.
- No analytics, telemetry, or remote crash-reporting packages in `package.json` or `app.config.ts`.

---

## 3. Approaches Considered & Locked Decisions

The 6 architectural branches were resolved via `/grill-me`:

| Branch | Considered Options | Locked Choice & Rationale |
| --- | --- | --- |
| **1. Runtime & Expo SDK** | SDK 58 + Node 22 LTS vs SDK 53 on Node 20 vs SDK 55–57 | **Expo SDK 58 + Node 22 LTS**: matches `.github/workflows/docs-ci.yml` (`node-version: "22"`) and starts on the current supported SDK without locking into legacy dependencies. |
| **2. App Identity & OAuth Config** | `com.wl99human.expensesapp` + env-driven IDs vs `com.example.*` placeholder | **`com.wl99human.expensesapp`** (`BGTask`: `com.wl99human.expensesapp.gmail-sync`, `scheme`: `expenses-app`) with env-driven `EAS_PROJECT_ID` / `GOOGLE_IOS_URL_SCHEME` in `.env.example` and safe synthetic CI fallback `com.googleusercontent.apps.placeholder`. |
| **3. Entrypoint & Navigation** | Standard `index.ts -> src/ui/App.tsx` vs pre-wired React Navigation vs Expo Router | **Standard Expo entry (`index.ts -> src/ui/App.tsx`)**: aligns strictly with `docs/architecture.md` `src/` layout (`src/ui/navigation/` added in `M6`) and avoids a separate top-level `app/` tree. |
| **4. Package Manager & CI** | `npm` + dedicated `app-ci.yml` vs unified `ci.yml` vs `pnpm` | **`npm` (`package-lock.json` + `npm ci`) + dedicated `.github/workflows/app-ci.yml`**: keeps existing `docs-ci.yml` intact while gating TypeScript, ESLint boundaries, Jest coverage, script tests, and `privacy-lint`. |
| **5. Local Prerequisites** | Upgrade Node 22 + `gitleaks` locally via `winget` / official release vs CI-only | **Upgrade Node 22 LTS + install `gitleaks` locally** so the full 9-gate verification loop runs offline/locally before handoff. |
| **6. Lifecycle Delivery** | Complete all 4 M0 stages locally on `feat/m0-foundation-bootstrap` vs stop early / auto-PR | **Complete all 4 M0 stages locally on `feat/m0-foundation-bootstrap`** with signed handoffs and `VERIFICATION REPORT`, stopping before push/PR for Human PO review. |

---

## 4. Technical Design & Specifications

### 4.1 Package Matrix (`package.json`)
- **Dependencies:** `expo ~58.1.3`, `expo-dev-client ~58.0.23`, `expo-status-bar ~58.0.6`, `expo-sqlite ~58.0.19`, `expo-secure-store ~58.0.4`, `expo-background-task ~58.0.14`, `expo-task-manager ~58.0.15`, `@react-native-google-signin/google-signin ^17.0.0`, `react 19.3.0`, `react-native 0.88.2`.
- **DevDependencies:** `@testing-library/react-native ^14.1.1`, `@types/jest ^30.0.0`, `@types/react ~19.3.0`, `eslint`, `eslint-config-expo ~58.0.4`, `jest ^30.0.0`, `jest-expo ~58.0.16`, `test-renderer ^1.0.0`, `typescript ~6.0.3`.

### 4.2 Expo Config & EAS Profiles (`app.config.ts`, `eas.json`)
- `app.config.ts` exports `ExpoConfig` with `platforms: ['ios']`, `ios.bundleIdentifier: 'com.wl99human.expensesapp'`, `ios.infoPlist.UIBackgroundModes: ['processing']`, `ios.infoPlist.BGTaskSchedulerPermittedIdentifiers: ['com.wl99human.expensesapp.gmail-sync']`, `ios.infoPlist.ITSAppUsesNonExemptEncryption: false`.
- `plugins`:
  1. `['expo-sqlite', { useSQLCipher: true }]`
  2. `'expo-secure-store'`
  3. `'expo-background-task'`
  4. `['@react-native-google-signin/google-signin', { iosUrlScheme: process.env['GOOGLE_IOS_URL_SCHEME'] || 'com.googleusercontent.apps.placeholder' }]`
- `extra.eas.projectId` included only when `process.env['EAS_PROJECT_ID']` is non-empty.
- `eas.json` defines `development` (`developmentClient: true`, `distribution: 'internal'`), `development-simulator` (`extends: 'development'`, `ios: { simulator: true }`), `preview` (`distribution: 'internal'`), and `production` (`autoIncrement: true`).

### 4.3 `src/` Layer Boundaries (`eslint.config.mjs`)
- `src/domain/**`: Zero imports from `react`, `react-native`, `expo`, `expo-*`, `drizzle-orm`, `@react-native-google-signin/*`, or `ingestion`/`persistence`/`ui` layers.
- `src/ingestion/**`: May import `src/domain/**` and injectable contracts; zero imports from `react`, `react-native`, or `ui`.
- `src/persistence/**`: May import `src/domain/**` and native storage packages; zero imports from `react`, `react-native`, `ingestion`, or `ui`.
- `src/ui/**`: May import `src/domain/**`, `src/persistence/**`, `src/ingestion/**`; zero direct imports of `expo-sqlite`, `drizzle-orm`, or `expo-secure-store`.

### 4.4 Coverage & Privacy Gates (`jest.config.js`, `scripts/privacy-lint.mjs`, `app-ci.yml`)
- `jest.config.js` uses `preset: 'jest-expo'`, collects coverage from `src/**/*.{ts,tsx}` (excluding `.d.ts` and `__tests__`), and enforces `global: { lines: 80 }`, `./src/domain/: { lines: 100 }`, `./src/ingestion/: { lines: 100 }`.
- `scripts/privacy-lint.mjs` (zero dependencies, ESM, unit-tested via `node --test`) verifies:
  1. No banned analytics/telemetry SDKs in `package.json`.
  2. `app.config.ts` enables `useSQLCipher: true` on `expo-sqlite`.
  3. No forbidden Keychain constants (`WHEN_UNLOCKED`, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, `ALWAYS`, `ALWAYS_THIS_DEVICE_ONLY`, or `AFTER_FIRST_UNLOCK` without `_THIS_DEVICE_ONLY`) in `src/`.
  4. Outbound `http(s)://` URLs in non-test `src/` target only `accounts.google.com` or `*.googleapis.com` over HTTPS.
  5. No `console.*` logging of sensitive identifiers (`bodyText`, `subject`, `counterparty`, `providerRef`, `amountMinor`, `accessToken`, `refreshToken`, `encryptionKey`, `dbKey`) in non-test `src/`.
  6. Only `@example.com`, `@example.invalid`, or `@users.noreply.github.com` email domains across `src/`, `fixtures/`, `docs/`, `skills/`, and `scripts/`.
- `.github/workflows/app-ci.yml` executes `npm ci`, `npm run typecheck`, `npm run lint`, `npm run test:coverage`, `npm run test:scripts`, `npm run privacy-lint`, and `npx expo config --type prebuild --json` on Node 22.
