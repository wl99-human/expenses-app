# DBS PayLah! Fixture Redaction Checklist

Use this checklist before moving any sample derived from a real DBS PayLah! email out of `fixtures/private/` into committed golden fixtures (`fixtures/dbs-paylah/**`). See [privacy.md](../../../docs/privacy.md) and [dev-paylah-parser](../SKILL.md).

## 1. Local Capture & Isolation

- [ ] Raw captured `.eml` files are stored strictly inside `fixtures/private/` or named `*.local.eml`.
- [ ] `git status --ignored` confirms `fixtures/private/` is ignored and zero private files are staged.
- [ ] Never paste raw email headers, bodies, or screenshots of real receipts into PR descriptions, issues, or chat logs.

## 2. Headers & Envelope Metadata

- [ ] Replace `To:`, `Delivered-To:`, `X-Forwarded-To:`, and recipient `Received:` headers with `user@example.com`.
- [ ] Replace `From:` / `Reply-To:` real domains with synthetic equivalents if needed, or preserve only public non-user header structure; never include personal forwarding addresses.
- [ ] Strip all `DKIM-Signature`, `ARC-*`, `Authentication-Results`, `X-Google-*`, IP addresses, and `Message-ID` user/mail-server tokens (replace `Message-ID` with `<synthetic-001@example.invalid>`).

## 3. Body PII & Financial Identifiers

- [ ] Replace customer name / salutation (e.g., `Dear <NAME>`) with `Dear Alex Tan` or `Dear Customer`.
- [ ] Replace masked or partial account, card, wallet, or mobile numbers (e.g., `xxxx-1234`, `+65 9*** ****`) with clearly synthetic values (`xxxx-0000`, `+65 8000 0000`).
- [ ] Replace real DBS transaction reference numbers with synthetic strings matching length/format (e.g., `TXN20260101000001`).
- [ ] Replace real merchant names, person names (PayNow recipients/senders), and billing account numbers with clearly synthetic names (e.g., `Example Kopitiam Pte Ltd`, `Jordan Lee`, `Example Utilities`, bill ref `BILL-000001`).
- [ ] Replace exact real amounts and timestamps with representative synthetic amounts and dates (`S$12.50`, `01 Jan 2026 12:34 SGT`).
- [ ] Remove any unsubscribe links, tracking pixels, personalized deep links, or query parameters containing tokens.

## 4. Verification Before Commit

- [ ] Every email address in the fixture uses `@example.com` or `@example.invalid`.
- [ ] Structural whitespace, line breaks (`\r\n` vs `\n`), MIME boundaries, and label casing match the real email template so parser tests remain faithful.
- [ ] Expected JSON fixture asserts exact `ParsedTransaction` / `ParseResult` fields (`providerId`, `providerRef`, `kind`, `amountMinor`, `currency`, `counterparty`, `occurredAt`, `parserVersion`).
- [ ] Run privacy lint and `gitleaks` locally before committing, then commit immediately with an atomic Conventional Commit.
