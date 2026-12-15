<?php
declare(strict_types=1);

require_once __DIR__ . '/../fossbilling/Instructions.php';

use Triangles\Merchant\FOSSBilling\Instructions;

function check(bool $result): void {
    if (!$result) {
        throw new RuntimeException('FOSSBilling instruction check failed');
    }
}
function rejects(array $rows): void {
    try {
        Instructions::template($rows);
    } catch (InvalidArgumentException $e) {
        return;
    }
    throw new RuntimeException('Invalid instruction input was accepted');
}

$one = ['invoice_id' => 42, 'currency' => 'USD', 'total' => '4.50', 'rate' => '3',
    'address' => 'TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6'];
$two = ['invoice_id' => 43, 'currency' => 'USD', 'total' => '0.01', 'rate' => '0.000001',
    'address' => 'TDrHzzu8pwHh1i4p2UwCFcQi3ktsBXpDDy'];
$template = Instructions::template([$one, $two]);
check(str_contains($template, '13.500000 TRI'));
check(str_contains($template, '0.000001 TRI'));
check(str_contains($template, "invoice.status is same as('unpaid')"));
check(!str_contains(Instructions::template([]), 'receiving address:'));
rejects([$one, $one]);
rejects([$one, array_replace($two, ['address' => $one['address']])]);
foreach ([
    ['invoice_id' => '42'], ['invoice_id' => 0], ['total' => 4.50],
    ['total' => '4.5'], ['total' => '0.00'], ['total' => '01.00'],
    ['total' => '4.50 %}'], ['currency' => 'EUR'], ['rate' => 3],
    ['rate' => '0'], ['address' => 'invalid'], ['unknown' => 'value'],
] as $invalid) {
    rejects([array_replace($one, $invalid)]);
}
echo "FOSSBilling instruction generator tests passed\n";
