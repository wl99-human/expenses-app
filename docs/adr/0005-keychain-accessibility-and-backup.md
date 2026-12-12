# ADR-0005: Keychain Accessibility (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`) and No Cloud Backup in MVP

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

The app stores a 32-byte random encryption key for SQLCipher (and OAuth refresh credentials) in the iOS Keychain via `expo-secure-store`. Two platform behaviors collide if the wrong Keychain accessibility level is chosen:
1. iOS `BGTaskScheduler` (`expo-background-task`) frequently wakes the app while the iPhone screen is **locked**.
2. iCloud Keychain or unencrypted device backups could leak encryption keys or local financial databases off-device without user awareness.

## Decision

1. Store the 32-byte SQLCipher key and sensitive auth items in `expo-secure-store` using **`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`** (`SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`). **`WHEN_UNLOCKED` is strictly forbidden.**
2. **Disable cloud backups in MVP:** Exclude the SQLCipher database directory from iCloud backup (`NSURLIsExcludedFromBackupKey`), provide **no cloud backup** in MVP (Gmail remains the source of truth for receipts), and defer encrypted user-initiated export/import to the Future Backlog.

## Consequences

- **Positive:**
  - `BGTaskScheduler` background sync can unlock the SQLCipher database and persist synced transactions while the device is locked (provided the user unlocked the phone once since reboot).
  - `*_THIS_DEVICE_ONLY` guarantees Keychain items never migrate to iCloud Keychain or unencrypted backups.
  - Zero third-party or cloud storage of raw financial history in MVP.
- **Negative / Trade-offs:**
  - If the user wipes/loses the device or performs **Disconnect & Wipe**, local notes, category overrides, and `is_excluded` flags are lost until encrypted export/import is implemented in the Future Backlog (raw transactions can be re-ingested from Gmail).
  - Before the first unlock after a cold device reboot, background sync gracefully defers until first unlock.

## Alternatives Rejected

1. **`WHEN_UNLOCKED` / `WHEN_UNLOCKED_THIS_DEVICE_ONLY`:** Causes Keychain reads (`errSecInteractionNotAllowed`) to fail whenever `BGTaskScheduler` runs with the screen locked, silently breaking background email ingestion.
2. **`AFTER_FIRST_UNLOCK` (without `_THIS_DEVICE_ONLY`):** Permits Keychain items to be included in encrypted iCloud/iTunes backups and restored onto other hardware.
3. **`ALWAYS` / `ALWAYS_THIS_DEVICE_ONLY`:** Deprecated by Apple and unnecessarily weakens post-reboot device protection.
4. **Automatic iCloud / CloudKit DB Sync in MVP:** Adds complex multi-device merge conflict resolution, Apple entitlements, and off-device data exposure not justified for MVP.
