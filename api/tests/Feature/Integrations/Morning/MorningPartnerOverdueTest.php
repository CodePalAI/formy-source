<?php

use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningPartnerConnectionAttempt;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

beforeEach(function () {
    morningPartnerConfigure();
    Http::preventStrayRequests();
});

it('flags an old pending request when Morning lists the email but Formy has no live connection', function () {
    $user = $this->actingAsEnterpriseUser();
    $workspace = $this->createUserWorkspace($user);
    [$attempt] = MorningPartnerConnectionAttempt::start($workspace, $user, 'sandbox', 'owner@example.com');
    $attempt->forceFill(['request_sent_at' => now()->subMinutes(41)])->save();

    Http::fake(['*/partners/users' => Http::response([
        ['id' => 'morning-user', 'email' => 'OWNER@example.com'],
    ], 200)]);
    $logged = [];
    Log::listen(function ($message) use (&$logged) {
        $logged[] = [$message->level, $message->message, $message->context];
    });

    $this->artisan('morning:partner-overdue')->assertSuccessful();

    expect($attempt->fresh()->callback_overdue_at)->not->toBeNull()
        // An error, so Sentry sees an approval whose callback never landed.
        ->and(collect($logged)->contains(fn ($entry) => $entry[0] === 'error'
            && $entry[1] === 'morning.partner.callback_overdue'
            && $entry[2]['attempt_id'] === $attempt->id))->toBeTrue();

    $this->getJson(route('open.workspaces.morning-connections.approval-requests.show', [$workspace->id, $attempt->id]))
        ->assertSuccessful()
        ->assertJsonPath('data.callback_overdue', true);

    Http::assertSentCount(1);
    Http::assertSent(fn ($request) => $request->method() === 'GET' && str_contains($request->url(), '/partners/users'));
});

it('does not flag when a live Formy connection already exists for that Morning email', function () {
    $user = $this->actingAsEnterpriseUser();
    $workspace = $this->createUserWorkspace($user);
    [$attempt] = MorningPartnerConnectionAttempt::start($workspace, $user, 'sandbox', 'owner@example.com');
    $attempt->forceFill(['request_sent_at' => now()->subMinutes(41)])->save();
    MorningConnection::factory()->verified()->create([
        'environment' => 'sandbox',
        'morning_email' => 'owner@example.com',
    ]);

    Http::fake(['*/partners/users' => Http::response([
        ['id' => 'morning-user', 'email' => 'owner@example.com'],
    ], 200)]);

    $this->artisan('morning:partner-overdue')->assertSuccessful();

    expect($attempt->fresh()->callback_overdue_at)->toBeNull();
    Http::assertSentCount(1);
});
