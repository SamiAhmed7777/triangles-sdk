<?php
declare(strict_types=1);

use App\Models\Gateway;
use App\Models\Invoice;
use App\Models\Setting;
use App\Models\User;

if (PHP_SAPI !== 'cli' || getenv('GITHUB_ACTIONS') !== 'true' || getenv('APP_ENV') !== 'testing'
    || getenv('DB_CONNECTION') !== 'sqlite' || getenv('DB_DATABASE') !== getcwd() . '/database/tri-browser.sqlite'
    || getenv('APP_URL') !== 'http://127.0.0.1:8127' || getenv('MAIL_MAILER') !== 'array') {
    throw new RuntimeException('Requires a disposable CI application');
}
require 'vendor/autoload.php';
$app = require 'bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
if (app('db')->connection()->getDatabaseName() !== getenv('DB_DATABASE')) {
    throw new RuntimeException('Unexpected database');
}
if ($argv[1] === 'check') {
    $invoice = Invoice::sole();
    if ($invoice->status !== 'pending' || $invoice->transactions()->exists()) {
        throw new RuntimeException('Checkout changed the ledger');
    }
    echo "Verified one pending invoice and zero transactions\n";
    exit;
}
if ($argv[1] !== 'prepare' || Invoice::exists() || User::exists()) {
    throw new RuntimeException('Expected a fresh store');
}
Setting::where('key', 'app_url')->update(['value' => getenv('APP_URL')]);
$user = User::factory()->create(['email' => 'tri@example.invalid', 'password' => getenv('TRI_FIXTURE_PASSWORD')]);
Gateway::create(['type'=>'gateway', 'name'=>'Triangles', 'extension'=>'Triangles', 'enabled'=>true]);
$invoice = Invoice::factory()->create(['user_id'=>$user->id, 'status'=>'pending']);
$invoice->items()->create(['description'=>'Synthetic product', 'quantity'=>1, 'price'=>4.50]);
$file = storage_path('app/private/triangles-quotes.json');
if (!is_dir(dirname($file))) {
    mkdir(dirname($file), 0700, true);
}
$stream = fopen($file, 'xb');
fwrite($stream, json_encode([[
    'invoice_id'=>$invoice->id, 'user_id'=>$user->id, 'currency'=>'USD', 'remaining'=>'4.50',
    'rate'=>'3', 'address'=>'TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6',
]], JSON_THROW_ON_ERROR));
fclose($stream);
echo route('invoices.show', $invoice->fresh(), false);
