---
name: dev-expo-ios
description: Configures and builds the iOS-first React Native Expo TypeScript app using Expo development builds, native config plugins (SQLCipher, SecureStore, BackgroundTask, Google Sign-In), EAS profiles, strict TypeScript, and clean module boundaries. Use when setting up Expo configuration, native dependencies, EAS builds, or enforcing src/ folder boundaries.
---

# Expo iOS Development Build & Architecture Setup

## Core Invariant: Dev Build Only (Never Expo Go)

This application relies on native modules (`expo-sqlite` compiled with SQLCipher, native Google Sign-In, `expo-secure-store`, and `expo-background-task` / iOS `BGTaskScheduler`) that are absent from Expo Go. Always build and run via **Expo development builds** (`expo-dev-client` + EAS Build or local `expo run:ios`), never Expo Go.

See [ADR 0003](../../docs/adr/0003-expo-typescript-eas.md) and [architecture.md](../../docs/architecture.md).

## Config Plugins & Native Capabilities (`app.config.ts`)

Configure the following plugins explicitly in `app.config.ts` (never commit secrets; inject client IDs and URL schemes via EAS environment variables or non-secret build config):

1. **`expo-sqlite` with SQLCipher enabled**:
   ```ts
   ['expo-sqlite', { useSQLCipher: true }]
   ```
   Verify `useSQLCipher: true` is present before prebuild/EAS build; without it, `PRAGMA key` fails silently or throws at runtime.
2. **`expo-secure-store`**:
   Include the plugin so iOS Keychain entitlements and accessibility constants (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`) are configured cleanly.
3. **`expo-background-task`**:
   Register the plugin and ensure iOS `UIBackgroundModes` includes `processing` (and `BGTaskSchedulerPermittedIdentifiers` includes the app's task identifier) as required by Expo SDK background task setup.
4. **Google Sign-In (`@react-native-google-signin/google-signin`)**:
   Configure the config plugin with the iOS reversed client ID URL scheme (`iosUrlScheme`) so OAuth redirects return to the app. Keep OAuth client configuration aligned with Google OAuth **Testing** mode (<=100 test users; see [ADR 0007](../../docs/adr/0007-testing-mode-oauth-distribution.md)).
5. **No Telemetry / No Analytics SDKs**:
   Do not install Crashlytics, Sentry, Amplitude, Segment, or Expo analytics plugins. Outbound endpoints are restricted to `*.googleapis.com` and `accounts.google.com` ([privacy.md](../../docs/privacy.md)).

## EAS Build Profiles (`eas.json`)

Define three standard EAS profiles:

| Profile | Distribution | `developmentClient` | Purpose |
| :--- | :--- | :--- | :--- |
| `development` | `internal` | `true` | Simulator / physical iOS device testing with `expo-dev-client` |
| `preview` | `internal` | `false` | Internal TestFlight / ad-hoc QA & Maestro E2E verification |
| `production` | `store` | `false` | Release builds (`autoIncrement: true`) |

- For iOS simulator development builds on macOS or EAS cloud, set `"ios": { "simulator": true }` on a dedicated simulator profile or inside `development` when targeting CI/simulator testing.
- Never commit `.env*`, GoogleService plists with sensitive keys, or signing credentials (see `.gitignore` and [privacy.md](../../docs/privacy.md)).

## TypeScript Strict Mode & Module Boundaries

Enable `"strict": true`, `"noUncheckedIndexedAccess": true`, and `"exactOptionalPropertyTypes": true` in `tsconfig.json`.

Enforce strict directional dependencies across the four `src/` layers:

```text
src/
  domain/       # Pure TS types, money math, categorization rules, TxnKind helpers (zero React/Expo/SQLite imports)
  ingestion/    # SourceAdapter, RawMessage, ProviderParser registry, DbsPaylahParser, sync orchestrator
  persistence/  # SQLCipher key management, Drizzle schema, migrations, repositories
  ui/           # 5 MVP screens, hooks, view models (calls domain + persistence + ingestion interfaces)
```

- `src/domain/**`: zero imports from `react`, `react-native`, `expo-*`, or `src/persistence/**` / `src/ui/**`.
- `src/ingestion/**`: depends only on `src/domain/**` and typed adapter/storage ports; parsers must stay pure and deterministic.
- `src/persistence/**`: implements storage repositories using `expo-sqlite` + Drizzle + `expo-secure-store`.
- `src/ui/**`: thin presentation layer across the 5 MVP screens (Onboarding, Expense List, Expense Detail, Needs-Review Inbox, Settings); never embeds SQL queries or parser regexes.

## TDD & Quality Gate

Follow [test-driven-development](../test-driven-development/SKILL.md) for all runtime code. Ensure 100% line coverage on `src/domain/**` and `src/ingestion/**`, and >=80% overall ([ADR 0008](../../docs/adr/0008-strict-quality-gates.md)). Commit every completed code or docs change immediately as an atomic Conventional Commit.

## Validation

Run before handing off Expo/iOS config or boundary changes:

- `npx tsc --noEmit` passes with zero errors under `strict: true`.
- `npx expo config --type prebuild` (or `app.config.ts` inspection) confirms `expo-sqlite` has `useSQLCipher: true`, `expo-secure-store`, `expo-background-task`, and Google Sign-In plugins are configured, and zero analytics SDKs exist in `package.json`.
- Dependency/import checks confirm `src/domain/**` has no `react-native` or `expo-*` imports.
- `npm test` and coverage thresholds pass (`100%` lines on `src/domain/**` and `src/ingestion/**`, `>=80%` overall).
- Link-check, privacy checks, and clean atomic commit status pass per [AGENTS.md](../../AGENTS.md).
