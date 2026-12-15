<?php
declare(strict_types=1);

namespace App\Models {
    final class Invoice {
        public const STATUS_PENDING = 'pending';
        public $id = 27, $user_id = 8, $status = 'pending', $currency_code = 'USD', $remaining = 4.50;
    }
}

namespace {
    use App\Helpers\ExtensionHelper;
    use App\Models\Invoice;

    function storage_path($path) { return getenv('TRI_STAGE') . '/' . $path; }
    function view() {
        return new class {
            public function file($path, $data) {
                extract($data);
                ob_start();
                require $path;
                return (object) ['html' => ob_get_clean()];
            }
        };
    }
    function check($ok, $name) {
        if (!$ok) { throw new RuntimeException($name); }
    }

    foreach (['Attributes/ExtensionMeta', 'Classes/Extension/Extension', 'Classes/Extension/Gateway', 'Helpers/ExtensionHelper'] as $class) {
        require getenv('PAYMENTER_ROOT') . '/app/' . $class . '.php';
    }
    require storage_path('Triangles/Triangles.php');
    $gateway = ExtensionHelper::getExtension('gateway', 'Triangles');
    $meta = (new ReflectionClass($gateway))->getAttributes()[0]->newInstance();
    check($meta->name === 'Triangles (manual)', 'extension metadata');
    check(!$gateway->supportsRefunds() && !$gateway->supportsBillingAgreements(), 'manual only');
    check($gateway->canUseGateway(4.5, 'USD', 'invoice'), 'USD invoice');
    check(!$gateway->canUseGateway(4.5, 'USD', 'cart') && !$gateway->canUseGateway(4.5, 'EUR', 'invoice'), 'scope');
    $invoice = new Invoice();
    $file = storage_path('app/private/triangles-quotes.json');
    $address = 'TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6';
    $other = 'TBJZfB8YUHdo1iXSa1TRtoycL8rHAmiUPk';
    $row = ['invoice_id'=>27, 'user_id'=>8, 'currency'=>'USD', 'remaining'=>'4.50', 'rate'=>'3', 'address'=>$address];
    $second = array_replace($row, ['invoice_id'=>28, 'address'=>$other]);
    $render = fn() => ExtensionHelper::pay((object)['extension'=>'Triangles','settings'=>[]], $invoice)->html;
    $blocked = function ($html) use ($address, $other) {
        check(str_contains($html, 'unavailable') && !str_contains($html, $address) && !str_contains($html, $other), 'expected no payment details');
    };
    $blocked($render());
    file_put_contents($file, json_encode([$row, $second]));
    $html = $render();
    check(str_contains($html, '13.500000 TRI') && str_contains($html, $address) && !str_contains($html, $other), 'matched invoice');
    check($render() === $html && $invoice->status === 'pending', 'repeat render');
    $blocked($gateway->pay($invoice, 4.49)->html);
    foreach (['id'=>[29,'27'], 'user_id'=>[9], 'status'=>['paid','draft','cancelled'], 'currency_code'=>['EUR'],
        'remaining'=>[4.49,4.501,0,-1,INF,NAN,'4.50',null]] as $field=>$values) {
        $original = $invoice->$field;
        foreach ($values as $value) {
            $invoice->$field = $value;
            $blocked($render());
        }
        $invoice->$field = $original;
    }
    foreach (['{', '{}', str_repeat(' ',131073), json_encode([$row, $row]),
        json_encode([$row, array_replace($second,['address'=>$address])]),
        json_encode([$row, array_replace($second,['invoice_id'=>27])])] as $bad) {
        file_put_contents($file, $bad);
        $blocked($render());
    }
    foreach (['rate'=>'0','address'=>'<invalid>', 'remaining'=>4.5, 'currency'=>'CAD', 'user_id'=>'8', 'extra'=>'bad'] as $field=>$bad) {
        file_put_contents($file, json_encode([array_replace($row, [$field=>$bad])]));
        $blocked($render());
    }
    echo "Paymenter gateway contract and synthetic invoice checks passed\n";
}
