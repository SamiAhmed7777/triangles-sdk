# FOSSBilling manual TRI payment instructions

This integration generates a Twig template for FOSSBilling's existing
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
Twig 3.31.1, the FOSSBilling adapter sandbox's permitted tags and a synthetic
invoice array. Set `TRI_TWIG_AUTOLOAD` to the installed Twig autoloader and run
`php php/tests/fossbilling-twig.php`. These tests are offline; they do not
constitute an end-to-end FOSSBilling deployment test.

Reviewed against FOSSBilling main commit
[a58ba155](https://github.com/FOSSBilling/FOSSBilling/tree/a58ba155966c96fbcf0110348e143fdccb89c260):
Custom.php, Invoice Service.php and AdapterPolicy.php.
