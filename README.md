# Cryptographic Triangles SDK

This is the independent developer SDK for TRI, with merchant helpers and
offline receiving-address examples in three languages.

| Integration | Location | Tests |
| --- | --- | --- |
| eIquidus staking output adapter | [explorer/eiquidus/](explorer/eiquidus/) | Offline explorer checks in CI |
| JavaScript merchant module | [payments.js](payments.js) | `npm test` |
| Read-only ENS recipient lookup | [ens.js](ens.js) | `npm test` (mocked public client) |
| PHP merchant SDK and WooCommerce gateway | [php/](php/) | `php php/tests/test.php` and `node php/tests/blocks.cjs` |
| Paymenter manual gateway | [php/paymenter/](php/paymenter/) | See the Paymenter contract test instructions |
| FOSSBilling manual template and staging adapter | [php/fossbilling/](php/fossbilling/) | `php php/tests/fossbilling.php` and sandboxed Twig test |
| Python HDWallet adapter | [python/](python/) | `cd python && python -m unittest -v` after installing its requirements |

The PHP SDK and gateway were moved together to preserve the plugin's local
dependency and ZIP layout. The Python adapter uses the official HDWallet 3.8.0 TRI integration while
retaining the TRI7 wallet's current and explicit legacy public derivation
fixtures and the offline account-xpub helper.

## Verified merchant staging status

