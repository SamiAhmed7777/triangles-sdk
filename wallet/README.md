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
Do not import MAZA's derivation path or transaction serializer. For the browser
keep the preview isolated from sites. No content scripts or injected provider.
Compare with TRI7's src/swap.rs and src/smsg.rs before extending the protocol.
Tests use synthetic JS signatures and exercise the popup as an offline page.
Native devices and TRI7-to-browser transport need separate verification.
