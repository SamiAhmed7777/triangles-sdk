<?php
declare(strict_types=1);

namespace Triangles\Merchant\FOSSBilling;

require_once __DIR__ . '/../triangles-pay/Payments.php';

use InvalidArgumentException;
use Triangles\Merchant\Payments;

/**
 * Generate instructions for FOSSBilling's built-in Custom payment gateway.
 * An administrator must allocate and record unique addresses externally.
 * This does not create invoices, receive callbacks or mark payments as paid.
 */
final class Instructions {
    private const FALLBACK = '<p>TRI payment instructions are unavailable. Please contact the merchant before sending any payment.</p>';

    /**
     * Each row is an admin-reviewed immutable quote: invoice_id, currency,
     * total (decimal USD), rate (TRI per USD), and unique receiving address.
     * Quotes are deliberately limited to USD with two decimal places.
     */
    public static function template(array $rows): string {
        if (!array_is_list($rows) || count($rows) > 250) {
            throw new InvalidArgumentException('Expected a list of at most 250 invoice quotes.');
        }
        if (!$rows) {
            return self::FALLBACK . "\n";
        }

        $ids = [];
        $addresses = [];
        $branches = [];
        foreach ($rows as $row) {
            if (!is_array($row) || count($row) !== 5 || !isset(
                $row['invoice_id'], $row['currency'], $row['total'], $row['rate'], $row['address']
            )) {
                throw new InvalidArgumentException('Expected invoice_id, currency, total, rate and address.');
            }
            $id = $row['invoice_id'];
            $total = $row['total'];
            $address = $row['address'];
            if (!is_int($id) || $id < 1 || $id > 2147483647 || isset($ids[$id])) {
                throw new InvalidArgumentException('Invoice IDs must be distinct positive integers.');
            }
            if ($row['currency'] !== 'USD' || !is_string($total)
                || !preg_match('/\A(?:0|[1-9][0-9]{0,9})\.[0-9]{2}\z/', $total)
                || !is_string($row['rate'])) {
                throw new InvalidArgumentException('Use USD, a two-decimal total string, and a decimal rate string.');
            }
            if (!is_string($address) || !Payments::validAddress($address) || isset($addresses[$address])) {
                throw new InvalidArgumentException('Use a distinct valid TRI receiving address per invoice.');
            }
            $amount = Payments::quote($total, $row['rate']);
            $ids[$id] = true;
            $addresses[$address] = true;

            // Only previously validated integer and decimal literals are used
            // in Twig expressions. Address and amount contain no markup.
            // Strict type/value comparisons intentionally fail closed for
            // changed totals, including an upstream floating-point mismatch.
            $totalCondition = "invoice.total is same as($total)";
            if (str_ends_with($total, '.00')) {
                $whole = substr($total, 0, -3);
                $totalCondition = "($totalCondition or invoice.total is same as($whole))";
            }
            $condition = "invoice.id is same as($id) and invoice.currency is same as('USD') and $totalCondition";
            $body = "<p>Pay $amount TRI to this receiving address:</p>\n"
                . "<p>$address</p>\n"
                . '<p>Use the exact amount. Your invoice stays unpaid until the merchant manually verifies the payment.</p>';
            $branches[] = [$condition, $body];
        }

        // The sandbox receives an invoice array. Avoid rendering for a
        // missing, paid, canceled, refunded or otherwise nonmatching invoice.
        $out = "{% if invoice is defined and invoice.id is defined and invoice.currency is defined and invoice.total is defined and invoice.status is defined and invoice.status is same as('unpaid') %}\n";
        foreach ($branches as $index => [$condition, $body]) {
            $out .= '{% ' . ($index === 0 ? 'if' : 'elseif') . " $condition %}\n$body\n";
        }
        $out .= "{% else %}\n" . self::FALLBACK . "\n{% endif %}\n";
        return $out . "{% else %}\n" . self::FALLBACK . "\n{% endif %}\n";
    }
}
