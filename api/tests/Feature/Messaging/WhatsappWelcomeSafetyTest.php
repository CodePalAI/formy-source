<?php

use App\Models\Messaging\AccountMessagingConsent;
use App\Models\Messaging\MessagingDelivery;
use App\Models\Messaging\WhatsappWelcomeRule;
use App\Models\Messaging\WhatsappWelcomeSend;
use App\Models\User;
use App\Services\Messaging\DeliveryLedger;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\Welcome\WelcomeRunner;
use Carbon\CarbonImmutable;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Schema;
use Tests\Helpers\WhatsappWelcomeFixtures as Welcome;

/*
| The ways a welcome could go out twice, go out when it should not, or be
| lost: each one found in review and pinned here.
*/

beforeEach(function () {
    Notification::fake();
    Welcome::configureMeta();
    Http::preventStrayRequests();
    config(['formy.allow_public_registration' => true, 'formy.registration_phone' => 'required']);
    $this->travelTo(CarbonImmutable::parse('2026-10-13 10:00', 'Asia/Jerusalem'));
});

function safetyAccount(array $attributes = [], string $phone = '0522345678', string $notice = 'welcome_v1'): User
{
    $user = User::factory()->create(['name' => 'Noa Levi', ...$attributes]);
    test()->actingAs($user, 'api')->postJson('/user/phone', ['phone' => $phone, 'whatsapp_notice' => $notice])->assertSuccessful();

    return $user->refresh();
}

function safetyStatus(MessagingDelivery $delivery, string $status, ?string $code = null): void
{
    app(DeliveryLedger::class)->recordMetaStatus(array_filter([
        'waba_id' => '223456', 'sender_phone_number_id' => '323456',
        'provider_message_id' => $delivery->provider_message_id ?? 'wamid.HBgMOTcyNTIyMzQ1Njc4FQIAERgSU0FGRVRZ'.$delivery->id.'=',
        'recipient_hash' => $delivery->recipient_hash, 'correlation_uuid' => $delivery->uuid,
        'status' => $status, 'occurred_at' => now()->timestamp, 'error_code' => $code,
    ], fn ($value) => $value !== null));
}

function safetySends(): int
{
    return collect(Http::recorded())->filter(fn ($pair) => $pair[0]->url() === Welcome::SEND_URL)->count();
}

it('does not send again when an earlier ambiguous attempt is reported sent after a later one', function () {
    $attempt = 0;
    Welcome::fakeHttp([Welcome::SEND_URL => function () use (&$attempt) {
        $attempt++;

        return $attempt === 1 ? Http::response([], 500) : throw new ConnectionException('reset');
    }]);
    Welcome::live(['delay_seconds' => 0]);
    $user = safetyAccount();

    app(WelcomeRunner::class)->run();
    $this->travel(61)->seconds();
    app(WelcomeRunner::class)->run();
    expect($attempt)->toBe(2);

    // Meta accepted the first after all; its callback arrives late.
    safetyStatus(MessagingDelivery::orderBy('id')->first(), 'sent');
    $this->travel(601)->seconds();
    app(WelcomeRunner::class)->run();

    expect(WhatsappWelcomeSend::where('user_id', $user->id)->sole()->status)->toBe('sent')
        ->and($attempt)->toBe(2);
});

it('waits for the callback before resending an attempt still in doubt', function () {
    Welcome::fakeHttp([Welcome::SEND_URL => Http::response([], 500)]);
    Welcome::live(['delay_seconds' => 0]);
    $user = safetyAccount();
    app(WelcomeRunner::class)->run();
    $send = WhatsappWelcomeSend::where('user_id', $user->id)->sole();

    // An admin retries at once; the ledger still holds an unknown outcome.
    $send->forceFill(['status' => 'pending', 'due_at' => now()])->save();
    app(WelcomeRunner::class)->run();

    expect($send->refresh()->status)->toBe('pending')
        ->and($send->due_at->greaterThan(now()))->toBeTrue()
        ->and(safetySends())->toBe(1);
});

it('recognises a send a crashed worker never linked to its welcome', function () {
    Welcome::fakeHttp();
    Welcome::live(['delay_seconds' => 0]);
    $user = safetyAccount();
    app(WelcomeRunner::class)->run();
    $send = WhatsappWelcomeSend::where('user_id', $user->id)->sole();
    // As if the worker died after Meta accepted it, before the row was updated.
    $send->forceFill(['status' => 'sending', 'messaging_delivery_id' => null, 'sent_at' => null])->save();
    WhatsappWelcomeSend::whereKey($send->id)->update(['updated_at' => now()->subMinutes(20)]);

    app(WelcomeRunner::class)->run();

    expect($send->refresh()->status)->toBe('sent')
        ->and(safetySends())->toBe(1);
});

