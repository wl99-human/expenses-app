# M0: Foundation & Bootstrap — Implementation Plan

- **Date:** 2026-12-13
- **Milestone:** M0 (Foundation & Bootstrap)
- **Stage:** Stage 2 — Plan (`orchestrator`)
- **Design Input:** [2026-12-13-m0-foundation-bootstrap-design.md](../specs/2026-12-13-m0-foundation-bootstrap-design.md)
- **Branch:** `feat/m0-foundation-bootstrap`

---

### Task M0-T01: Scaffold Expo SDK 58 manifest, lockfile, TypeScript, Babel, and Jest config
- **Owner:** `orchestrator` / `app-engineer` (pre-swarm shared baseline)
- **Owned Files:** `package.json`, `package-lock.json`, `tsconfig.json`, `babel.config.js`, `jest.config.js`
- **Acceptance Criteria:** AC-17, AC-18, AC-19
- **Red Test:** `npx tsc --noEmit` & `npm test` (no manifest/config present before scaffold)
- **Green Implementation:** Create `package.json` with Expo SDK 58 (`~58.1.3`), React `19.3.0`, React Native `0.88.2`, SQLCipher/SecureStore/BackgroundTask/Google Sign-In packages, zero analytics SDKs; configure strict `tsconfig.json` (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), `babel.config.js`, and `jest.config.js` (`100%` lines on `src/domain/**` and `src/ingestion/**`, `>= 80%` overall). Verify `npm install` and `npx expo install --check`.
- **Commit:** `build(expo): scaffold Expo SDK 58 manifest, strict tsconfig, and Jest config`

### Task M0-T02: Configure `app.config.ts`, EAS profiles, and `.env.example`
- **Owner:** `app-engineer`
- **Owned Files:** `app.config.ts`, `eas.json`, `.env.example`
- **Acceptance Criteria:** AC-17, AC-18, AC-19
- **Red Test:** `npx expo config --type prebuild --json` -> expected failure: missing `app.config.ts` / plugins
- **Green Implementation:** Configure `app.config.ts` (`com.wl99human.expensesapp`, `BGTaskSchedulerPermittedIdentifiers`, `['expo-sqlite', { useSQLCipher: true }]`, `expo-secure-store`, `expo-background-task`, `@react-native-google-signin/google-signin` with env-driven `iosUrlScheme` and synthetic fallback), `eas.json` (`development`, `development-simulator`, `preview`, `production`), and `.env.example`.
- **Commit:** `build(expo): configure app.config.ts plugins, EAS profiles, and .env.example`

### Task M0-T03: Create pure `src/domain/` foundation with 100% line coverage
- **Owner:** `app-engineer`
- **Owned Files:** `src/domain/index.ts`, `src/domain/__tests__/index.test.ts`
- **Acceptance Criteria:** AC-20
- **Red Test:** `npm test -- src/domain/__tests__/index.test.ts` -> expected failure: `Cannot find module '../index'`
- **Green Implementation:** Implement `src/domain/index.ts` exporting canonical `TxnKind` union, `DOMAIN_LAYER = 'domain' as const`, `DEFAULT_CURRENCY = 'SGD' as const`, and `assertNever(value: never): never` with zero external/RN/Expo imports.
- **Commit:** `feat(domain): add strict domain layer foundation and types`

### Task M0-T04: Create `src/ingestion/` canonical contracts and network allowlist helper
- **Owner:** `app-engineer`
- **Owned Files:** `src/ingestion/index.ts`, `src/ingestion/__tests__/index.test.ts`
- **Acceptance Criteria:** AC-18, AC-20
- **Red Test:** `npm test -- src/ingestion/__tests__/index.test.ts` -> expected failure: `Cannot find module '../index'`
- **Green Implementation:** Export verbatim canonical interfaces (`RawMessage`, `SyncCheckpoint`, `SourceAdapter`, `ParsedTransaction`, `ParseResult`, `ProviderParser`) from `docs/architecture.md` and pure `isAllowedNetworkHost(rawUrl: string): boolean` enforcing HTTPS + `accounts.google.com` or `*.googleapis.com`.
- **Commit:** `feat(ingestion): add canonical provider contracts and network host allowlist`

