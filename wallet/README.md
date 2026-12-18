# TRI Pocket • offline wallet companion preview

This example gives TRI its own small-screen interface. It shares the SDK's
address and payment URI code. No MAZA code, accounts, signing logic, endpoints
or extension permissions carry over. Public test data only.

From this directory with Node 24 and Chrome installed, run
`npm ci --ignore-scripts` and `npm test`. For a different Chromium executable
set TRI_CHROME to its path. Open dist/TRI-Pocket.html in a browser that runs
local HTML with Web Crypto. For desktop Chromium use Extensions → Developer mode
→ Load unpacked → dist/extension. The popup starts empty every time.
Keep extension/NOTICE.txt with the distribution for both builds.

## What to try

* Enter the SDK public test address TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6 and
  0.000001. Inspect the six-place URI under the QR. Do not pay it.
* In Exchange paste a public synthetic TRI7 SWAP/1 OFFER and optionally its
  signed ACCEPT. The preview checks both recovered compressed keys against
  mainnet P2PKH addresses, checks the 64-bit offer ID and compares expiration
  to the local clock. See check.mjs for disposable examples.
* Supported messages use single spaces, printable ASCII, no pipe in the nonce,
  uppercase ticker symbols, one TRI side within SDK limits, and expiry within
  30 days. Replies must come from a different address. Other formats fail closed.

Signatures only bind the displayed data to addresses. The reply signs a short
ID, not the full terms. Confirm both addresses and all terms independently.
There is no identity lookup, asset registry, payment verification, replay
tracking, balance, signing, message transport, trading or settlement.

## Porting boundaries

The MAZA mobile client separates device signing from a watch-only service.
Before building a native TRI signer, test current 2223 and legacy 2222 recovery
against TRI7 and compare timestamped transaction bytes with both TRI wallets.
Do not import MAZA's derivation path or transaction serializer. For the default browser
keep the preview isolated from sites. No persistent content scripts or injected provider.
Compare with TRI7's src/swap.rs and src/smsg.rs before extending the protocol.
Tests use synthetic JS signatures and exercise the popup as an offline page.
Native devices and TRI7-to-browser transport need separate verification.

## Pocket tools preview

All features are for public fixtures. No real orders or payments. The preview
does not verify ownership or settlement. Closing the popup clears the session.

* TRI Pay renders a QR, a six-decimal payment URI and fixed-amount donation
  link markup. Register sums up to 50 TRI prices with integer arithmetic.
  Clear sale removes the QR and inputs. These previews have no order ledger,
  exchange rate, automatic address allocation or paid state.
* Contacts require review before saving. Selecting a contact fills the
  destination and clears the prior amount. The Contacts adapter accepts
  an explicit ENS client and normalizer via preview and destination. It
  rechecks coin type 2223 before reuse. The offline builds have no provider
  and refuse .eth names. No online recipient lookup is enabled.
* Staking models a user-supplied snapshot. Weight and flags are diagnostics.
  Effective TRI-days are already age-adjusted, capped at the SDK amount limit
  for this example. The fee-free subsidy follows TRI7 src/stake.rs stake_reward
  and src/consensus.rs at 43b1275. It does not predict a win. History takes
  distinct synthetic IDs and net rewards only. There is no balance import.

### Optional Chromium Connect build

Load dist/connect instead of dist/extension only to test one-time address
sharing. The default extension and HTML preview do not connect. The separate
build requests activeTab and scripting, with no host permissions or background
worker. Open the popup on an HTTPS test site, enter a public fixture, review
the exact origin and address and explicitly choose Share once. The top-level
document receives a window message with type tri:address and address. A site
can retain or spoof such a message. Never treat it as proof of identity,
ownership, authorization or payment. No persistent grants or signing.
