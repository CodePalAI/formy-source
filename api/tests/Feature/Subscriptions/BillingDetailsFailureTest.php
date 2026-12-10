<?php

use Illuminate\Support\Facades\Http;

/**
 * The billing settings page is where a customer fixes a failing card. When the
 * production Paddle key expired on 2026-08-02, both branches of
 * updateBillingDetails were unguarded, so saving billing details returned a raw
 * 500 for nine days — on the page a past_due customer needs most.
 */
it('returns a translated 502 instead of a 500 when Paddle rejects creating the customer', function () {
    $user = $this->createUser();
    expect($user->customer)->toBeNull();
    $this->actingAsUser($user);

    Http::fake([
        '*/customers' => Http::response([
            'error' => [
                'type' => 'request_error',
                'code' => 'forbidden',
                'detail' => "You aren't permitted to perform this request.",
            ],
        ], 403),
    ]);

    $response = $this->putJson(route('subscription.update-customer-details'), [
        'name' => 'ישראל ישראלי',
        'email' => 'israel@example.com',
    ]);

    $response->assertStatus(502)->assertJson(['type' => 'error']);

    // Paddle's English wording must never reach a Hebrew-speaking customer.
    expect($response->json('message'))
        ->not->toContain('permitted')
        ->not->toContain('Paddle');
});

it('returns a translated 502 when Paddle rejects updating an existing customer', function () {
    $user = $this->createUser();
    $this->actingAsUser($user);

    $user->customer()->create([
        'paddle_id' => 'ctm_test_123',
        'name' => 'Old Name',
        'email' => 'old@example.com',
    ]);

    Http::fake([
        '*/customers/*' => Http::response([
            'error' => [
                'type' => 'request_error',
                'code' => 'forbidden',
                'detail' => "You aren't permitted to perform this request.",
            ],
        ], 403),
    ]);

    $response = $this->putJson(route('subscription.update-customer-details'), [
        'name' => 'שם חדש',
        'email' => 'new@example.com',
    ]);

    $response->assertStatus(502);

    // The local row must not drift out of sync with Paddle after a failed PATCH,
    // or the UI would show a saved value Paddle never accepted.
    expect($user->customer->fresh()->email)->toBe('old@example.com');
});

it('still saves billing details when Paddle accepts the change', function () {
    $user = $this->createUser();
    $this->actingAsUser($user);

    $user->customer()->create([
        'paddle_id' => 'ctm_test_123',
        'name' => 'Old Name',
        'email' => 'old@example.com',
    ]);

    Http::fake([
        '*/customers/*' => Http::response(['data' => ['id' => 'ctm_test_123']], 200),
    ]);

    $this->putJson(route('subscription.update-customer-details'), [
        'name' => 'שם חדש',
        'email' => 'new@example.com',
    ])->assertStatus(200);

    expect($user->customer->fresh()->email)->toBe('new@example.com');
});
