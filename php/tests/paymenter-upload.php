<?php
declare(strict_types=1);

use App\Services\Extensions\UploadExtensionService;

function class_basename($path) { return basename(str_replace('\\', '/', $path)); }
foreach (['Classes/Extension/Extension', 'Classes/Extension/Gateway', 'Services/Extensions/UploadExtensionService'] as $class) {
    require getenv('PAYMENTER_ROOT') . '/app/' . $class . '.php';
}

// Run the pinned uploader's path and class detection without installing anything.
$service = new UploadExtensionService();
$path = (new ReflectionMethod($service, 'validateExtensionPath'))->invoke($service, $argv[1]);
$type = (new ReflectionMethod($service, 'getExtensionType'))->invoke($service, $path);
if ($type !== ['class' => 'Triangles', 'type' => 'gateway']) {
    throw new RuntimeException('Paymenter did not recognize the Triangles gateway');
}
echo "Paymenter upload discovery passed\n";
