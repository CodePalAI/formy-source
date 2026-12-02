<?php

use App\Models\Payments\PaymentConnection;
use App\Notifications\Payments\PaymentConnectionInvalidNotification;
use App\Service\Payments\Providers\Cardcom\CardcomClient;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Tests\Helpers\CardcomFakes;

/*
|--------------------------------------------------------------------------
| payments:check-connections
|--------------------------------------------------------------------------
|
| The daily pass over stored Cardcom terminals: a definite refusal marks the
| connection broken and tells the admins once; not reaching Cardcom changes
| nothing; disconnected credentials are forgotten after the grace period,
| whether or not payments are switched on.
|
*/

beforeEach(function () {
    Http::preventStrayRequests();
    Notification::fake();
    config([
        'payments.cardcom.enabled' => true,
        'payments.cardcom.base_url' => CardcomClient::DEFAULT_BASE_URL,
        'payments.cardcom.revoked_credentials_grace_hours' => 48,
    ]);
});

function checkedConnectionFor(object $test, array $attributes = [], ?string $state = null): PaymentConnection
{
    $user = $test->createUser();
    $workspace = $test->createUserWorkspace($user);
    $factory = PaymentConnection::factory();
    if ($state !== null) {
        $factory = $factory->{$state}();
    }

    return $factory->create(['workspace_id' => $workspace->id] + $attributes);
}

it('marks refused credentials broken and tells the admins once', function () {
    $connection = checkedConnectionFor($this);
    Http::fake([CardcomFakes::RESULT => CardcomFakes::wrongApiName()]);

    $this->artisan('payments:check-connections')->assertSuccessful();
    $this->artisan('payments:check-connections')->assertSuccessful();

    $connection->refresh();
    expect($connection->status)->toBe(PaymentConnection::STATUS_INVALID)
        ->and($connection->last_error_code)->toBe('wrong_api_name')
        ->and($connection->invalid_since)->not->toBeNull();

    $admin = $connection->workspace->owners()->sole();
    Notification::assertSentToTimes($admin, PaymentConnectionInvalidNotification::class, 1);
});

it('reports again after the credentials were replaced and broke again', function () {
    $connection = checkedConnectionFor($this);
    Http::fake([CardcomFakes::RESULT => CardcomFakes::wrongApiName()]);

    $this->artisan('payments:check-connections');
    $connection->forceFill(['credentials_version' => 2, 'status' => PaymentConnection::STATUS_VERIFIED])->save();
    $this->artisan('payments:check-connections');

    Notification::assertSentToTimes($connection->workspace->owners()->sole(), PaymentConnectionInvalidNotification::class, 2);
});

it('changes nothing when Cardcom cannot be reached', function () {
    $connection = checkedConnectionFor($this, ['last_checked_at' => now()->subDay()]);
    Http::fake([CardcomFakes::RESULT => Http::response('upstream', 503)]);

    $this->artisan('payments:check-connections')->assertSuccessful();

    $connection->refresh();
    expect($connection->status)->toBe(PaymentConnection::STATUS_VERIFIED)
        ->and($connection->last_checked_at->lt(now()->subHours(23)))->toBeTrue();
    Notification::assertNothingSent();
});

it('notices a broken connection working again', function () {
    $connection = checkedConnectionFor($this, state: 'invalid');
    Http::fake([CardcomFakes::RESULT => CardcomFakes::response('get-lp-result-not-found')]);

    $this->artisan('payments:check-connections')->assertSuccessful();

    expect($connection->fresh()->status)->toBe(PaymentConnection::STATUS_VERIFIED)
        ->and($connection->fresh()->last_error_code)->toBeNull();
});

it('does not ask Cardcom about disconnected terminals', function () {
    checkedConnectionFor($this, state: 'revoked');
    Http::fake();

    $this->artisan('payments:check-connections')->assertSuccessful();

    Http::assertNothingSent();
});

it('forgets disconnected credentials after the grace period, and not before', function () {
    $due = checkedConnectionFor($this, ['revoked_at' => now()->subHours(49)], 'revoked');
    $recent = checkedConnectionFor($this, ['revoked_at' => now()->subHours(2)], 'revoked');
    Http::fake();

    $this->artisan('payments:check-connections')->assertSuccessful();

    $due->refresh();
    expect($due->credentials)->toBeNull()
        ->and($due->credentials_fingerprint)->toBeNull()
        ->and($due->credentials_purged_at)->not->toBeNull()
        ->and($due->canVerifyExistingPayments())->toBeFalse()
        ->and($recent->fresh()->credential('api_name'))->not->toBeNull();
});

it('only purges while payments are switched off', function () {
    $live = checkedConnectionFor($this);
    $due = checkedConnectionFor($this, ['revoked_at' => now()->subDays(3)], 'revoked');
    config(['payments.cardcom.enabled' => false]);
    Http::fake();

    $this->artisan('payments:check-connections')->assertSuccessful();

    Http::assertNothingSent();
    expect($due->fresh()->credentials)->toBeNull()
        ->and($live->fresh()->status)->toBe(PaymentConnection::STATUS_VERIFIED);
});

it('changes nothing on a dry run', function () {
    $connection = checkedConnectionFor($this);
    $due = checkedConnectionFor($this, ['revoked_at' => now()->subDays(3)], 'revoked');
    Http::fake();

    $this->artisan('payments:check-connections', ['--dry-run' => true])
        ->expectsOutputToContain('Would check 1 connection(s) and purge 1.')
        ->assertSuccessful();

    Http::assertNothingSent();
    expect($due->fresh()->credentials)->not->toBeNull()
        ->and($connection->fresh()->status)->toBe(PaymentConnection::STATUS_VERIFIED);
});

it('is scheduled daily', function () {
    $events = collect(app(\Illuminate\Console\Scheduling\Schedule::class)->events())
        ->filter(fn ($event) => str_contains((string) $event->command, 'payments:check-connections'));

    expect($events)->toHaveCount(1)
        ->and($events->first()->expression)->toBe('45 6 * * *')
        ->and($events->first()->timezone)->toBe('Asia/Jerusalem');
});

it('writes the alert in plain words, with a way to fix it', function () {
    $connection = checkedConnectionFor($this, ['label' => 'הסטודיו', 'account_identifier' => '123456']);
    Http::fake([CardcomFakes::RESULT => CardcomFakes::notLinked()]);

    $this->artisan('payments:check-connections');

    $admin = $connection->workspace->owners()->sole();
    Notification::assertSentTo($admin, PaymentConnectionInvalidNotification::class, function ($notification) use ($admin) {
        $mail = $notification->toMail($admin);

        return $mail->subject === trans('messages.payments.connection_invalid.subject')
            && str_contains(implode(' ', $mail->introLines), 'הסטודיו')
            && str_contains(implode(' ', $mail->introLines), '123456')
            && str_ends_with((string) $mail->actionUrl, '/home?workspace-settings=payments')
            && !str_contains(serialize($notification), (string) $notification->paymentConnection->credential('api_name'));
    });
});
