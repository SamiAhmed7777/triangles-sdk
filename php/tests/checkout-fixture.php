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
// Further public recovery-fixture addresses (python/test_triangles.py).
// Never use these publicly known test keys for a real payment.
$retry_address = 'TVYLJoWneynVd1KHepKdLD6CQuhpjtaV4x';
$fault_addresses = ['TJKQNNqegtVjBNhqsmoJ481f5CGJNC462N', 'TV6ZBK4wa7t33QJqAVfnRBpPbWvypqMDxp'];

function new_pending_tri_order(): int {
    $order = wc_create_order();
    $order->set_payment_method('triangles');
    $order->set_total('4.50');
    $order->save();
    return $order->get_id();
}

// Inject a real MariaDB statement error in exactly one reservation query.
// The missing table is never created; the disposable invoice table and
// database connection are left intact. No core or gateway test hook needed.
function reservation_fault(string $table, string $phase, int $id): string {
    global $wpdb;
    $missing = $table . '_fixture_missing';
    ensure_tri(!$wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($missing)))
        && !$wpdb->last_error, 'Expected absent fault table');
    $fired = false;
    $insert_seen = false;
    $filter = static function (string $sql) use ($table, $missing, $phase, &$fired, &$insert_seen): string {
        $read = str_starts_with($sql, "SELECT * FROM $table WHERE order_id = ");
        $write = str_starts_with($sql, "INSERT INTO `$table` ");
        $fail = !$fired && (($phase === 'lookup' && $read)
            || ($phase === 'insert' && $write) || ($phase === 'readback' && $read && $insert_seen));
        $insert_seen = $insert_seen || $write;
        if ($fail) {
            $fired = true;
            return str_replace($table, $missing, $sql);
        }
        return $sql;
    };
    $prior = $wpdb->suppress_errors(true);
    add_filter('query', $filter);
    try {
        $result = (new \Triangles\Merchant\Gateway())->process_payment($id)['result'];
        ensure_tri($fired, "Reservation fault was not exercised: $phase");
        return $result;
    } finally {
        remove_filter('query', $filter);
        $wpdb->suppress_errors($prior);
        wc_clear_notices();
    }
}

