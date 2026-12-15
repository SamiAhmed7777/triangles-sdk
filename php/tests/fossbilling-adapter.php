<?php
declare(strict_types=1);

namespace Pimple { class Container extends \ArrayObject {} }
namespace Box\Mod\Invoice\Entity { class Invoice {} }
namespace FOSSBilling\Core\Api { class Proxy {} }
namespace {
    use Box\Mod\Invoice\ServicePayGateway;
    use Twig\Environment;
    use Twig\Extension\SandboxExtension;
    use Twig\Loader\ArrayLoader;
    use Twig\Sandbox\SecurityPolicy;

    require getenv('TRI_TWIG_AUTOLOAD');
    $src = getenv('FOSSBILLING_ROOT') . '/src';
    require $src . '/core/Container/InjectionAwareInterface.php';
    require $src . '/modules/Invoice/ServicePayGateway.php';
    require $argv[1] . '/Triangles.php';
    if (!ServicePayGateway::isManualApprovalGateway('Triangles')
        || Payment_Adapter_Triangles::getConfig()['supports_subscriptions']
        || method_exists(Payment_Adapter_Triangles::class, 'processTransaction')) {
        throw new RuntimeException('Expected an offline-only gateway');
    }
    $host = new class {
        public string $status = 'unpaid';
        public function getRepository($class) { return $this; }
        public function find($id) { return new Box\Mod\Invoice\Entity\Invoice(); }
        public function toApiArray($model, $deep) {
            return ['id'=>42,'status'=>$this->status,'total'=>4.5,'currency'=>'USD'];
        }
        public function renderAdapterTplString($template, $vars) {
            $twig = new Environment(new ArrayLoader(['invoice'=>$template]), ['strict_variables'=>true]);
            $twig->addExtension(new SandboxExtension(new SecurityPolicy(['if'], [], [], [], []), true));
            return $twig->render('invoice', $vars);
        }
    };
    $di = new Pimple\Container(['em'=>$host, 'mod_service'=>fn($name)=>$host]);
    $address = 'TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6';
    $row = ['invoice_id'=>42, 'currency'=>'USD', 'total'=>'4.50', 'rate'=>'3', 'address'=>$address];
    $json = json_encode([$row]);
    foreach ([[$json,'unpaid',false,true], [$json,'paid',false,false], [$json,'unpaid',true,false],
        ['{','unpaid',false,false], [json_encode([$row,$row]),'unpaid',false,false],
        [str_repeat(' ',262145),'unpaid',false,false]] as [$raw,$status,$subscription,$show]) {
        $host->status = $status;
        $adapter = new Payment_Adapter_Triangles(['quotes'=>$raw,'single'=>'discard me']);
        $adapter->setDi($di);
        $html = $adapter->getHtml(new FOSSBilling\Core\Api\Proxy(), 42, $subscription);
        if (str_contains($html, $address) !== $show || str_contains($html, '13.500000 TRI') !== $show
            || str_contains($html, 'discard me')) {
            throw new RuntimeException('Unexpected gateway output');
        }
    }
    echo "FOSSBilling package and manual gateway checks passed\n";
}
