# Disposable desktop ENS runtime staging

Run from the SDK root, with a trusted platform-specific Node 24 toolchain:

```sh
npm ci --prefix ens-runtime --ignore-scripts --no-audit --no-fund
node ens-runtime/build.mjs new-ens-stage
```

The output is a new directory containing `ens-runtime/node` (`node.exe` on Windows), `ens-runtime/ens-desktop.mjs` and `build-pins.json`. The script verifies that the bundle has no external dependencies except Node builtins and runs offline error-handling and public-client construction smoke tests. The lock pins dependencies and their integrity values. There are no runtime dependency downloads or default RPCs.

For a disposable TRI7 build using bundled-runtime support, pass the two SHA-256 values in build-pins.json as build-time environment variables (TRI_ENS_NODE_SHA256 and TRI_ENS_BRIDGE_SHA256), then place the runtime directory beside the GUI executable. The hash manifest is not a signature or trust root: verify the build inputs independently and keep the install directory protected from modification. The bridge still requires explicit TRI_ENS_RPC_URL configuration. Until a bundled-runtime-capable GUI is tested, the existing absolute-path development overrides can be used.

Do not ship these outputs as a release. Reviewed platform binaries, license notices, OS-specific signing and packaging, authenticated distribution, installer and rollback validation remain release gates. No wallets, transactions, hosted services, secrets or production changes are required by this build.
