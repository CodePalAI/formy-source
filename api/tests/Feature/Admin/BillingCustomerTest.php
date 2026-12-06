<?php

namespace Tests\Feature\Admin;

use App\Models\User;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;

function billingModerator(): User
{
    Config::set('opnform.admin_emails', ['billing-admin@example.com']);
    Config::set('opnform.moderator_emails', ['billing-mod@example.com']);
    Config::set('cashier.api_key', 'test-paddle-key');
    Config::set('cashier.sandbox', true);

    return User::factory()->create(['email' => 'billing-mod@example.com']);
}

function billableUser(): User
{
    $user = User::factory()->create();

    $user->customer()->create([
        'paddle_id' => 'ctm_test_123',
        'name' => 'Local Name',
        'email' => 'local@example.com',
    ]);

    return $user->fresh();
}

it('returns the Paddle customer details when Paddle answers', function () {
    $moderator = billingModerator();
    $user = billableUser();

    Http::fake([
        '*/customers/ctm_test_123' => Http::response([
            'data' => ['name' => 'Paddle Name', 'email' => 'paddle@example.com'],
        ]),
    ]);

    $this->actingAs($moderator)
        ->getJson('/moderator/billing/' . $user->id . '/customer')
        ->assertSuccessful()
        ->assertJson([
            'billing_name' => 'Paddle Name',
            'billing_email' => 'paddle@example.com',
            'paddle_unavailable' => false,
        ]);
});

it('falls back to the local customer record when Paddle rejects the read', function () {
    $moderator = billingModerator();
    $user = billableUser();

    // Paddle answers 200 with an `error` envelope, which is what Cashier turns
    // into a PaddleException — this is the shape that was 500ing in production.
    Http::fake([
        '*/customers/ctm_test_123' => Http::response([
            'error' => ['detail' => "You aren't permitted to perform this request."],
        ]),
    ]);

    $this->actingAs($moderator)
        ->getJson('/moderator/billing/' . $user->id . '/customer')
        ->assertSuccessful()
        ->assertJson([
            'billing_name' => 'Local Name',
            'billing_email' => 'local@example.com',
            'paddle_unavailable' => true,
        ]);
});

it('falls back to the local customer record when Paddle is unreachable', function () {
    $moderator = billingModerator();
    $user = billableUser();

    Http::fake(function () {
        throw new \Illuminate\Http\Client\ConnectionException('Could not resolve host');
    });

    $this->actingAs($moderator)
        ->getJson('/moderator/billing/' . $user->id . '/customer')
        ->assertSuccessful()
        ->assertJson([
            'billing_name' => 'Local Name',
            'billing_email' => 'local@example.com',
            'paddle_unavailable' => true,
        ]);
});

it('does not update the local customer when Paddle rejects the write', function () {
    $moderator = billingModerator();
    $user = billableUser();

    Http::fake([
        '*/customers/ctm_test_123' => Http::response([
            'error' => ['detail' => "You aren't permitted to perform this request."],
        ]),
    ]);

    $this->actingAs($moderator)
        ->patchJson('/moderator/billing/customer', [
            'user_id' => $user->id,
            'billing_name' => 'New Name',
            'billing_email' => 'new@example.com',
        ])
        ->assertStatus(400)
        ->assertJson(['type' => 'error']);

    expect($user->customer->fresh()->email)->toBe('local@example.com')
        ->and($user->customer->fresh()->name)->toBe('Local Name');
});

it('updates the local customer once Paddle accepts the write', function () {
    $moderator = billingModerator();
    $user = billableUser();

    Http::fake([
        '*/customers/ctm_test_123' => Http::response([
            'data' => ['name' => 'New Name', 'email' => 'new@example.com'],
        ]),
    ]);

    $this->actingAs($moderator)
        ->patchJson('/moderator/billing/customer', [
            'user_id' => $user->id,
            'billing_name' => 'New Name',
            'billing_email' => 'new@example.com',
        ])
        ->assertSuccessful();

    expect($user->customer->fresh()->email)->toBe('new@example.com')
        ->and($user->customer->fresh()->name)->toBe('New Name');
});

it('returns payment creation dates as UTC instants', function (string $stored, string $expected) {
    $moderator = billingModerator();
    $user = billableUser();
    $user->transactions()->create([
        'paddle_id' => 'txn_timestamp',
        'invoice_number' => 'INV-2026-123',
        'status' => 'completed',
        'total' => '2900',
        'tax' => '0',
        'currency' => 'USD',
        'billed_at' => $stored,
    ]);

    $this->actingAs($moderator)
        ->getJson('/moderator/billing/' . $user->id . '/payments')
        ->assertSuccessful()
        ->assertJsonPath('payments.0.creation_date', $expected)
        ->assertJsonPath('payments.0.invoice_number', 'INV-2026-123');
})->with([
    'summer' => ['2026-09-01 22:30:45', '2026-09-01T22:30:45.000000Z'],
    'winter' => ['2026-01-15 22:30:45', '2026-01-15T22:30:45.000000Z'],
]);

it('preserves the legacy date-only subscription billing contract', function () {
    $moderator = billingModerator();
    $user = billableUser();
    $user->subscriptions()->create([
        'paddle_id' => 'sub_timestamp',
        'type' => 'default',
        'status' => 'canceled',
        'created_at' => '2026-09-01 22:30:45',
        'ends_at' => '2026-09-02 22:30:45',
    ]);

    $this->actingAs($moderator)
        ->getJson('/moderator/billing/' . $user->id . '/subscriptions')
        ->assertSuccessful()
        ->assertJsonPath('subscriptions.0.creation_date', '2026-09-01')
        ->assertJsonPath('subscriptions.0.canceled_at', '2026-09-02');
});
