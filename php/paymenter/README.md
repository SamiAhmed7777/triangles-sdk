# Paymenter manual TRI gateway

Experimental, for disposable staging only. Targets [Paymenter e36ffdd](https://github.com/Paymenter/Paymenter/tree/e36ffddff4a713a9a3a9b7cfddf0eb924a275791). Requires 64-bit PHP compatible with Paymenter. This extension displays fixed quotes on existing pending USD invoices. Paymenter may offer the option before a matching quote exists. Unavailable instructions mean the customer must contact the merchant.

From the SDK root, run `sh php/paymenter/build.sh "$PWD/Triangles"` to create a new directory containing the gateway, plain PHP view and SDK. In a disposable instance copy that directory to `extensions/Gateways/Triangles` and configure the gateway in Paymenter. Keep the quote list outside the web root at `storage/app/private/triangles-quotes.json`, readable by the application and writable only by the operator. Atomically replace the entire list when needed.

Example format using a public test fixture. **Never send funds to this address.**

```json
[{"invoice_id":27,"user_id":8,"currency":"USD","remaining":"4.50","rate":"3","address":"TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6"}]
```

Use internal numeric invoice and customer IDs, the two-decimal outstanding USD amount and a decimal TRI per USD rate. The example yields 13.500000 TRI. At most 250 entries and 128 KiB. Duplicate addresses or invoice IDs invalidate the list. Maintain a separate permanent ledger of allocated addresses across all stores and list revisions. Never reuse addresses or change issued quotes. A balance change can hide instructions but cannot revoke a previously displayed address. Reconcile changed or partially paid invoices manually before accepting more payments.

The gateway has no callbacks, automatic credit, refunds or recurring billing. Verify settlement independently, including chain confirmations and any prior credits. Never use TRI7 getreceivedbyaddress minconf for settlement. No keys or wallet RPC settings belong in this file.

Run `PAYMENTER_ROOT=/absolute/path/to/Paymenter sh php/tests/paymenter.sh` from the SDK root with the pinned source above. This exercises Paymenter's real loader and gateway base classes with synthetic invoice and view substitutes. The later Livewire and browser tests below cover checkout in disposable installations. The December 17 [hosted staging report](https://github.com/SamiAhmed7777/triangles-sdk/issues/9#issuecomment-7814539755) also records a passing desktop/mobile checkout at SDK commit `17b84d18fd4ba20ab905fcf676b39471ebac0eaf`. Production storage configuration, settlement and marketplace approval remain unverified.

## Staging ZIP

From the SDK root, use a fresh directory to avoid including stale files.

```sh
stage="$(mktemp -d)"
sh php/paymenter/build.sh "$stage/Triangles" &&
  (cd "$stage" && zip -X gateway.zip Triangles/*.php)
echo "$stage/gateway.zip"
```

The contract test requires zip and unzip. It extracts this layout and runs the pinned Paymenter uploader's directory and class detection methods. The test stops before installation or any database writes.

## Livewire integration test

The SDK CI workflow stages this gateway in a fresh checkout of the pinned Paymenter source. It uses Laravel's test runner dependencies, an in-memory SQLite database and a separate disposable MariaDB service, a synthetic customer and an unpaid invoice. Quotes for a different customer and cancelled invoices must stay hidden. Two checkout attempts must display the same quote without creating a transaction. After a simulated partial credit, the old quote must disappear. This exercises the server-rendered Livewire component. The separate browser test and linked hosted staging report cover browser interaction; production deployment is not verified.

Keep this test in disposable CI. It uses RefreshDatabase and must never run with a merchant database or real quote file.

## Browser test

The Paymenter CI job builds the upstream default theme and opens a loopback-only disposable SQLite site in Chrome. A synthetic customer signs in, opens the same pending invoice at desktop and phone widths, selects Triangles and checks the six-decimal total and receiving address. The final database check requires one pending invoice and zero transactions. The test uses public fixtures and blocks browser requests to other origins. It does not verify a hosted installation, mail delivery or settlement.
