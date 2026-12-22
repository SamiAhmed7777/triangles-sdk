# FOSSBilling manual TRI payment instructions

## Staging gateway ZIP

The experimental adapter targets FOSSBilling development commit a58ba155. Version 0.8.9 lacks the required manual approval interface and is explicitly unsupported. The manifest excludes it. Future releases need compatibility testing before directory submission. Use only disposable test installations. The December 17 [hosted staging report](https://github.com/SamiAhmed7777/triangles-sdk/issues/9#issuecomment-7814539755) records a passing disposable desktop/mobile checkout on a58ba155 at SDK commit `17b84d18fd4ba20ab905fcf676b39471ebac0eaf`: the synthetic invoice remained unpaid, with zero transactions and charge attempts. That host required the upstream invoice-template workaround described in the report. Actual payment settlement, manual approval of a paid invoice and marketplace approval remain unverified.

Run `sh php/fossbilling/build.sh "$PWD/triangles-staging.zip"` from the SDK root with zip installed and a new output path. The archive root contains the manifest and Triangles.php. The extension belongs under library/Payment/Adapter/Triangles. Configure one-time USD payments only. Supply the JSON array described below in the quotes field. Keep an independent permanent address ledger. The adapter inherits the host's manual approval workflow and rejects incompatible hosts. Never issue payment instructions from test addresses.

Run `sh php/tests/fossbilling-adapter.sh` with absolute FOSSBILLING_ROOT and TRI_TWIG_AUTOLOAD paths. Set FOSSBILLING_OLD_ROOT to the 0.8.9 source to test refusal. The test uses actual Custom.php and ServicePayGateway with synthetic data and stand-ins for application services.

## Standalone template generator

The generator creates a Twig template for FOSSBilling's existing
**Custom** payment gateway. It is not a new payment processor or a gateway
that automatically detects or approves payments.

Supported: one-time, two-decimal USD invoices, reviewed fixed TRI quotes, and
a different public TRI receiving address allocated externally for each
invoice. The template displays the instructions only for a matching unpaid
invoice with the expected total and currency. It fails closed if a total is
changed or unavailable. Payment verification and marking an invoice paid
remain manual FOSSBilling administrator actions.

The generator accepts a JSON list on standard input, writes the rendered
template source to standard output, and does not contact any network,
database, merchant site, or wallet. For a disposable store, use public test
fixtures only and do not pay the invoices.

```sh
php php/fossbilling/generate.php < quotes.json > instructions.twig
```

Example input for a disposable store (never send funds to this public fixture):

```json
[
  {
    "invoice_id": 42,
    "currency": "USD",
    "total": "4.50",
    "rate": "3",
    "address": "TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6"
  }
]
```

Use FOSSBilling's documented [Custom payment gateway](https://docs.fossbilling.org/admin-guide/custom-payment-gateway/).
Set it to USD and one-time payments only; disable subscriptions. Paste the
generated template in the single-payment instructions field in a disposable
installation. Confirm that invoice 42, unpaid and totaling USD 4.50, shows
13.500000 TRI, and that changed amounts, other IDs/currencies and paid or
canceled invoices do not display an address.

The generator validates address uniqueness within one supplied quote list.
It does **not** reserve addresses from a wallet or prevent reuse across
different lists or stores. In a merchant workflow the administrator must
maintain a durable, immutable invoice/address/quote ledger outside this
generator, retain previous reservations, avoid address reuse, and never
overwrite an issued invoice's quote. Test in a disposable store first.
Currency rates are administrator-provided strings; no price feed is used.
Never rely on TRI7's getreceivedbyaddress minconf for settlement.

Test the generator with `php php/tests/fossbilling.php`. The Twig test uses
Twig 3.32.1 (the December 21, 2026 [security release](https://symfony.com/blog/twig-3-32-1-released)), the FOSSBilling adapter sandbox's permitted tags and a synthetic
invoice array. Set `TRI_TWIG_AUTOLOAD` to the installed Twig autoloader and run
`php php/tests/fossbilling-twig.php`. These tests are offline; they do not
constitute an end-to-end FOSSBilling deployment test. The CI pin only
updates the disposable test dependency; keep the host's own Twig dependency
patched independently before a staging retest or production use.

Reviewed against FOSSBilling main commit
[a58ba155](https://github.com/FOSSBilling/FOSSBilling/tree/a58ba155966c96fbcf0110348e143fdccb89c260):
Custom.php, Invoice Service.php and AdapterPolicy.php.
