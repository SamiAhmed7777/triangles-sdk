<?php
namespace Triangles\Merchant;

defined('ABSPATH') || exit;

final class Gateway extends \WC_Payment_Gateway {
    public function __construct() {
        $this->id = 'triangles';
        $this->method_title = $this->title = 'Triangles (TRI)';
        $this->method_description = 'Manual verification. Use a dedicated pool of fresh public addresses. Each order permanently consumes one.';
        $this->description = 'Pay in TRI after placing your order. The store verifies payment manually.';
        $this->supports = ['products'];
        $this->form_fields = [
            'enabled' => ['title' => 'Enable TRI payments', 'type' => 'checkbox', 'default' => 'no'],
            'currency' => ['title' => 'Store currency code', 'type' => 'text', 'default' => get_option('woocommerce_currency')],
            'rate' => ['title' => 'TRI per unit of store currency', 'type' => 'text',
                'description' => 'Set and maintain this rate manually. Up to six decimal places. Existing invoices keep their rate.'],
            'addresses' => ['title' => 'Unused TRI receiving addresses', 'type' => 'textarea',
                'description' => 'One new mainnet public address per line. Never enter a seed or private key. Never share the pool with another store.'],
        ];
        $this->init_settings();
        $this->enabled = $this->get_option('enabled', 'no');
        add_action('woocommerce_update_options_payment_gateways_' . $this->id, [$this, 'process_admin_options']);
    }

    public function validate_addresses_field($key, $value) {
        $addresses = array_unique(preg_split('/\s+/', trim((string)$value), -1, PREG_SPLIT_NO_EMPTY));
        foreach ($addresses as $address) {
            if (!Payments::validAddress($address)) {
                throw new \Exception('Address list rejected. Use only valid mainnet TRI receiving addresses.');
            }
        }
        return implode("\n", $addresses);
    }

    public function validate_rate_field($key, $value) {
        $value = trim((string)$value);
        if ($value !== '') {
            Payments::quote('1', $value);
        }
        return $value;
    }

    private function configured_rate(): string {
        $rate = $this->get_option('rate');
        // Stored option values are not necessarily strings (e.g. a corrupt
        // serialized option). Never let weak PHP coercion choose a price.
        if (!is_string($rate)) {
            throw new \InvalidArgumentException('Invalid stored TRI rate.');
        }
        Payments::quote('1', $rate);
        return $rate;
    }

    private function unused(): array {
        global $wpdb;
        $addresses = $this->get_option('addresses');
        if (!is_string($addresses)) {
            throw new \InvalidArgumentException('Invalid stored TRI address pool.');
        }
        $pool = explode("\n", $this->validate_addresses_field('addresses', $addresses));
        if (!$pool[0]) {
            return [];
        }
        $available = [];
        foreach (array_chunk($pool, 100) as $chunk) {
            $slots = implode(',', array_fill(0, count($chunk), '%s'));
            $used = $wpdb->get_col($wpdb->prepare(
                "SELECT address FROM {$wpdb->prefix}tri_invoices WHERE address IN ($slots)", $chunk
            ));
            if ($wpdb->last_error) {
                throw new \RuntimeException('Invoice table unavailable.');
            }
            $available = array_merge($available, array_diff($chunk, $used));
        }
        return $available;
    }

    public function is_available() {
        if (!parent::is_available() || $this->get_option('currency') !== get_woocommerce_currency()) {
            return false;
        }
        try {
            $this->configured_rate();
            return (bool)$this->unused();
        } catch (\Exception $error) {
            return false;
        }
    }

    public function payment_fields() {
        parent::payment_fields();
        echo '<p>' . esc_html($this->get_option('rate') . ' TRI per ' . $this->get_option('currency')) . '</p>';
    }

    private function read_reservation($order) {
        global $wpdb;
        $row = invoice($order);
        if ($wpdb->last_error) {
            // Unknown is not absent. Do not allocate after a failed read,
            // especially if a previous insert may already have committed.
            throw new \RuntimeException('Invoice table unavailable.');
        }
        return $row;
    }

    private function reserve($order) {
        global $wpdb;
        $row = $this->read_reservation($order);
        if ($row) {
            return $row;
        }
        $total = (string)$order->get_total('edit');
        $rate = $this->configured_rate();
        $amount = Payments::quote($total, $rate);
        foreach ($this->unused() as $address) {
            // Unique address and order indexes arbitrate simultaneous checkouts.
            // Never replace or recycle an existing reservation.
            $prior = $wpdb->suppress_errors();
            try {
                $wpdb->insert($wpdb->prefix . 'tri_invoices', [
                    'order_id' => $order->get_id(), 'address' => $address,
                    'currency' => $order->get_currency(), 'total' => $total,
                    'rate' => $rate, 'amount' => $amount,
                ]);
            } finally {
                $wpdb->suppress_errors($prior);
            }
            $row = $this->read_reservation($order);
            if ($row) {
                return $row;
            }
        }
        // Another request for this order may have reserved the last address
        // between our initial lookup and the unused-pool query. Recover that
        // immutable reservation even when the pool now appears empty.
        return $this->read_reservation($order);
    }

    private function eligible($order): bool {
        return $order && $this->enabled === 'yes' && $order->get_payment_method() === $this->id
            && $order->has_status(['pending', 'failed', 'on-hold'])
            && $order->get_currency() === $this->get_option('currency');
    }

    private function fresh_order($order): \WC_Order {
        $id = $order->get_id();
        // Bypass the WooCommerce object factory's request-local order cache.
        // Legacy posts and HPOS data stores also cache their raw order data.
        // Invalidate only this order, never the site's whole object cache.
        wp_cache_delete($id, 'posts');
        wp_cache_delete($id, 'post_meta');
        $store = $order->get_data_store();
        if (method_exists($store, 'has_callable') && $store->has_callable('clear_cached_data')) {
            $store->clear_cached_data([$id]);
        }
        return new \WC_Order($id);
    }

    public function process_payment($order_id) {
        $order = wc_get_order($order_id);
        try {
            if (!$this->eligible($order)) {
                throw new \RuntimeException('Cannot invoice order.');
            }
            $row = $this->reserve($order);
            // An operator may cancel/edit an order while the reservation
            // query waits. Never intentionally overwrite such an observed
            // edit or reprice/recycle the committed invoice. This is a fresh
            // recheck, not a transaction lock on all WooCommerce writers.
            $order = $this->fresh_order($order);
            if (!$this->eligible($order) || !matches_order($row, $order)) {
                throw new \RuntimeException('Cannot invoice order.');
            }
            if (!$order->has_status('on-hold') && !$order->update_status('on-hold', 'Awaiting manual TRI verification.')) {
                throw new \RuntimeException('Cannot hold order.');
            }
        } catch (\Exception $error) {
            wc_add_notice('TRI payment unavailable. Do not send funds. Contact the store or choose another method.', 'error');
            return ['result' => 'failure'];
        }
        if (WC()->cart && $order->has_cart_hash(WC()->cart->get_cart_hash())) {
            WC()->cart->empty_cart();
        }
        return ['result' => 'success', 'redirect' => $this->get_return_url($order)];
    }
}
