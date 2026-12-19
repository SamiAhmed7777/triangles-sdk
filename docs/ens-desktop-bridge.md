# Read-only ENS desktop bridge (integration candidate)

This one-request Node process is a transport adapter around the existing ENS resolver. It is not a wallet, a signer, a payment API, a packaged desktop feature, or an independent proof of identity.

- Node 20+ with Web Crypto. The operator must supply an ENSv2-capable viem installation (the SDK previously inspected 2.57.10). No default endpoint or dependency download at runtime.
- Configure an explicitly trusted Ethereum mainnet HTTPS endpoint through TRI_ENS_RPC_URL in the bridge's environment, never via a name, checkout site, or stdin request. The provider will see the looked-up name or associated query; this is not an anonymous Tor lookup. Do not log the environment, endpoint, names, or results.
- Launch the fixed bridge path using direct process execution without a shell, pass one bounded UTF-8 JSON request via stdin, close stdin, and read one JSON response. Enforce a parent-side deadline and output limit; terminate on cancellation. No automatic retry, endpoint fallback, network switching, or lookup on keystrokes.
- Lookup request: {"action":"lookup","name":"example.eth"}.
- Success contains ok:true and a candidate with canonical name, literal TRI address, raw EIP-2304 record, chainId, coinType, decimal-string blockNumber, and blockHash. Failure contains ok:false and a stable error code, with nonzero exit status. P2SH is intentionally rejected by the desktop bridge, preserving the current Send policy.
- Display the entire name and literal address and require explicit acceptance. Only then send {"action":"recheck","candidate":<the unchanged candidate object>} in a new process using the same configured endpoint. Reject any failure, stale result, changed input, endpoint, wallet, network, or address. In the native wallet, independently decode the raw record, verify its address matches the result, enforce mainnet and the existing address policy; then pass the literal address through the existing confirmation flow. Never sign or send automatically.
- The safe-block check is not protection from a dishonest provider or all record changes. This bridge does not independently verify Ethereum consensus.

## Independent synthetic tests

Run `node --test ens.test.js ens-desktop.test.mjs` or the SDK's `npm test`. No RPC, real names, wallets, signing, or funds are required. The desktop tests inject the existing resolver's mock client. Before packaging, independently validate the pinned viem transport behavior (including timeout, redirect and CCIP refusal) against local/mock infrastructure, verify a packaged dependency lock, and wire the TRI7 native wallet UI (completed and live-verified in the TRI7 integration candidate). The classic wallet live ENS lookup UI is explicitly deferred to a separate follow-up PR; the merged classic offline ENS record parser (triangles_v5 PR #36) remains unchanged. No production provider or release is authorized by this candidate.
