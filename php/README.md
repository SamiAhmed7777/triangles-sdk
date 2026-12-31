# TRI merchant PHP SDK and WooCommerce gateway

The standalone SDK is in `triangles-pay/Payments.php`. It has no WordPress or Composer dependency. See the [merchant instructions](triangles-pay/README.md) for staging setup, order handling and limitations. The PHP SDK and plugin are distributed together, so the plugin can be zipped without additional dependencies.

```php
require_once __DIR__ . '/triangles-pay/Payments.php';
use Triangles\Merchant\Payments;

// Supply a fresh public address from your own wallet for each invoice.
$amount = Payments::quote('4.50', '3'); // 13.500000 TRI
$link = Payments::uri($receivingAddress, $amount);
```

Use decimal strings and 64-bit PHP 8.1+. Payments::validAddress checks mainnet version 65, length and Base58Check. It cannot verify ownership. The gateway reserves addresses in a table with unique keys for order ID and address. Direct SDK users must implement their own durable reservations. No payment is inferred from a balance or a customer-supplied transaction ID. TRI7's getreceivedbyaddress currently treats minconf as informational.

See the [Paymenter staging gateway](paymenter/) for pending USD invoice instructions.

## Build and verification

Run from this directory.

```sh
php tests/test.php
node tests/blocks.cjs
zip -r triangles-pay.zip triangles-pay
```

The store integration test creates orders, changes plugin settings and adds a virtual product. Use a fresh, isolated WordPress installation with WooCommerce and this plugin active, empty invoice table, no outbound mail, WP_HTTP_BLOCK_EXTERNAL and TRI_DISPOSABLE_STORE set to true. In a disposable frontend request after loading wp-load.php, require tests/store.php from outside the web root. Reset the disposable database before repeating. Never run it on a merchant site.

Validated with PHP WebAssembly, WordPress 7.2, WooCommerce 11.3.2 and SQLite. The test exercises actual WooCommerce orders, duplicate submissions, exhaustion, cancellation, changed totals, email output and the Store API checkout endpoint. The JavaScript check uses a simulated Blocks registry. The separate test below covers browser rendering and simultaneous reservations on MariaDB. Live mail, MySQL and on-chain settlement remain untested.

The order and quote model follows the MAZA SDK and MazaPay design. The PHP implementation is independent. Public test fixtures come from the TRI7 wallet tests. Never send funds to a test address.

### Disposable Checkout Blocks and concurrency test

The SDK workflow runs `php/tests/checkout-ci.sh` with a fresh MariaDB service, a temporary loopback WordPress site and Chrome. It blocks external WordPress HTTP and mail during checkout. The script requires GitHub Actions and the service port. For a manual run, follow the steps below.

Use a new local database for each run. The test changes WooCommerce settings, installs public fixture addresses, creates a product and submits fifteen test orders. Never run it in a production site or a copy with customer data. Keep the tests outside the web root. Disable outbound mail and external requests. Do not pay the invoices.

1. Use a fresh English WordPress site with WooCommerce, the default Checkout block, guest checkout, working pretty permalinks, default tax settings and only the TRI gateway enabled. Activate the plugin before testing. Set WordPress and Site Address to `http://127.0.0.1:8119`. In the disposable wp-config.php define `WP_ENVIRONMENT_TYPE` as `'local'`, `TRI_DISPOSABLE_STORE` and `WP_HTTP_BLOCK_EXTERNAL` as boolean true. Use the same PHP configuration for HTTP and CLI.
2. Serve only the local WordPress directory on loopback, for example with `php -S 127.0.0.1:8119 -t /path/to/wordpress`. Make sure the server can process REST requests. The test only visits the local origin.
3. From a temporary copy of this directory with Node and Chromium installed, run the following. Set TRI_TEST_PHP if your PHP executable has a different name.

```sh
npm install --no-save --no-package-lock playwright-core@1.66.0
TRI_TEST_WP=/path/to/wordpress TRI_TEST_CHROMIUM=/path/to/chromium node tests/checkout.mjs
```

The browser must receive a single wallet link for 13.500000 TRI. Eight PHP workers then wait for a common start signal and contend for the five unused addresses. The test checks every order through WooCommerce. Six orders including the browser order must have unique invoices and remain on hold. Three must be pending without an invoice. None may be paid.

Next, two PHP processes retry the same new order, with one paused just before the unused-address query while the other consumes the final address. Both must succeed with a single immutable reservation. Three real MariaDB statement failures are then injected by redirecting one lookup, insert or post-insert read to an absent fixture table. Failed requests must not mark orders paid or create extra reservations. If an insert committed before its read failed, retry must recover the original quote even after the configured rate changes. Three further tests pause checkout after a committed reservation and before its readback. A second PHP process cancels the order, changes its total, or changes its payment method. Checkout must refuse the stale request, preserve the operator edit and keep the original reservation unpaid and unavailable for reuse. The gateway refreshes the order before writing its on-hold status; this narrows the race but is not a transaction lock against arbitrary WooCommerce writers. The fixture does not stop or restart the database service.

Tested with PHP 8.4, WordPress 7.2, WooCommerce 11.3.2, Chromium 158 and MariaDB 11.8.9. Discard the site and database after the run.

For FOSSBilling, use the [manual-payment template generator](fossbilling/README.md). It is separate from the WooCommerce plugin and does not automatically verify payments.

### Checkout worker crash recovery

After the browser suite, `tests/checkout-ci.sh` stops the local web server and
creates fresh WordPress tables for legacy order storage and cached HPOS.
For each backend, `tests/checkout-crash.mjs` kills a disposable PHP worker
before address selection, after the invoice insert commits with a spare
address, and after the insert consumes the last address. Each case checks
the persisted state from another process, retries the same order twice and
requires one unchanged, unpaid invoice. The last-address case tests direct
gateway retries while new checkouts are unavailable.

To run just these cases, use a separate fresh disposable store per backend
with the local settings above, no invoices, the plugin active and the desired
storage mode already enabled. Set TRI_TEST_WP to that store's root, then
run `node php/tests/checkout-crash.mjs legacy` or
`node php/tests/checkout-crash.mjs hpos` from the repository root.
