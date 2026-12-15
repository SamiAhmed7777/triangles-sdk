<?php
declare(strict_types=1);

$autoload = getenv('TRI_TWIG_AUTOLOAD');
if (!$autoload || !is_file($autoload)) {
    throw new RuntimeException('Set TRI_TWIG_AUTOLOAD to a Twig 3 autoloader.');
}
require_once $autoload;
require_once __DIR__ . '/../fossbilling/Instructions.php';

use Triangles\Merchant\FOSSBilling\Instructions;
use Twig\Environment;
use Twig\Extension\SandboxExtension;
use Twig\Loader\ArrayLoader;
use Twig\Sandbox\SecurityPolicy;

$one = ['invoice_id' => 42, 'currency' => 'USD', 'total' => '4.50', 'rate' => '3',
    'address' => 'TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6'];
$two = ['invoice_id' => 43, 'currency' => 'USD', 'total' => '0.01', 'rate' => '0.000001',
    'address' => 'TDrHzzu8pwHh1i4p2UwCFcQi3ktsBXpDDy'];
$twig = new Environment(new ArrayLoader(['invoice' => Instructions::template([$one, $two])]),
    ['strict_variables' => true, 'autoescape' => 'html']);
// Use no filters/functions/methods and only tags used by the generated
// template. FOSSBilling's AdapterPolicy permits if statements.
$twig->addExtension(new SandboxExtension(new SecurityPolicy(['if'], [], [], [], []), true));

$invoice = ['id' => 42, 'currency' => 'USD', 'total' => 4.50, 'status' => 'unpaid'];
$view = $twig->render('invoice', ['invoice' => $invoice]);
if (!str_contains($view, $one['address']) || !str_contains($view, '13.500000 TRI')
    || str_contains($view, $two['address'])) {
    throw new RuntimeException('Incorrect matching invoice instructions');
}
$second = $twig->render('invoice', ['invoice' => array_replace($invoice, ['id' => 43, 'total' => 0.01])]);
if (!str_contains($second, $two['address']) || !str_contains($second, '0.000001 TRI')
    || str_contains($second, $one['address'])) {
    throw new RuntimeException('Incorrect second invoice instructions');
}

$tests = [[], ['invoice' => []]];
foreach ([['id' => 999], ['currency' => 'EUR'], ['total' => 4.51], ['status' => 'paid'],
           ['status' => 'canceled'], ['status' => 'refunded'], ['total' => null],
           ['id' => true], ['id' => '42'], ['total' => true], ['total' => '4.50'],
           ['currency' => true], ['status' => true]] as $change) {
    $tests[] = ['invoice' => array_replace($invoice, $change)];
}
foreach ($tests as $context) {
    $output = $twig->render('invoice', $context);
    if (str_contains($output, $one['address']) || str_contains($output, $two['address'])
        || !str_contains($output, 'instructions are unavailable')) {
        throw new RuntimeException('Instructions unexpectedly exposed for a nonmatching invoice');
    }
}
$whole = array_replace($one, ['total' => '4.00']);
$wholeView = new Environment(new ArrayLoader(['invoice' => Instructions::template([$whole])]),
    ['strict_variables' => true]);
$wholeView->addExtension(new SandboxExtension(new SecurityPolicy(['if'], [], [], [], []), true));
foreach ([4, 4.0] as $total) {
    $html = $wholeView->render('invoice', ['invoice' => array_replace($invoice, ['total' => $total])]);
    if (!str_contains($html, '12.000000 TRI')) {
        throw new RuntimeException('Whole-dollar invoice total rejected');
    }
}
echo "FOSSBilling sandboxed Twig rendering tests passed (" . Environment::VERSION . ")\n";