### Task M0-T05: Create `src/persistence/` foundation constants and key-length guard
- **Owner:** `app-engineer`
- **Owned Files:** `src/persistence/index.ts`, `src/persistence/__tests__/index.test.ts`
- **Acceptance Criteria:** AC-17
- **Red Test:** `npm test -- src/persistence/__tests__/index.test.ts` -> expected failure: `Cannot find module '../index'`
- **Green Implementation:** Export `DATABASE_FILENAME`, `KEYCHAIN_ACCESSIBILITY = 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY'`, `DB_ENCRYPTION_KEY_BYTES = 32`, and `assertValidKeyByteLength(byteLength: number): void`.
- **Commit:** `feat(persistence): add SQLCipher and Keychain foundation constants`

### Task M0-T06: Create `index.ts` Expo dev-build entrypoint and root `src/ui/App.tsx` shell
- **Owner:** `app-engineer`
- **Owned Files:** `index.ts`, `src/ui/App.tsx`, `src/ui/index.ts`, `src/ui/__tests__/App.test.tsx`
- **Acceptance Criteria:** AC-01, AC-18
- **Red Test:** `npm test -- src/ui/__tests__/App.test.tsx` -> expected failure: `Cannot find module '../App'`
- **Green Implementation:** Create `src/ui/App.tsx` (`testID="app-bootstrap-root"`, `"Expenses"` heading, `"On-device only"` privacy subtitle), `src/ui/index.ts`, and `index.ts` calling `registerRootComponent(App)`. Verify `npm run typecheck` and `npm run test:coverage`.
- **Commit:** `feat(ui): scaffold Expo dev-build entrypoint and root App shell`

### Task M0-T07: Configure ESLint 9 flat config enforcing `src/` directional boundaries
- **Owner:** `privacy-tooling`
- **Owned Files:** `eslint.config.mjs`, `scripts/__tests__/eslint-boundaries.test.mjs`
- **Acceptance Criteria:** AC-18, AC-20
- **Red Test:** `node --test scripts/__tests__/eslint-boundaries.test.mjs` -> expected failure: missing `eslint.config.mjs` / boundary violations not reported
- **Green Implementation:** Create `eslint.config.mjs` extending `eslint-config-expo/flat` with `no-restricted-imports` rules enforcing `src/domain/**`, `src/ingestion/**`, `src/persistence/**`, and `src/ui/**` dependency boundaries.
- **Commit:** `chore(lint): configure ESLint 9 flat config with src layer boundaries`

### Task M0-T08: Build TDD-tested zero-dependency `scripts/privacy-lint.mjs`
- **Owner:** `privacy-tooling`
- **Owned Files:** `scripts/privacy-lint.mjs`, `scripts/__tests__/privacy-lint.test.mjs`
- **Acceptance Criteria:** AC-17, AC-18, AC-19
- **Red Test:** `node --test scripts/__tests__/privacy-lint.test.mjs` -> expected failure: `ERR_MODULE_NOT_FOUND` for `../privacy-lint.mjs`
- **Green Implementation:** Implement `runPrivacyLint(rootDir)` checking analytics SDK bans, `useSQLCipher: true`, Keychain accessibility constants, outbound network allowlist, sensitive log hygiene, and synthetic email domains.
- **Commit:** `feat(ci): add TDD-tested static privacy-lint script`

### Task M0-T09: Add `.github/workflows/app-ci.yml` quality and privacy CI pipeline
- **Owner:** `privacy-tooling`
- **Owned Files:** `.github/workflows/app-ci.yml`
- **Acceptance Criteria:** AC-17, AC-18, AC-19
- **Red Test:** N/A (CI workflow YAML validated via syntax & running identical local commands)
- **Green Implementation:** Add `.github/workflows/app-ci.yml` running `npm ci`, `npm run typecheck`, `npm run lint`, `npm run test:coverage`, `npm run test:scripts`, `npm run privacy-lint`, and `npx expo config --type prebuild --json` on Node 22.
- **Commit:** `ci(github): add app CI workflow for lint, typecheck, coverage, and privacy-lint`
