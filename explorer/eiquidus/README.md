# TRI7 staking outputs in eIquidus

Experimental adapter for [eIquidus 1.103.0](https://github.com/team-exor/eiquidus/tree/c87cb904a88c4ea64cbe7d25e56ad2b608ebdd65) and [TRI7 verbose transaction output](https://github.com/SamiAhmed7777/tri7/blob/b0782664ad977493f221fb7a8c71afffea70a88b/src/rpc.rs#L4151-L4177).

TRI7 reports the empty first staking output as nulldata. The explorer expects nonstandard to trigger its existing staking calculation. A stake returning 10.000001 TRI on 10 TRI of inputs should show 0.000001 TRI of reward. The adapter translates only that marker, leaving the original RPC object intact. One micro-TRI equals 100 explorer units. Do not feed value_sats directly into eight-decimal storage.

The adapter handles resolved inputs aggregated to one mainnet T address with all returns to that address. Other shapes retain upstream behavior. Multiple owners, delegated staking, unknown inputs and nonempty data scripts are outside this reward calculation.

## Reproduce offline

In a fresh checkout of the pinned explorer without a wallet or settings file, run the following with Node 24. Set SDK_ROOT to this SDK's absolute path.

```sh
npm install --ignore-scripts --no-audit --no-fund --no-package-lock
node node_modules/jasmine/bin/jasmine.js test/explorerSpec.js
node "$SDK_ROOT/explorer/eiquidus/check.cjs"
```

The check uses synthetic previous transactions and the real explorer parser. It verifies the unmodified behavior first, then exercises the adapter, split stake returns, six-decimal amounts and ordinary transfers.

For a TRI-only disposable explorer, copy tri7.cjs to lib/tri7.cjs. Append this single line at the end of lib/explorer.js after module.exports is fully assigned.

```js
require('./tri7.cjs')(module.exports);
```

Keep a clean checkout for baseline testing. Use fresh disposable data. Existing indexed totals are unchanged. Daemon connectivity, database indexing, reorganizations and end-to-end explorer rendering still require validation. Never use this display adapter for settlement.
