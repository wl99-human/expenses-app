# ADR-0003: React Native, Expo Dev Builds, TypeScript & EAS Build

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

The app is iOS-first and requires native capabilities that are not included in the standard Expo Go runtime: SQLCipher-encrypted SQLite (`expo-sqlite` with `useSQLCipher: true`), native Google Sign-In, iOS Keychain accessibility flags (`expo-secure-store`), and `BGTaskScheduler` background tasks (`expo-background-task`). We also develop in a cross-platform workflow where macOS cloud build runners may be needed for iOS binaries.

## Decision

Build `expenses-app` using **React Native + Expo + TypeScript (strict mode)** compiled via **EAS Build** as an **Expo development build** (`development`, `preview`, and `production` profiles). **Expo Go is explicitly unsupported.**

## Consequences

- **Positive:**
  - Full TypeScript strictness across domain, ingestion, persistence, and UI layers (`src/domain/`, `src/ingestion/`, `src/persistence/`, `src/ui/`).
  - Expo Config Plugins declaratively configure SQLCipher, Keychain entitlements, background task identifiers, and Google Sign-In URL schemes without drifting manual Xcode edits.
  - EAS Build compiles signed iOS development and TestFlight/ad-hoc binaries in the cloud without requiring a local Mac for every developer.
- **Negative / Trade-offs:**
  - Developers must install a custom Expo dev client build on iOS Simulator or physical iPhone instead of scanning an Expo Go QR code.
  - Native dependency changes require rebuilding the dev client via EAS or a local Xcode build.

## Alternatives Rejected

1. **Expo Go:** Cannot load custom native modules such as native Google Sign-In or SQLCipher-enabled `expo-sqlite` configurations reliably, and cannot register custom iOS `BGTaskScheduler` identifiers.
2. **Pure Swift / SwiftUI:** Sacrifices shared TypeScript domain/parser testability in Jest (`src/domain/**` and `src/ingestion/**`) and blocks future cross-platform Android expansion if desired.
3. **Bare React Native CLI without Expo:** Loses managed Config Plugins, `expo-sqlite` SQLCipher integration, `expo-secure-store`, `expo-background-task`, and streamlined EAS cloud signing.