switch ($argv[1]) {
    case 'prepare-crash':
        $hpos = $argv[2] === 'hpos';
        $step = (int)$argv[3];
        ensure_tri(in_array($argv[2], ['legacy', 'hpos'], true)
            && \Automattic\WooCommerce\Utilities\OrderUtil::custom_orders_table_usage_is_enabled() === $hpos
            && (!$hpos || \Automattic\WooCommerce\Utilities\OrderUtil::custom_orders_table_datastore_cache_enabled())
            && in_array($step, [0, 1, 2], true)
            && (string)$wpdb->get_var("SELECT COUNT(*) FROM $table") === (string)$step
            && !$wpdb->last_error, 'Unexpected crash fixture storage or invoice count');
        // Keep a spare except when testing a crash that exhausts the pool.
        $pool = array_slice($addresses, 2 * $step, $step === 2 ? 1 : 2);
        update_option('woocommerce_currency', 'USD');
        update_option('woocommerce_triangles_settings', [
            'enabled'=>'yes', 'currency'=>'USD', 'rate'=>'3', 'addresses'=>implode("\n", $pool),
        ]);
        echo json_encode([new_pending_tri_order(), $pool[0]]);
        break;

    case 'crash-state':
        $order = wc_get_order((int)$argv[2]);
        ensure_tri($order && !$order->is_paid() && !$order->get_date_paid()
            && !$order->get_transaction_id(), 'Crash recovery must never record payment');
        $row = invoice($order);
        ensure_tri(!$wpdb->last_error && (!$row || \Triangles\Merchant\matches_order($row, $order)),
            'Unexpected invoice after crash or retry');
        $count = $wpdb->get_var("SELECT COUNT(*) FROM $table");
        ensure_tri(!$wpdb->last_error && $count !== null, 'Cannot count invoices');
        $gateway = WC()->payment_gateways()->payment_gateways()['triangles'];
        echo json_encode(['status'=>$order->get_status(), 'row'=>$row, 'count'=>(int)$count,
            'available'=>$gateway->is_available()], JSON_THROW_ON_ERROR);
        break;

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

    case 'prepare-retry':
        ensure_tri((int)$wpdb->get_var("SELECT COUNT(*) FROM $table") === 6 && !$wpdb->last_error,
            'Run the disposable checkout and distinct-order test first');
        $settings = get_option('woocommerce_triangles_settings');
        $settings['addresses'] = implode("\n", [...$addresses, $retry_address]);
        ensure_tri(update_option('woocommerce_triangles_settings', $settings), 'Add one unused fixture address');
        echo json_encode(new_pending_tri_order());
        break;

    case 'paused-worker':
        // Pause after the initial order lookup, just before the available
        // address SELECT. A second PHP process must finish the same order
        // and consume the final unused address before this process resumes.
        $gateway = WC()->payment_gateways()->payment_gateways()['triangles'];
        $paused = false;
        $pause = static function (string $sql) use ($table, &$paused): string {
            if (!$paused && str_starts_with($sql, "SELECT address FROM $table WHERE address IN (")) {
                $paused = true;
                echo "paused\n";
                fflush(STDOUT);
                ensure_tri(fgets(STDIN) === "resume\n", 'Paused worker cancelled');
            }
            return $sql;
        };
        add_filter('query', $pause);
        try {
            $result = $gateway->process_payment((int)$argv[2])['result'];
            ensure_tri($paused, 'Worker did not reach the unused-pool query');
            echo $result;
        } finally {
            remove_filter('query', $pause);
        }
        break;

    case 'pay':
        $gateway = WC()->payment_gateways()->payment_gateways()['triangles'];
        echo $gateway->process_payment((int)$argv[2])['result'];
        break;

    case 'verify-retry':
        $gateway = WC()->payment_gateways()->payment_gateways()['triangles'];
        $order = wc_get_order((int)$argv[2]);
        $row = invoice($order);
        ensure_tri($row && $row->address === $retry_address && $row->amount === '13.500000'
            && $order->has_status('on-hold') && !$order->is_paid()
            && (int)$wpdb->get_var("SELECT COUNT(*) FROM $table") === 7 && !$wpdb->last_error,
            'Same-order race must produce exactly one frozen unpaid reservation');
        ensure_tri($gateway->process_payment($order->get_id())['result'] === 'success',
            'A later retry must succeed with the exhausted pool');
        ensure_tri((array)invoice($order) === (array)$row
            && (int)$wpdb->get_var("SELECT COUNT(*) FROM $table") === 7 && !$wpdb->last_error,
            'Later retry must preserve the one reservation');
        echo "Same-order race and exhausted-pool retry preserved one unpaid reservation.\n";
        break;

    case 'database-faults':
        // Load the registered gateway class; construct fresh instances after
        // changing the stored settings within this process.
        WC()->payment_gateways()->payment_gateways();
        ensure_tri((int)$wpdb->get_var("SELECT COUNT(*) FROM $table") === 7 && !$wpdb->last_error,
            'Run the same-order fixture first');
        $settings = get_option('woocommerce_triangles_settings');
        $active = $settings;
        $active['addresses'] .= "\n" . $fault_addresses[0];
        ensure_tri(update_option('woocommerce_triangles_settings', $active), 'Add one fault fixture address');
        try {
            $id = new_pending_tri_order();
            foreach (['lookup', 'insert'] as $phase) {
                ensure_tri(reservation_fault($table, $phase, $id) === 'failure',
                    "Failed database $phase must refuse the payment request");
                $order = wc_get_order($id);
                ensure_tri($order->has_status('pending') && !$order->is_paid() && !invoice($order)
                    && (int)$wpdb->get_var("SELECT COUNT(*) FROM $table") === 7 && !$wpdb->last_error,
                    "Failed database $phase must not consume an address or change order status");
            }
            ensure_tri((new \Triangles\Merchant\Gateway())->process_payment($id)['result'] === 'success',
                'Retry after a rejected write');
            $order = wc_get_order($id);
            ensure_tri(invoice($order)->address === $fault_addresses[0]
                && invoice($order)->amount === '13.500000' && $order->has_status('on-hold') && !$order->is_paid()
                && (int)$wpdb->get_var("SELECT COUNT(*) FROM $table") === 8 && !$wpdb->last_error,
                'Retry must reserve the one available address exactly once');

            $active['addresses'] .= "\n" . $fault_addresses[1];
            ensure_tri(update_option('woocommerce_triangles_settings', $active), 'Add one readback fixture address');
            $id = new_pending_tri_order();
            ensure_tri(reservation_fault($table, 'readback', $id) === 'failure',
                'Failed post-insert read must refuse the payment request');
            $order = wc_get_order($id);
            $row = invoice($order);
            ensure_tri($row && $row->address === $fault_addresses[1] && $row->amount === '13.500000'
                && $order->has_status('pending') && !$order->is_paid()
                && (int)$wpdb->get_var("SELECT COUNT(*) FROM $table") === 9 && !$wpdb->last_error,
                'Committed address must remain reserved when its readback fails');
            $active['rate'] = '7';
            ensure_tri(update_option('woocommerce_triangles_settings', $active), 'Change rate before retry');
            ensure_tri((new \Triangles\Merchant\Gateway())->process_payment($id)['result'] === 'success',
                'Retry must recover the committed reservation even with no unused address');
            $order = wc_get_order($id);
            ensure_tri((array)invoice($order) === (array)$row && $order->has_status('on-hold') && !$order->is_paid()
                && (int)$wpdb->get_var("SELECT COUNT(*) FROM $table") === 9 && !$wpdb->last_error,
                'Retry must preserve the stored quote despite a changed rate');
            echo "Database lookup, insert and post-insert read failures recovered without extra reservations or payment.\n";
        } finally {
            ensure_tri(update_option('woocommerce_triangles_settings', $settings), 'Restore disposable settings');
        }
        break;


    case 'prepare-order-edit':
        // Only after the prior nine reservations in the disposable store.
        $step = (int)$argv[2];
        ensure_tri(in_array($step, [0, 1, 2], true)
            && (int)$wpdb->get_var("SELECT COUNT(*) FROM $table") === 9 + $step
            && !$wpdb->last_error, 'Unexpected order-edit fixture state');
        $extra = ['TH6JDJzrBK44kZgVB5wTDk3WhkB5Q8KdDJ',
                  'TSxn4FL88XjxWYMfVTDpKVpGoT8qGVgG2M', 'TE9ySHnuBE3z2sPAm3g7iGGkooLD6L7qiw'];
        $settings = get_option('woocommerce_triangles_settings');
        $settings['addresses'] = $extra[$step];
        $settings['rate'] = '3';
        ensure_tri(update_option('woocommerce_triangles_settings', $settings), 'Set one unused public fixture address');
        echo json_encode(new_pending_tri_order());
        break;

    case 'paused-readback':
        // The real INSERT commits before the first readback. Pause the
        // checkout process while another worker edits that synthetic order.
        $gateway = WC()->payment_gateways()->payment_gateways()['triangles'];
        $insert_seen = false;
        $paused = false;
        $pause = static function (string $sql) use ($table, &$insert_seen, &$paused): string {
            if (!$paused && $insert_seen && str_starts_with($sql, "SELECT * FROM $table WHERE order_id = ")) {
                $paused = true;
                echo "paused\n";
                fflush(STDOUT);
                ensure_tri(fgets(STDIN) === "resume\n", 'Paused checkout cancelled');
            }
            $insert_seen = $insert_seen || str_starts_with($sql, "INSERT INTO `$table` ");
            return $sql;
        };
        add_filter('query', $pause);
        try {
            $result = $gateway->process_payment((int)$argv[2])['result'];
            ensure_tri($paused, 'Checkout did not reach committed reservation readback');
            echo $result;
        } finally {
            remove_filter('query', $pause);
        }
        break;

    case 'edit-order':
        $order = wc_get_order((int)$argv[2]);
        $row = invoice($order);
        ensure_tri($order->has_status('pending') && !$order->is_paid() && $row
            && $row->amount === '13.500000' && !$wpdb->last_error, 'Expected committed pending reservation');
        switch ($argv[3]) {
            case 'cancel': ensure_tri($order->update_status('cancelled'), 'Cancel fixture order'); break;
            case 'total': $order->set_total('5.50'); $order->save(); break;
            case 'method': $order->set_payment_method('bacs'); $order->save(); break;
            default: throw new RuntimeException('Unknown fixture edit');
        }
        echo json_encode($row);
        break;

    case 'verify-order-edit':
        $order = wc_get_order((int)$argv[2]);
        $row = invoice($order);
        $old = json_decode($argv[4], true, 512, JSON_THROW_ON_ERROR);
        ensure_tri((array)$row === $old && !$order->is_paid() && !$wpdb->last_error
            && (int)$wpdb->get_var("SELECT COUNT(*) FROM $table") === (int)$argv[5],
            'Edited order must retain one immutable unpaid reservation');
        ensure_tri($order->has_status($argv[3] === 'cancel' ? 'cancelled' : 'pending')
            && $order->get_total('edit') === ($argv[3] === 'total' ? '5.50' : '4.50')
            && $order->get_payment_method() === ($argv[3] === 'method' ? 'bacs' : 'triangles'),
            'Checkout must not overwrite the concurrent order edit');
        ob_start();
        \Triangles\Merchant\instructions($order);
        $text = ob_get_clean();
        ensure_tri(!str_contains($text, 'Triangles:') && !str_contains($text, $row->address),
            'No payable instructions for the edited order');
        echo "Concurrent " . $argv[3] . " edit preserved; frozen reservation remains unpaid.\n";
        break;

    default:
        throw new RuntimeException('Unknown fixture command');
}
