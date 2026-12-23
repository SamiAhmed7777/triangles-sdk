<?php
declare(strict_types=1);

// Offline regression: execute the real plugin helpers with minimal WP stubs,
// not a WordPress or database implementation. The Checkout Blocks CI job
// separately exercises persisted rows in disposable MariaDB.
define('ABSPATH', __DIR__);
function register_activation_hook($file, $callback) {}
function add_action($hook, $callback, $priority = 10, $accepted = 1) {
    $GLOBALS['tri_hooks'][$hook][] = $callback;
}
function add_filter($hook, $callback) {}
function esc_html($text) { return htmlspecialchars($text, ENT_QUOTES, 'UTF-8'); }
function esc_attr($text) { return esc_html($text); }

require_once __DIR__ . '/../triangles-pay/triangles-pay.php';

use function Triangles\Merchant\matches_order;
use function Triangles\Merchant\instructions;

function check_integrity(bool $condition, string $message): void {
    if (!$condition) throw new RuntimeException($message);
}

$order = new class {
    public function get_id() { return 1; }
    public function get_currency() { return 'USD'; }
    public function get_total($context) { return '4.50'; }
    public function get_payment_method() { return 'triangles'; }
    public function has_status($status) { return $status === 'on-hold'; }
};
$wpdb = new class {
    public $prefix = 'fixture_';
    public $row;
    public function prepare($query, $id) { return $query; }
    public function get_row($query) { return $this->row; }
};

$row = (object)[
    'order_id' => '1',
    'address' => 'TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6',
    'currency' => 'USD',
    'total' => '4.50',
    'rate' => '3',
    'amount' => '13.500000',
];
$render = static function ($plain) use ($order) {
    ob_start();
    try {
        instructions($order, $plain);
        return ob_get_contents();
    } finally {
        ob_end_clean();
    }
};

$render_admin = static function () use ($order) {
    ob_start();
    try {
        foreach ($GLOBALS['tri_hooks']['woocommerce_admin_order_data_after_billing_address'] as $callback) {
            $callback($order);
        }
        return ob_get_contents();
    } finally {
        ob_end_clean();
    }
};

$wpdb->row = $row;
check_integrity(matches_order($row, $order), 'Valid frozen invoice');
check_integrity(str_contains($render(false), 'Triangles:' . $row->address . '?amount=13.500000'), 'Valid HTML link');
check_integrity(str_contains($render(true), $row->address), 'Valid plaintext');
check_integrity(str_contains($render_admin(), $row->address), 'Valid historical admin invoice');
foreach ([
    ['amount', '13.499999'],
    ['amount', '13.5'],
    ['amount', '0'],
    ['amount', '1e1'],
    ['amount', '2222222.000001'],
    ['rate', '2'],
    ['rate', 'not-a-rate'],
    ['rate', '0'],
    ['address', substr($row->address, 0, -1) . '7'],
    ['address', '1BoatSLRHtKNngkdXEeobR76b53LETtpyT'],
    ['currency', 'CAD'],
    ['total', '4.51'],
    ['total', null],
    ['amount', null],
    ['address', null],
] as [$field, $value]) {
    $corrupt = clone $row;
    $corrupt->$field = $value;
    $wpdb->row = $corrupt;
    check_integrity(!matches_order($corrupt, $order), 'Rejected corrupt ' . $field);
    foreach ([false, true] as $plain) {
        $text = $render($plain);
        check_integrity(str_contains($text, 'TRI invoice unavailable'), 'Unavailable message');
        check_integrity(!str_contains($text, $row->address) && !str_contains($text, 'Triangles:')
            && !str_contains($text, 'Send '), 'No payable instructions for ' . $field);
    }
    // The admin may view a valid historical invoice after an order currency
    // change; genuinely invalid stored quotes must not render there either.
    if ($field !== 'currency') {
        $admin = $render_admin();
        check_integrity(str_contains($admin, 'TRI invoice record invalid')
            && !str_contains($admin, $row->address) && !str_contains($admin, 'Check '),
            'Invalid admin invoice for ' . $field);
    }
}

$wpdb->row = null;
check_integrity(!matches_order(null, $order), 'Absent invoice rejected');
check_integrity(str_contains($render(false), 'TRI invoice unavailable'), 'Absent invoice notice');
$wpdb->row = $row;
check_integrity(matches_order($row, $order), 'Original valid row still accepted');
echo "Invoice integrity checks passed (15 corrupt or mismatched row cases).\n";
