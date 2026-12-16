<?php

namespace Tests\Feature\Invoices;

use App\Enums\InvoiceTransactionStatus;
use App\Livewire\Invoices\Show;
use App\Models\Gateway;
use App\Models\Invoice;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Livewire\Livewire;
use Tests\TestCase;

class TrianglesCheckoutTest extends TestCase
{
    use RefreshDatabase;

    public function test_manual_tri_invoice_in_livewire(): void
    {
        $this->withoutVite();
        Mail::fake();
        Http::preventStrayRequests();
        $user = User::factory()->create();
        $this->actingAs($user)->withSession($this->loginUser($user));
        $gateway = Gateway::create([
            'type' => 'gateway', 'extension' => 'Triangles', 'name' => 'Triangles', 'enabled' => true,
        ]);
        $invoice = Invoice::factory()->create(['user_id' => $user->id, 'status' => 'pending']);
        $invoice->items()->create(['description' => 'Synthetic item', 'quantity' => 1, 'price' => 4.50]);
        $address = 'TWrw4PfBWQkanfBfEVrAhLkhjyJaMQLNE6';
        $file = storage_path('app/private/triangles-quotes.json');
        if (!is_dir(dirname($file))) {
            mkdir(dirname($file), 0700, true);
        }
        $stream = fopen($file, 'xb');
        $this->assertIsResource($stream);
        try {
            fwrite($stream, json_encode([[
                'invoice_id' => $invoice->id, 'user_id' => $user->id, 'currency' => 'USD',
                'remaining' => '4.50', 'rate' => '3', 'address' => $address,
            ]], JSON_THROW_ON_ERROR));
            fclose($stream);
            $pay = fn () => Livewire::test(Show::class, ['invoice' => $invoice->fresh()])
                ->set('selectedMethod', 'gateway-' . $gateway->id)
                ->call('processPayment')->assertHasNoErrors();
            for ($i = 0; $i < 2; ++$i) {
                $pay()->assertSee('13.500000 TRI')->assertSee($address);
                $this->assertSame('pending', $invoice->fresh()->status);
                $this->assertSame(0, $invoice->transactions()->count());
            }
            // Synthetic ledger entry only. The old quote must no longer appear.
            $invoice->transactions()->create(['amount' => 1.00, 'status' => InvoiceTransactionStatus::Succeeded]);
            $this->assertSame(3.50, $invoice->fresh()->remaining);
            $pay()->assertSee('TRI payment instructions are unavailable')->assertDontSee($address);
            $this->assertSame(1, $invoice->transactions()->count());
            $this->assertSame('pending', $invoice->fresh()->status);
        } finally {
            if (is_resource($stream)) {
                fclose($stream);
            }
            unlink($file);
        }
    }
}
