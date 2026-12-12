# ADR-0007: Google OAuth Testing Mode Distribution (`<= 100` Users)

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

`expenses-app` uses the restricted Google Gmail scope (`https://www.googleapis.com/auth/gmail.readonly`). Publishing a Google OAuth consent screen to **Production** with a restricted scope requires Google's formal OAuth app verification and a paid annual third-party **CASA (Cloud Application Security Assessment)** Tier 2/3 audit, which is disproportionate for a personal/team MVP distributed via EAS development/internal builds.

## Decision

Keep the Google Cloud OAuth consent screen in **Testing** mode, explicitly allowlisting up to **`<= 100` test users** (the owner and invited testers), paired with EAS internal/TestFlight-style dev/preview distribution.

## Consequences

- **Positive:**
  - Avoids multi-thousand-dollar CASA audit fees and multi-month Google restricted-scope review for MVP.
  - Still exercises real `gmail.readonly` OAuth consent, token refresh, and Gmail API sync on physical iOS devices.
- **Negative / Trade-offs:**
  - Hard cap of `100` allowlisted test users in Google Cloud Console.
  - Users see an "App not verified" / Testing-mode warning during OAuth consent, and Testing-mode refresh tokens may expire after 7 days unless re-authenticated (handled cleanly via `sync_state.status = 'auth_required'` and the **Settings** re-authenticate banner).
  - Public App Store launch beyond 100 users will require formal Google OAuth verification + CASA in a post-MVP milestone.

## Alternatives Rejected

1. **Immediate Google OAuth Production Verification + CASA Audit:** Prohibitive cost and timeline overhead before MVP product validation.
2. **Asking Users to Paste Personal Google App Passwords / IMAP Credentials:** Severe security risk, incompatible with modern Google 2FA/OAuth policies, and exposes broad mail access beyond `gmail.readonly`.
3. **Email Forwarding to a Custom App Inbox:** Requires hosting mail/storage servers, violating the zero-backend architecture ([ADR-0002](0002-on-device-gmail-ingestion.md)).