it('never claims a row that another run deferred after it was listed', function () {
    Welcome::live(['delay_seconds' => 0]);
    $user = safetyAccount();
    $send = WhatsappWelcomeSend::where('user_id', $user->id)->sole();
    $send->forceFill(['due_at' => now()->addHour()])->save();

    $claim = (new ReflectionClass(WelcomeRunner::class))->getMethod('claim');

    expect($claim->invoke(app(WelcomeRunner::class), $send->id))->toBeNull()
        ->and($send->refresh()->status)->toBe('pending');
});

it('stops a frequency-limited welcome after the second limit, even when Meta reports it on the callback', function () {
    Welcome::fakeHttp();
    Welcome::live(['delay_seconds' => 0]);
    $user = safetyAccount();
    $send = fn () => WhatsappWelcomeSend::where('user_id', $user->id)->sole();

    app(WelcomeRunner::class)->run();
    safetyStatus(MessagingDelivery::latest('id')->first(), 'failed', '131049');
    app(WelcomeRunner::class)->run();
    expect($send()->status)->toBe('pending')->and($send()->frequency_retried_at)->not->toBeNull();

    $this->travel(25)->hours();
    app(WelcomeRunner::class)->run();
    expect($send()->status)->toBe('sent');
    safetyStatus(MessagingDelivery::latest('id')->first(), 'failed', '131049');
    app(WelcomeRunner::class)->run();

    expect($send()->status)->toBe('failed')
        ->and($send()->error_code)->toBe('131049')
        ->and(safetySends())->toBe(2);
});

it('applies quiet hours to a welcome held by a cap until night', function () {
    Welcome::fakeHttp();
    $this->travelTo(CarbonImmutable::parse('2026-10-13 20:30', 'Asia/Jerusalem'));
    Welcome::live(['delay_seconds' => 0, 'hourly_cap' => 1]);
    safetyAccount(['email' => 'first@welcome-safety.invalid']);
    app(WelcomeRunner::class)->run();
    $held = safetyAccount(['email' => 'held@welcome-safety.invalid'], '0532345678');
    app(WelcomeRunner::class)->run();

    // The cap releases it at 21:30, inside the night.
    $this->travel(61)->minutes();
    app(WelcomeRunner::class)->run();

    $send = WhatsappWelcomeSend::where('user_id', $held->id)->sole();
    expect($send->status)->toBe('pending')
        ->and($send->skip_reason)->toBe('quiet_hours')
        ->and($send->due_at->setTimezone('Asia/Jerusalem')->format('D H:i'))->toBe('Wed 08:00');
});

it('never lets an admin\'s test permission stand in for their own consent', function () {
    Config::set('opnform.admin_emails', ['tester@welcome-safety.invalid']);
    Welcome::fakeHttp();
    Welcome::live(['delay_seconds' => 0]);
    $admin = User::factory()->create(['email' => 'tester@welcome-safety.invalid']);
    $this->actingAs($admin, 'api')
        ->postJson('/admin/whatsapp-welcome/rules/'.WhatsappWelcomeRule::where('is_default', true)->value('id').'/test', ['phone' => '0522345678'])
        ->assertOk()->assertJsonPath('data.status', 'sent');

    // The admin then gives the same number as their own, under the contact notice.
    $this->actingAs($admin, 'api')->postJson('/user/phone', ['phone' => '0522345678', 'whatsapp_notice' => 'contact_v1'])->assertSuccessful();

    expect(WhatsappWelcomeSend::where('user_id', $admin->id)->sole()->skip_reason)->toBe('consent_missing');

    // Given again under the welcome notice, it is recorded as theirs, not reused.
    $this->actingAs($admin, 'api')->postJson('/user/phone', ['phone' => '0522345678', 'whatsapp_notice' => 'welcome_v1'])->assertSuccessful();
    expect(AccountMessagingConsent::where('user_id', $admin->id)->whereNull('revoked_at')->pluck('source')->sort()->values()->all())
        ->toBe(['admin_test', 'settings']);
});

it('does not turn unreadable settings into a permanent "off"', function () {
    Welcome::fakeHttp();
    Welcome::live(['delay_seconds' => 0]);
    $queued = safetyAccount(['email' => 'queued@welcome-safety.invalid']);
    app(\App\Services\Messaging\Welcome\WelcomeSettings::class)->flush();
    Schema::drop('settings');

    // Neither the row already queued nor a number given now is skipped.
    app(WelcomeRunner::class)->run();
    $later = safetyAccount(['email' => 'later@welcome-safety.invalid'], '0532345678');

    expect(WhatsappWelcomeSend::where('user_id', $queued->id)->sole()->status)->toBe('pending')
        ->and(WhatsappWelcomeSend::where('user_id', $later->id)->sole()->status)->toBe('pending')
        ->and(safetySends())->toBe(0);
});
