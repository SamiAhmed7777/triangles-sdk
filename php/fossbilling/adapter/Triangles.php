<?php
declare(strict_types=1);

require_once __DIR__ . '/../Custom.php';
require_once __DIR__ . '/lib/fossbilling/Instructions.php';

use Triangles\Merchant\FOSSBilling\Instructions;

/** Delegate rendering and explicit admin approval to the host's offline adapter. */
final class Payment_Adapter_Triangles extends Payment_Adapter_Custom
{
    public function __construct($config)
    {
        if (!is_callable([Payment_Adapter_Custom::class, 'requiresManualApproval'])
            || !Payment_Adapter_Custom::requiresManualApproval()
            || !is_callable([Box\Mod\Invoice\ServicePayGateway::class, 'isManualApprovalGateway'])
            || !Box\Mod\Invoice\ServicePayGateway::isManualApprovalGateway('Triangles')
            || method_exists(Payment_Adapter_Custom::class, 'processTransaction')) {
            throw new RuntimeException('TRI requires FOSSBilling manual approval support.');
        }
        $raw = $config['quotes'] ?? '';
        $template = Instructions::template([]);
        if (is_string($raw) && strlen($raw) <= 262144) {
            try {
                $rows = json_decode($raw, true, 8, JSON_THROW_ON_ERROR);
                if (is_array($rows) && str_starts_with(ltrim($raw), '[')) {
                    $template = Instructions::template($rows);
                }
            } catch (JsonException | InvalidArgumentException) {
                // Invalid configuration must never show a partial quote list.
            }
        }
        parent::__construct(['single' => $template, 'recurrent' => Instructions::template([])]);
    }

    public static function getConfig(): array
    {
        return [
            'can_load_in_iframe' => true,
            'supports_one_time_payments' => true,
            'supports_subscriptions' => false,
            'description' => 'TRI instructions for unpaid USD invoices. Manually verify every payment.',
            'form' => [
                'quotes' => ['textarea', ['label' => 'Reviewed invoice quotes (JSON array, public receiving addresses only)']],
            ],
        ];
    }
}
