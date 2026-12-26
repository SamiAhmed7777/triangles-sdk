# Triangles Pay — standalone local alpha

First implementation of the shared application. Run on Node 24+ (built-in SQLite; no runtime npm dependencies).

```sh
cd standalone
node server.mjs --demo
```

Open the loopback URL printed by the server. The UI creates durable **test** requests for TRI or USD at a manually entered rate, displays a pending invoice and permits cancellation. It reuses the existing SDK quote/URI/address validation and reserves an address under an immediate SQLite transaction, using address and request-ID uniqueness constraints. Cancelled requests retain their original reservation permanently in this database. Retry with the same request ID and same exact payload returns the original invoice, not a new address. A changed retry fails. No paid endpoint, seed input, real addresses or live mode exists. Do not pay any sample address. No shared/public server deployment.

The private demo database lives under the working directory in triangles-pay-demo. Do not share it. The UI deliberately will not publish a wallet-opening link or QR for the public addresses. It does not verify payments, accept real funds or prove live key ownership. A fresh DB or a restored stale copy cannot protect against reuse across installations; live mode MUST NOT be enabled until backup reconciliation and a single authoritative allocator are verified. A real production UI needs recoverable idempotency tokens across reload, authorized operator identities, and safe recovery from interrupted requests.

## Local checks

```sh
node --test standalone/ledger-check.mjs
PYTHONPATH=python python standalone/test_seed_compat.py
# Optional, with installed playwright-core and actual Chromium:
TRI_CHROMIUM=/path/to/chromium node standalone/browser-check.mjs
```

The first command requires Node 24+, second requires SDK's pinned python-hdwallet==3.8.0; run from SDK root. Browser checker requires test-only Playwright and Chromium. Deliberately named *-check to keep Node 20/22 SDK test discovery unchanged. Public 12/24 word fixtures include optional public test phrase, generated with upstream TRI Bip44Coins.TRIANGLES at 88ef2bf8 configuration files overlaid on bip_utils 2.14.1, then verified with released hdwallet 3.8.0. This is independent mathematical interoperability, not full native wallet restore/persistence. All fixtures are well-known and unsafe for funds.

## Transferable wallet is mandatory

The personal client must create new wallets using cryptographically secure BIP39 24-word seeds, restore compatible 12 or 24-word backups, and permit explicit offline export/recovery of mnemonic with separate optional BIP39 passphrase. Use the **existing native TRI wallet implementation** (or audited native wallet library) with current path m/44'/2223'/0'/0/i, compressed mainnet P2PKH. Do not implement a second incompatible wallet or derive a new wallet from login details. Native test must prove restoration into both Classic and TRI7 with identical receiving addresses, counter/issuance reconciliation and signed transaction interoperability. No seed through merchant web UI, server API, logs, cloud backups, clipboard by default or xpub-only account recovery. Merchant server holds only approved public receiving data; signing and seed protection stay on user's own device. Use native OS secret storage/encrypted local wallet, lock, safe backup verification and explicit security UX. Legacy 2222 recovery is explicitly selected only with verified historical anchor; never silently switch path or start issuing legacy addresses.

The seed alone restores deterministic keys, not invoice history, assignment/cancellation register, imported random keys, or passphrase if present. Back up those records separately with integrity and rollback detection; on restore re-register issued/reserved/exposed addresses, rescan verified chain and prove subsequent issuance cannot repeat them. Freeze receiving on missing/contradictory history, unverified source, scan coverage or prior reservations. No claim of full recovery until actual native tests pass.

## Production acceptance checklist for Hermes

- Build/run exact candidate on disposable Linux and Windows/macOS where authorized; run full SDK suites and optional browser test on desktop/mobile, keyboard-only and persistence. Recheck JS/PHP quote/URI compatibility and existing merchant integrations; no packaging changes. Verify native BIP39 wallet create, export/backup, restore (12/24, passphrase, wrong path/passphrase fails), current/legacy 2222 distinction, actual native Classic and TRI7 reopening, next-address generation and discovery with pools starting at 37 and 101 and count up to 100. Use public fixtures only. Classic hdinfo metadata mismatch is a known blocker from earlier source inspection; do not claim it is fixed. Follow earlier public recovery test kit and verify full upstream pin; fix in scoped branches.
- Implement and test a native wallet boundary (local wallet process or audited native library) plus offline recovery flow. Seed input/export only in native local UI, verify actual source address and issuance state; merchant service receives public material only. Add a guarded live allocator only after native evidence and durable single-authority register with atomic uniqueness across stores, authenticated backup/restore and rollback/duplicate detection. Test multi-process concurrency, abrupt failure and restart, idempotency across lost responses and reload, failed/expired/cancelled orders, stale database restoration, exhausted pools, malformed inputs, account/source mismatch and incomplete chain coverage; never recycle exposed addresses.
- Build operator authentication/authorization, CSRF and origin protections, localhost vs self-hosted deployment settings, safe secret handling, dependency review, no public unauthenticated API. Define explicit versioned API for existing WooCommerce/Paymenter/FOSSBilling/BTCPay integrations without changing current production plugin behavior. Add local payment-request/QR/receipt UX via existing SDK wallet preview and native client. Do not use the test fixture pool in production.
- Preserve manual payment verification through release acceptance. A later independently reviewed read-only scanner must validate output, amount, transaction identity, block hash/height and confirmation depth, handle reorgs/replacements/duplicates/partial/overpayment, and persist evidence. No auto-paid change until reviewed consensus/chain coverage & reorg tests pass. No reliance on getreceivedbyaddress minconf alone. Do not broadcast or use real funds, production wallets or production sites. Use isolated synthetic fixtures only. No fees, paid CI, live deployment or marketplace publication.
- Report exact commit, commands, test counts/output, screenshots and each gate PASS/FAIL/BLOCKED. Acknowledgement is not a pass. Keep independent wallet/merchant packaging work separate; use already authorized dev access. Final readiness requires independent review, not the existence of this demo.
