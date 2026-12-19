# Standalone ENS CLI (`tri-ens`)

`ens-cli.mjs` is the supported way to resolve a `.eth` name outside the wallet. It is a parent supervisor around the fixed `ens-desktop.mjs` bridge: it starts Node directly without a shell, clears the child environment to only `TRI_ENS_RPC_URL` (plus `SystemRoot` on Windows), enforces a 15-second default deadline and a 4096-byte output cap, and kills/reaps the bridge on timeout, overflow or cancellation.

## Usage

```sh
TRI_ENS_RPC_URL=https://your-trusted-mainnet-rpc.example \
  node ens-cli.mjs example.eth
```

Recheck an already displayed candidate after explicit confirmation:

```sh
TRI_ENS_RPC_URL=https://your-trusted-mainnet-rpc.example \
  node ens-cli.mjs --recheck candidate.json
```

Options:
- `--timeout-ms N` — override the deadline (100–60000 ms; default 15000).
- `TRI_ENS_BRIDGE=/abs/path/ens-desktop.mjs` — override the bridge path (default: adjacent `ens-desktop.mjs`).
- `TRI_ENS_RPC_URL` — required explicit `https://` mainnet RPC endpoint. No default, fallback or CCIP Read.

Output is one JSON object on stdout: `{"ok":true,"candidate":{...}}` or `{"ok":false,"error":"..."}`. Exit code is 0 only for `ok:true`. Errors are fixed codes (`invalid_args`, `invalid_timeout`, `invalid_bridge`, `invalid_rpc_url`, `invalid_request`, `input_too_large`, `timeout`, `cancelled`, `output_too_large`, `bridge_failed`, `lookup_failed`, `unsupported_recipient`); provider details are never printed. The CLI validates the name, bridge path (absolute regular `.mjs` file), recheck file size (<=4096 bytes) and the exact bridge response shape before printing; SIGINT/SIGTERM kill and reap the child and return `cancelled`.

This CLI is lookup-only. It never signs, broadcasts, stores names, or reads wallet files.
