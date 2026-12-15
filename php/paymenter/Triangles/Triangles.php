<?php
declare(strict_types=1);

namespace Paymenter\Extensions\Gateways\Triangles;

use App\Attributes\ExtensionMeta;
use App\Classes\Extension\Gateway;
use App\Models\Invoice;
use Triangles\Merchant\Payments;

require_once __DIR__ . '/Payments.php';

#[ExtensionMeta(
    name: 'Triangles (manual)',
    description: 'Display merchant-approved TRI quotes for pending USD invoices.',
    version: '0.1.0',
    author: 'Cryptographic Triangles',
    url: 'https://github.com/SamiAhmed7777/triangles-sdk',
)]
final class Triangles extends Gateway
{
    public function canUseGateway($total, $currency, $type, $items = []): bool
    {
        return $type === 'invoice' && $currency === 'USD' && self::balance($total) !== null;
    }

    // Paymenter computes remaining as integer cents divided by 100.0.
    private static function balance(mixed $value): ?string
    {
        if ((!is_float($value) && !is_int($value)) || !is_finite($value)
            || $value <= 0 || $value >= 10000000000) {
            return null;
        }
        $formatted = number_format($value, 2, '.', '');
        return (float) $formatted === (float) $value ? $formatted : null;
    }

    public function pay(Invoice $invoice, $total)
    {
        $quote = null;
        $balance = self::balance($total);
        if ($invoice->status === Invoice::STATUS_PENDING && $invoice->currency_code === 'USD'
            && $balance !== null && self::balance($invoice->remaining) === $balance) {
            $quote = self::lookup($invoice, $balance);
        }
        return view()->file(__DIR__ . '/instructions.php', ['triQuote' => $quote]);
    }

    private static function lookup(Invoice $invoice, string $balance): ?array
    {
        $file = storage_path('app/private/triangles-quotes.json');
        $raw = is_file($file) ? @file_get_contents($file, false, null, 0, 131073) : false;
        if ($raw === false || strlen($raw) > 131072) {
            return null;
        }
        $rows = json_decode($raw, false, 4);
        if (!is_array($rows) || count($rows) > 250) {
            return null;
        }
        $ids = $addresses = [];
        $match = null;
        foreach ($rows as $row) {
            if (!is_object($row) || count((array) $row) !== 6
                || !isset($row->invoice_id, $row->user_id, $row->currency, $row->remaining, $row->rate, $row->address)
                || !is_int($row->invoice_id) || $row->invoice_id < 1 || isset($ids[$row->invoice_id])
                || !is_int($row->user_id) || $row->user_id < 1 || $row->currency !== 'USD'
                || !is_string($row->remaining) || !preg_match('/\A(?:0|[1-9][0-9]{0,9})\.[0-9]{2}\z/', $row->remaining)
                || !is_string($row->rate) || !is_string($row->address)
                || !Payments::validAddress($row->address) || isset($addresses[$row->address])) {
                return null;
            }
            try {
                $amount = Payments::quote($row->remaining, $row->rate);
            } catch (\InvalidArgumentException) {
                return null;
            }
            $ids[$row->invoice_id] = $addresses[$row->address] = true;
            if ($row->invoice_id === $invoice->id && $row->user_id === $invoice->user_id
                && $row->remaining === $balance) {
                $match = ['amount' => $amount, 'address' => $row->address];
            }
        }
        return $match;
    }
}
