# TRI market data and message exchange: first-stage contract

## Current implementation

TRI-MARKET/1 is an offline, read-only JSON snapshot shared across Classic,
TRI7 and the SDK. No network endpoint is selected and no wallet keys,
balances, payment identifiers or messages are needed to import the snapshot.

Example (synthetic, not a price recommendation):

```json
{"version":"TRI-MARKET/1","network":"testnet","asOf":1800000000,"quotes":{"BTC":{"price":"0.00000125","source":"reference","tradeCount":0},"ETH":{"price":"0.00003571","source":"reference","tradeCount":0},"USDT":{"price":"0.125","source":"reported-settlement","tradeCount":2}}}
```

Use exact positive decimal strings, at most 18 digits on either side of the
decimal point; TRADE quantities use six places for TRI. Prices are quote
currency units per one TRI. Missing means unavailable, not zero.
The importing wallet must know its expected network and clock independently.
Both timestamps must be positive safe integers. Export only the documented top-level
and quote fields; both wallets accept at most 4096 bytes of JSON. A snapshot more
than 60 seconds in the future is invalid, older than one hour
is stale. A source is always labeled unverified upon import; neither a file nor
a count is evidence of actual trade settlement. Reference observations have
count zero; reported settlement observations have counts 1–1,000,000.

The dependency-free JavaScript module validates snapshots, formats display rows,
and calculates an indicative weighted rate from caller-reported totals. It
rejects duplicate record identifiers within one import. This is not
cross-chain proof validation, a trade engine, or a merchant quote oracle.

`dailyReportedCandles` additionally produces deterministic UTC daily OHLCV
preview records from reported totals. It orders equal-time records by ID,
compares rates exactly before flooring displayed prices to 18 places,
marks the open UTC day partial, and emits no empty-day candles. Below-resolution
prices are null rather than fabricated zero quotes. These are unverified
preview records, not yet blockchain payloads or a chain-verified archive.

## Message exchange development gates

The existing SWAP/1 inspector checks signed terms; it does not check funds or
execute swaps. Preserve compatibility and treat old replies as previews.
Before enabling any new settlement protocol, agree on the full signed terms,
chain and token identities, cancellation/expiry semantics, recovery and
dispute behavior, explicit local user approvals, and a threat model. Use
synthetic fixtures and isolated test networks. No production execution should
be enabled until an independent review and relevant interoperability,
failure/reorg, and recovery testing have passed. USDT must identify its
specific token and chain, not only a ticker.

Separate indicative order-book data, reference prices, reported settlements
and actual chain-verified trade data. Never treat list prices as completed
sales. Report liquidity, time window, sample count and provenance; do not
invent missing pairs or price conversions. Signed terms are not proof of
settlement, and even confirmed trades can be economically manipulated.

## Proposed durable chart archive (not implemented)

Goal: preserve historical OHLCV candles without depending on a hosted market
API. A versioned, deterministic chart record would specify network,
pair (including token-chain identity where applicable), interval UTC start,
interval duration, O/H/L/C exact decimal values, TRI volume, quote volume,
trade count, evidence method and aggregation version. Start with daily candles;
consider shorter intervals only after evaluating fees and chain capacity.
No-trade intervals are gaps; do not synthesize candles.

Assess existing consensus-supported data-carriage facilities on both clients
before proposing a payload. Avoid changing consensus rules implicitly.
There are two different archival models:

1. On-chain full candle records: history can be reconstructed from retained
   chain data. This is public, immutable in normal operation after sufficient
   confirmations, and incurs space and fee costs. Pruned nodes may need an
   archival peer.
2. On-chain commitment (hash or Merkle root) to externally stored candles:
   smaller, with integrity verification, but cannot recover missing candle
   contents. Multiple independently run archival mirrors are needed.

A hybrid may be appropriate: commit daily candle records (or retain the full
compact daily data when feasible), and independently archive supporting
evidence. A public commitment proves that a particular payload existed, not
that its financial claims are true. Competing records must be preserved and
labeled until an evidence/fork-choice policy has been independently reviewed.
A chain reorganization can invalidate a provisional anchor; the chart index
must rescan and reconcile using canonical block hashes.

Public historical market aggregates must not contain wallet names, message
contents, personal information, or unrelated payment identifiers. They do
not make either underlying settlement chain private, and aggregated low-volume
records can still expose transaction patterns. Review data minimization and
disclosure trade-offs separately from exchange correctness.

Next gate: prototype deterministic candle encoding and size/fee estimates
against existing chain data-carriage rules in isolated tests. Verify that
Classic and TRI7 can decode the exact same bytes; do not broadcast any real
mainnet archival transaction during development.
