<?php
// CLI companion to checkout.mjs. Only for a disposable loopback store.
declare(strict_types=1);

use function Triangles\Merchant\invoice;

if (PHP_SAPI !== 'cli' || !getenv('TRI_TEST_WP')) {
    exit(1);
}
$_SERVER['HTTP_HOST'] = '127.0.0.1:8119';
$_SERVER['SERVER_NAME'] = '127.0.0.1';
$_SERVER['SERVER_PORT'] = '8119';
$_SERVER['REQUEST_URI'] = '/';
$_SERVER['REQUEST_METHOD'] = 'GET';
require getenv('TRI_TEST_WP') . '/wp-load.php';

function ensure_tri(bool $condition, string $message): void {
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

ensure_tri(defined('TRI_DISPOSABLE_STORE') && TRI_DISPOSABLE_STORE === true
    && defined('WP_HTTP_BLOCK_EXTERNAL') && WP_HTTP_BLOCK_EXTERNAL === true
    && home_url() === 'http://127.0.0.1:8119' && site_url() === home_url()
    && wp_get_environment_type() === 'local', 'Expected an isolated local test site');
add_filter('pre_wp_mail', '__return_true');

global $wpdb;
$table = $wpdb->prefix . 'tri_invoices';
$addresses = [
    'TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6', 'TBJZfB8YUHdo1iXSa1TRtoycL8rHAmiUPk',
    'TVV38ypCEuAZVcvbE3WFMgKcqdUxAzSnVr', 'TDrHzzu8pwHh1i4p2UwCFcQi3ktsBXpDDy',
    'TTnL9domAvoj5jbEdFdWegx3J9GpguXeKs', 'TSp4ApzLKoZ3SdHCHT6nTL6WP4Nhxdnpds',
];

switch ($argv[1]) {
    case 'prepare':
        ensure_tri((string)$wpdb->get_var("SELECT COUNT(*) FROM $table") === '0'
            && !$wpdb->last_error && !wc_get_orders(['limit'=>1]), 'Expected a fresh test database');
        $page = wc_get_page_id('checkout');
        ensure_tri($page > 0 && has_block('woocommerce/checkout', $page), 'Use the Checkout block');
        update_option('woocommerce_currency', 'USD');
        update_option('woocommerce_default_country', 'US:CA');
        update_option('woocommerce_enable_guest_checkout', 'yes');
        update_option('woocommerce_coming_soon', 'no');
        update_option('woocommerce_triangles_settings', [
            'enabled'=>'yes', 'currency'=>'USD', 'rate'=>'3', 'addresses'=>implode("\n", $addresses),
        ]);
        $product = new WC_Product_Simple();
        $product->set_name('TRI test product');
        $product->set_virtual(true);
        $product->set_regular_price('4.50');
        $product->set_status('publish');
        $product->save();
        echo json_encode([$product->get_id(), $page, $addresses[0]]);
        break;

    case 'orders':
        $rows = $wpdb->get_results("SELECT * FROM $table");
        ensure_tri(count($rows) === 1 && $rows[0]->address === $addresses[0]
            && $rows[0]->amount === '13.500000', 'Unexpected browser invoice');
        $buyer = wc_get_order($rows[0]->order_id);
        ensure_tri($buyer->has_status('on-hold') && !$buyer->is_paid(), 'Browser order must await payment');

        // A corrupt stored reservation must not produce a different payable
        // invoice or get reused. Restore only the disposable fixture row.
        $gateway = WC()->payment_gateways()->payment_gateways()['triangles'];
        foreach ([
            ['amount', '13.499999'],
            ['rate', 'not-a-rate'],
            ['address', substr($addresses[0], 0, -1) . '7'],
        ] as [$field, $value]) {
            $original = $rows[0]->$field;
            try {
                ensure_tri($wpdb->update($table, [$field => $value], ['order_id' => $buyer->get_id()]) === 1,
                    'Expected a changed fixture row');
                ensure_tri($gateway->process_payment($buyer->get_id())['result'] === 'failure',
                    'Corrupt reservation accepted');
                foreach ([false, true] as $plain) {
                    ob_start();
                    \Triangles\Merchant\instructions($buyer, $plain);
                    $message = ob_get_clean();
                    ensure_tri(str_contains($message, 'TRI invoice unavailable')
                        && !str_contains($message, $addresses[0]) && !str_contains($message, 'Triangles:')
                        && !str_contains($message, 'Send '), 'Corrupt payment instructions escaped');
                }
                ensure_tri(wc_get_order($buyer->get_id())->has_status('on-hold')
                    && !wc_get_order($buyer->get_id())->is_paid()
                    && (int)$wpdb->get_var("SELECT COUNT(*) FROM $table") === 1,
                    'Corrupt reservation must stay reserved and unpaid');
            } finally {
                ensure_tri($wpdb->update($table, [$field => $original], ['order_id' => $buyer->get_id()]) !== false,
                    'Could not restore fixture row');
            }
        }
        ensure_tri(\Triangles\Merchant\matches_order(invoice($buyer), $buyer), 'Restored row must be valid');
        $ids = [];
        for ($i = 0; $i < 8; $i++) {
            $order = wc_create_order();
            $order->set_payment_method('triangles');
            $order->set_total('4.50');
            $order->save();
            $ids[] = $order->get_id();
        }
        // WP options can contain serialized non-string values. In particular,
        // PHP would ordinarily coerce true to "1" when passing a rate to
        // Payments::quote, or throw a TypeError for an array. Neither is a
        // valid merchant-configured decimal. Do not allocate a new address.
        $settings = get_option('woocommerce_triangles_settings');
        foreach ([
            ['rate', true], ['rate', 1], ['rate', 1.5], ['rate', ['3']],
            ['rate', null], ['rate', 'not-a-rate'], ['rate', '0'],
            ['rate', '2222222.000001'], ['addresses', [$addresses[1]]],
            ['addresses', true],
        ] as [$field, $value]) {
            try {
                $malformed = $settings;
                $malformed[$field] = $value;
                ensure_tri(update_option('woocommerce_triangles_settings', $malformed),
                    'Expected changed stored gateway settings');
                $candidate = new \Triangles\Merchant\Gateway();
                ensure_tri(!$candidate->is_available(), 'Malformed settings offered checkout: ' . $field);
                ensure_tri($candidate->process_payment($ids[0])['result'] === 'failure',
                    'Malformed settings accepted payment request: ' . $field);
                $pending = wc_get_order($ids[0]);
                ensure_tri($pending->has_status('pending') && !$pending->is_paid() && !invoice($pending)
                    && (int)$wpdb->get_var("SELECT COUNT(*) FROM $table") === 1,
                    'Malformed settings consumed an address or changed order status');
                // The existing frozen invoice is still usable despite an
                // invalid *new* rate or pool; never reprice it on retry.
                ensure_tri($candidate->process_payment($buyer->get_id())['result'] === 'success'
                    && invoice($buyer)->amount === '13.500000'
                    && invoice($buyer)->address === $addresses[0],
                    'Malformed settings changed existing invoice');
            } finally {
                ensure_tri(update_option('woocommerce_triangles_settings', $settings),
                    'Could not restore gateway settings');
                wc_clear_notices();
            }
        }
        ensure_tri((new \Triangles\Merchant\Gateway())->is_available(), 'Restored settings must allow checkout');
        echo json_encode($ids);
        break;

    case 'worker':
        $gateway = WC()->payment_gateways()->payment_gateways()['triangles'];
        echo "ready\n";
        fflush(STDOUT);
        ensure_tri(fgets(STDIN) === "go\n", 'Worker cancelled');
        echo $gateway->process_payment((int)$argv[2])['result'];
        break;

    case 'verify':
        $results = json_decode($argv[2], true, 512, JSON_THROW_ON_ERROR);
        ensure_tri(count($results) === 8, 'Expected eight results');
        $used = [$addresses[0]];
        foreach ($results as $id => $result) {
            $order = wc_get_order($id);
            $row = invoice($order);
            ensure_tri(!$order->is_paid(), 'No test order may be paid');
            if ($result === 'success') {
                ensure_tri($order->has_status('on-hold') && $row && $row->amount === '13.500000',
                    'Missing reservation or incorrect amount');
                $used[] = $row->address;
            } else {
                ensure_tri($result === 'failure' && !$row && $order->has_status('pending'),
                    'Exhausted pool should leave the order pending without an invoice');
            }
        }
        sort($used);
        sort($addresses);
        ensure_tri($used === $addresses, 'Missing, duplicate or unexpected address');
        echo "Six unique reservations, three unassigned orders, no payment recorded.\n";
        echo "Three corrupt stored invoice rows rejected; original quote restored.\n";
        echo "Ten malformed gateway settings rejected; frozen invoice preserved.\n";
        break;

    default:
        throw new RuntimeException('Unknown fixture command');
}
