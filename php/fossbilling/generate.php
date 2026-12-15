<?php
declare(strict_types=1);

require_once __DIR__ . '/Instructions.php';

use Triangles\Merchant\FOSSBilling\Instructions;

// Read only a caller-supplied quote list from standard input and write the
// template to standard output. Never connect to a site or wallet.
try {
    $raw = stream_get_contents(STDIN, 262145);
    if ($raw === false || strlen($raw) > 262144) {
        throw new InvalidArgumentException('Input exceeds 256 KiB.');
    }
    $rows = json_decode($raw, true, 32, JSON_THROW_ON_ERROR);
    if (!is_array($rows)) {
        throw new InvalidArgumentException('Expected a JSON list.');
    }
    echo Instructions::template($rows);
} catch (Throwable $e) {
    // Do not log invoice data or addresses.
    fwrite(STDERR, "TRI instructions were not generated: " . $e->getMessage() . "\n");
    exit(1);
}