On December 17, 2026, the project’s [hosted staging report](https://github.com/SamiAhmed7777/triangles-sdk/issues/9#issuecomment-7814539755) recorded the following results at SDK commit `17b84d18fd4ba20ab905fcf676b39471ebac0eaf`. The [SDK CI run](https://github.com/SamiAhmed7777/triangles-sdk/actions/runs/50098595359) also completed all nine jobs successfully at that revision.

| Platform | Version tested | Reported disposable checkout result |
| --- | --- | --- |
| WooCommerce | WordPress 7.2, WooCommerce 11.3.2, TRI plugin 0.1.0 | PASS: desktop/mobile checkout, six-decimal quote precision, distinct addresses and unpaid orders |
| Paymenter | e36ffdd | PASS: desktop/mobile checkout, fixed quote and pending invoice with zero transactions |
| FOSSBilling | a58ba155 | PASS: desktop/mobile one-time checkout, fixed quote and invoice left unpaid; host template workaround documented in the report |

These are synthetic, no-funds staging results, not production settlement tests or marketplace approvals. Each integration remains a manual-payment staging preview. FOSSBilling 0.8.9 is unsupported. New revisions require their own review and applicable retests. Follow [issue #9](https://github.com/SamiAhmed7777/triangles-sdk/issues/9) for subsequent evidence.

## JavaScript merchant helpers

Dependency-free ES module for creating manual TRI payment instructions in a
Node.js 20+ checkout or a modern browser with Web Crypto (HTTPS or localhost).
It follows the amount limits, address policy, and URI format of
[the WooCommerce merchant PHP SDK](php/triangles-pay/Payments.php).

## Usage

Copy or import `payments.js` from this directory. The module is not published
to a package registry.

```js
import { quote, validAddress, uri, parseUri } from './payments.js';

// Public test fixture only. Never send money to this example address.
const address = 'TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6';
if (!await validAddress(address)) throw new Error('Invalid receiving address');
const amount = quote('12.34', '2.5'); // 30.850000 TRI
const instructions = await uri(address, amount);
const request = await parseUri(instructions);
console.log(request.address, request.amount); // amount is the string '30.850000'
```

- `quote(total, rate)` accepts decimal strings and returns TRI to six
  decimal places. Express the rate as TRI per currency unit. It rounds up once
  to the smallest TRI unit and rejects amounts above 2,222,222 TRI.
- `validAddress(address)` checks the mainnet P2PKH version and Base58Check
  checksum, returning a promise of a boolean. A missing Web Crypto facility
  is an error rather than an unchecked success.
- `uri(address, amount)` validates the receiving address and returns a
  `Triangles:` URI with a canonical amount. Invalid addresses or amounts
  cause errors.
- `parseUri(text)` reads a plain `Triangles:<address>?amount=<decimal>` link
  from a checkout or decoded QR code. It returns a promise for
  `{ address, amount }` with a six-decimal string. The scheme is case-insensitive.
  Only a single lowercase `amount` field is supported. Extra fields, fragments,
  percent encoding and malformed inputs cause rejection. Compare both fields
  with your saved invoice before displaying instructions. A valid checksum
  alone cannot establish the intended recipient.

The helpers do not reserve addresses, obtain exchange rates, detect
transactions, authenticate an address owner, or confirm settlement. A merchant
must allocate a unique receiving address for each invoice and persist its
quoted amount. Verify payments manually. No use of `getreceivedbyaddress` is
made, and successful URI construction never implies payment.

## ENS recipient lookup (wallet integration foundation)

`ens.js` supports read-only TRI mainnet address resolution through an
explicitly supplied, trusted, ENSv2-ready client. It requests SLIP-0044
coin type **2223** and decodes only EIP-2304 P2PKH/P2SH scripts (version
65/28). It never falls back to Ethereum addresses or the historical 2222
derivation index. The existing merchant module remains P2PKH-only.

Use an ENSv2-ready version of viem (2.35.0+ per ENS documentation; the
2.57.10 source interface was inspected). Configure the client with an
operator-selected trusted Ethereum mainnet endpoint; do not use an
untrusted site-supplied URL. CCIP Read is disabled in this first adapter
so offchain records may fail rather than access a gateway. No provider,
dependency, network call or name is selected automatically by the SDK.

```js
import { createPublicClient, http } from 'viem';
import { mainnet } from 'viem/chains';
import { normalize } from 'viem/ens';
import { resolveTriEns, recheckTriEns } from './ens.js';

// trustedRpcUrl is chosen by the wallet operator, not the web page/name.
const client = createPublicClient({
    chain: mainnet, transport: http(trustedRpcUrl),
    ccipRead: false, cacheTime: 0,
});
const options = { client, normalize };
// On explicit lookup (no lookup on keystrokes):
const candidate = await resolveTriEns(userEnteredName, options);
// Display candidate.name AND candidate.address in full. Require confirmation.
// Only after explicit user confirmation, re-read for a changed record:
const checked = await recheckTriEns(candidate, options);
// Pass checked.address into the wallet's existing address validator and
// ordinary transaction confirmation. This example does not send anything.
```

These are API usage examples, not a live-chain integration test.
The first version deliberately accepts only simple ASCII .eth names
(including valid subdomains) and calls the supplied ENSIP-15 normalizer.
Mixed-case input must normalize to the displayed lowercase name.
Unsupported records, names, failures, wrong chains, and a changed block or
recipient fail closed. The record is read at an Ethereum safe block and
that block's hash is rechecked; safe blocks can lag latest. The same
trusted provider supplies all evidence: this is not an independent
cryptographic proof of ownership, freshness or identity. The ENS record
can change even after rechecking. Trust the provider only as much as its
purpose permits; confirm the destination separately.

**Desktop port:** keep lookup outside signing. In the classic Qt wallet,
use a separate lookup dialog beside SendCoinsEntry so the existing Base58/
onion widget and wallet model validator still receive literal addresses.
In TRI7's egui send flow, resolve through an explicit read-only action,
discard stale responses on input changes, and show both name and full
address. In both clients, do not replace an address on timeout or
automatically retry with another network or coin type. Recheck the
record when the user accepts it; if changed, request new confirmation.
Do not send, sign, pay, deploy or add a new default endpoint in this step.
Test P2PKH and P2SH against both native wallet validators before enabling
the integrated UI; testnet, direct address and onion behavior must stay
unchanged. The offline TRI Pocket preview stays offline.

References: [ENS address lookup](https://docs.ens.domains/web/resolution/),
[EIP-2304](https://eips.ethereum.org/EIPS/eip-2304),
[ENS name normalization](https://docs.ens.domains/resolution/names/).

## License

MIT. See [LICENSE](LICENSE).

## Tests

```sh
npm test
```

Tests use Node's built-in test runner and public synthetic address fixtures.
They require no wallet, external service or package installation.

An optional browser smoke test needs Playwright and Chromium as developer
tools. It serves only a disposable loopback page and blocks other requests.

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node browser-smoke.cjs
```

To use an installed Chromium executable, set `TRI_TEST_CHROMIUM` to its path.
The SDK itself has no Playwright dependency.
