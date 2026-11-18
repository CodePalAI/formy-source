<?php

use App\Models\AdminAuditLog;
use App\Models\Messaging\MessagingDelivery;
use App\Models\Messaging\MessagingSuppression;
use App\Models\Messaging\WhatsappWelcomeRule;
use App\Models\Messaging\WhatsappWelcomeSend;
use App\Models\User;
use App\Services\Messaging\DeliveryLedger;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use App\Services\Messaging\Welcome\WelcomeRunner;
use App\Services\Messaging\Welcome\WelcomeSms;
use Carbon\CarbonImmutable;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Tests\Helpers\WhatsappWelcomeFixtures as Welcome;

/*
 * The SMS fallback: a welcome whose number is not on WhatsApp (Meta 131026)
 * is sent once by SMS through Micropay, only under the welcome_v2 notice and
 * only while the operator has it switched on. Every request is faked.
 */

const SMS_NOT_ON_WHATSAPP = ['error' => ['code' => 131026, 'message' => 'Message undeliverable']];

beforeEach(function () {
    Notification::fake();
    Welcome::configureMeta();
    Welcome::configureMicropay();
    Http::preventStrayRequests();
    Cache::flush();
    config(['formy.allow_public_registration' => true, 'formy.registration_phone' => 'required']);
    // A Tuesday morning in Jerusalem: nothing lands in quiet hours by accident.
    test()->travelTo(CarbonImmutable::parse('2026-10-13 10:00', 'Asia/Jerusalem'));
});

/** An account that gave its number on the phone step under the given notice. */
function smsFallbackAccount(string $notice = 'welcome_v2', string $phone = '0522345678', array $attributes = []): User
{
    $user = User::factory()->create(['name' => 'Noa Levi', ...$attributes]);
    test()->actingAs($user, 'api')->postJson('/user/phone', ['phone' => $phone, 'whatsapp_notice' => $notice])->assertSuccessful();

    return $user->refresh();
}

function smsFallbackSend(User $user): WhatsappWelcomeSend
{
    return WhatsappWelcomeSend::where('user_id', $user->id)->sole();
}

/** @return list<HttpRequest> */
function smsFallbackSmsRequests(): array
{
    return collect(Http::recorded())
        ->map(fn (array $pair) => $pair[0])
        ->filter(fn (HttpRequest $request) => $request->url() === Welcome::SMS_URL)
        ->values()
        ->all();
}

/** WhatsApp says the number is not on WhatsApp; Micropay accepts. */
function smsFallbackFakes(array $extra = []): void
{
    Welcome::fakeHttp($extra + [
        Welcome::SEND_URL => Http::response(SMS_NOT_ON_WHATSAPP, 400),
        Welcome::SMS_URL => Welcome::smsAccepted(),
    ]);
}

function smsFallbackRun(): array
{
    return app(WelcomeRunner::class)->run();
}

describe('the fallback', function () {
    it('sends one SMS when WhatsApp answers that the number is not on WhatsApp', function () {
        smsFallbackFakes();
        Welcome::live(['delay_seconds' => 0, 'sms_fallback' => true]);
        $user = smsFallbackAccount();

        expect(smsFallbackRun())->toBe(['failed' => 1, 'sms_sent' => 1]);

        $send = smsFallbackSend($user);
        expect($send->status)->toBe('failed')
            ->and($send->skip_reason)->toBe('not_on_whatsapp')
            ->and($send->sms_status)->toBe('sent')
            ->and($send->sms_reason)->toBeNull()
            ->and($send->sms_attempts)->toBe(1)
            ->and($send->sms_sent_at)->not->toBeNull();

        $requests = smsFallbackSmsRequests();
        expect($requests)->toHaveCount(1)
            ->and($requests[0]['list'])->toBe('0522345678')
            ->and($requests[0]['from'])->toBe('0533531067')
            ->and($requests[0]['msg'])->toBe('שלום Noa, ברוכים הבאים ל-Formy! צירפנו סרטון הדרכה קצר שמראה איך יוצרים טופס עם AI ומשנים אותו בשיחה: '
                .'https://formy.example.test/videos/create-form-with-ai?utm_source=sms&utm_medium=welcome&utm_campaign=general');

        // Linked on the ledger as the account's own platform message.
        $sms = MessagingDelivery::where('channel', 'sms')->sole();
        expect($sms->id)->toBe($send->sms_delivery_id)
            ->and($sms->provider)->toBe('micropay')
            ->and($sms->purpose)->toBe('account_welcome')
            ->and($sms->user_id)->toBe($user->id)
            ->and($sms->workspace_id)->toBeNull()
            ->and($sms->status)->toBe('accepted')
            ->and($sms->provider_message_id)->toBe('424242')
            ->and($sms->recipient_hash)->toBe($send->recipient_hash);

        // Once, ever.
        $this->travel(2)->hours();
        smsFallbackRun();
        expect(smsFallbackSmsRequests())->toHaveCount(1);
    });

    it('sends one SMS when Meta reports the number is not on WhatsApp on the callback', function () {
        Welcome::fakeHttp([Welcome::SMS_URL => Welcome::smsAccepted()]);
        Welcome::live(['delay_seconds' => 0, 'sms_fallback' => true]);
        $user = smsFallbackAccount();
        smsFallbackRun();
        expect(smsFallbackSend($user)->status)->toBe('sent');

        $delivery = MessagingDelivery::where('channel', 'whatsapp')->sole();
        app(DeliveryLedger::class)->recordMetaStatus([
            'waba_id' => '223456', 'sender_phone_number_id' => '323456',
            'provider_message_id' => $delivery->provider_message_id, 'recipient_hash' => $delivery->recipient_hash,
            'correlation_uuid' => $delivery->uuid, 'status' => 'failed', 'occurred_at' => now()->timestamp,
            'error_code' => '131026',
        ]);
        expect(smsFallbackRun())->toBe(['sms_sent' => 1]);
        smsFallbackRun();

        $send = smsFallbackSend($user);
        expect($send->skip_reason)->toBe('not_on_whatsapp')
            ->and($send->sms_status)->toBe('sent')
            ->and(smsFallbackSmsRequests())->toHaveCount(1);
    });

    it('never sends an SMS for a welcome WhatsApp delivered', function () {
        Welcome::fakeHttp([Welcome::SMS_URL => Welcome::smsAccepted()]);
        Welcome::live(['delay_seconds' => 0, 'sms_fallback' => true]);
        $user = smsFallbackAccount();
        smsFallbackRun();
        $delivery = MessagingDelivery::sole();
        app(DeliveryLedger::class)->recordMetaStatus([
            'waba_id' => '223456', 'sender_phone_number_id' => '323456',
            'provider_message_id' => $delivery->provider_message_id, 'recipient_hash' => $delivery->recipient_hash,
            'correlation_uuid' => $delivery->uuid, 'status' => 'delivered', 'occurred_at' => now()->timestamp,
            'error_code' => null,
        ]);
        smsFallbackRun();

        expect(smsFallbackSend($user)->sms_status)->toBeNull()
            ->and(smsFallbackSmsRequests())->toBe([]);
    });

    it('never falls back for any other WhatsApp failure', function (int $code) {
        smsFallbackFakes([Welcome::SEND_URL => Http::response(['error' => ['code' => $code, 'message' => 'no']], 400)]);
        Welcome::live(['delay_seconds' => 0, 'sms_fallback' => true]);
        $user = smsFallbackAccount();

        smsFallbackRun();

        expect(smsFallbackSend($user)->sms_status)->toBeNull()
            ->and(smsFallbackSmsRequests())->toBe([]);
    })->with(['frequency limit' => [131049], 'template error' => [132001], 'undeliverable' => [131047]]);

    it('skips the SMS with its reason when it may not go', function (string $case, string $reason) {
        smsFallbackFakes();
        Welcome::live(['delay_seconds' => 0, 'sms_fallback' => $case !== 'switch off']);
        $user = smsFallbackAccount($case === 'WhatsApp-only notice' ? 'welcome_v1' : 'welcome_v2');
        $hash = RecipientConsent::fingerprint(PhoneNumber::parse($user->phone));
        match ($case) {
            'SMS opt-out' => MessagingSuppression::create(['channel' => 'sms', 'recipient_hash' => $hash, 'last_opt_out_at' => now()]),
            'Micropay not ready' => config(['messaging.micropay.sender_approved' => false]),
            default => null,
        };

        smsFallbackRun();

        $send = smsFallbackSend($user);
        expect($send->skip_reason)->toBe('not_on_whatsapp')
            ->and($send->sms_status)->toBe('skipped')
            ->and($send->sms_reason)->toBe($reason)
            ->and(smsFallbackSmsRequests())->toBe([]);
    })->with([
        ['switch off', 'sms_off'],
        ['WhatsApp-only notice', 'consent_missing'],
        ['SMS opt-out', 'opted_out'],
        ['Micropay not ready', 'channel_unavailable'],
    ]);

    it('stops when something changes between the WhatsApp failure and the SMS', function (string $change, string $reason) {
        smsFallbackFakes();
        Welcome::live(['delay_seconds' => 0, 'sms_fallback' => true]);
        $user = smsFallbackAccount();
        $send = smsFallbackSend($user);
        $send->forceFill([
            'status' => 'failed', 'skip_reason' => 'not_on_whatsapp', 'error_code' => '131026',
            'sms_status' => 'pending', 'sms_due_at' => now(),
        ])->save();
        match ($change) {
            'number' => $user->forceFill(['phone' => '+972532345678'])->save(),
            'mode' => Welcome::live(['mode' => 'off']),
            'switch' => Welcome::live(['sms_fallback' => false]),
            'country' => Welcome::live(['allowed_countries' => ['US']]),
            'WhatsApp opt-out' => MessagingSuppression::create([
                'channel' => 'whatsapp', 'recipient_hash' => $send->recipient_hash, 'last_opt_out_at' => now(),
            ]),
            'blocked' => $user->forceFill(['blocked_at' => now()])->save(),
        };

        smsFallbackRun();

        expect($send->refresh()->sms_status)->toBe('skipped')->and($send->sms_reason)->toBe($reason);
        expect(smsFallbackSmsRequests())->toBe([]);
    })->with([
        ['number', 'phone_changed'],
        ['mode', 'mode_off'],
        ['switch', 'sms_off'],
        ['country', 'country_not_allowed'],
        ['WhatsApp opt-out', 'opted_out'],
        ['blocked', 'user_blocked'],
    ]);

    it('never falls back from an admin test send', function () {
        smsFallbackFakes();
        Welcome::live(['sms_fallback' => true]);
        $admin = User::factory()->create(['name' => 'Admin Person']);
        $rule = WhatsappWelcomeRule::where('is_default', true)->sole();

        $send = app(WelcomeRunner::class)->sendTest($rule, PhoneNumber::parse('0522345678', 'IL'), $admin);
        smsFallbackRun();

        expect($send->refresh()->skip_reason)->toBe('not_on_whatsapp')
            ->and($send->sms_status)->toBeNull()
            ->and(smsFallbackSmsRequests())->toBe([]);
    });

    it('records an unknown Micropay outcome as failed and never sends it again', function () {
        smsFallbackFakes([Welcome::SMS_URL => Http::response('gateway timeout', 504)]);
        Welcome::live(['delay_seconds' => 0, 'sms_fallback' => true]);
        $user = smsFallbackAccount();

        smsFallbackRun();
        $this->travel(2)->hours();
        smsFallbackRun();

        $send = smsFallbackSend($user);
        expect($send->sms_status)->toBe('failed')
            ->and($send->sms_reason)->toBe('unknown')
            ->and(smsFallbackSmsRequests())->toHaveCount(1)
            ->and($send->smsDelivery->status)->toBe('unknown')
            // It may have arrived, so the admin cannot retry WhatsApp on top of it.
            ->and($send->retryable())->toBeFalse();
    });

    it('retries a Micropay 429 after a minute, ten minutes and an hour, then gives up', function () {
        smsFallbackFakes([Welcome::SMS_URL => Http::response(['message' => 'too many requests'], 429)]);
        Welcome::live(['delay_seconds' => 0, 'sms_fallback' => true]);
        $user = smsFallbackAccount();
        smsFallbackRun();

        foreach ([61, 601, 3601] as $seconds) {
            $send = smsFallbackSend($user);
            expect($send->sms_status)->toBe('pending')->and($send->sms_reason)->toBe('retrying');
            $this->travel($seconds)->seconds();
            smsFallbackRun();
        }

        $send = smsFallbackSend($user);
        expect($send->sms_status)->toBe('failed')
            ->and($send->sms_reason)->toBe('rejected')
            ->and(smsFallbackSmsRequests())->toHaveCount(4);
    });

    it('does not queue the SMS again from an older copy of the row', function () {
        Welcome::fakeHttp([Welcome::SMS_URL => Welcome::smsAccepted()]);
        Welcome::live(['delay_seconds' => 0, 'sms_fallback' => true]);
        $user = smsFallbackAccount();
        smsFallbackRun();
        // What an overlapping run loaded before this run reconciled the callback.
        $stale = smsFallbackSend($user);
        $delivery = MessagingDelivery::where('channel', 'whatsapp')->sole();
        app(DeliveryLedger::class)->recordMetaStatus([
            'waba_id' => '223456', 'sender_phone_number_id' => '323456',
            'provider_message_id' => $delivery->provider_message_id, 'recipient_hash' => $delivery->recipient_hash,
            'correlation_uuid' => $delivery->uuid, 'status' => 'failed', 'occurred_at' => now()->timestamp,
            'error_code' => '131026',
        ]);
        smsFallbackRun();
        expect(smsFallbackSend($user)->sms_status)->toBe('sent');

        // The overlapping run now acts on its older copy.
        (new ReflectionMethod(WelcomeRunner::class, 'notOnWhatsapp'))->invoke(app(WelcomeRunner::class), $stale, '131026');
        smsFallbackRun();

        expect(smsFallbackSend($user)->sms_status)->toBe('sent')
            ->and(smsFallbackSmsRequests())->toHaveCount(1);
    });

    it('records an SMS the ledger shows accepted instead of sending it again', function () {
        smsFallbackFakes();
        Welcome::live(['delay_seconds' => 0, 'sms_fallback' => true]);
        $user = smsFallbackAccount();
        smsFallbackRun();
        $send = smsFallbackSend($user);
        // However it happened, the row is back in the queue.
        $send->forceFill(['sms_status' => 'pending', 'sms_reason' => null, 'sms_due_at' => now(), 'sms_sent_at' => null])->save();

        smsFallbackRun();

        expect($send->refresh()->sms_status)->toBe('sent')
            ->and($send->sms_sent_at)->not->toBeNull()
            ->and(smsFallbackSmsRequests())->toHaveCount(1);
    });

    it('fails without credit and says so in the error log', function () {
        Log::spy();
        smsFallbackFakes([Welcome::SMS_URL => Http::response(['status' => 1, 'message' => 'NOT_ENOUGH_CREDIT'], 200)]);
        Welcome::live(['delay_seconds' => 0, 'sms_fallback' => true]);
        $user = smsFallbackAccount();

        smsFallbackRun();

        expect(smsFallbackSend($user)->sms_reason)->toBe('insufficient_credit');
        Log::shouldHaveReceived('error')->with('messaging.welcome.sms_insufficient_credit')->once();
    });

    it('settles an SMS whose worker died by what the ledger says', function (?string $ledger, string $status) {
        smsFallbackFakes();
        Welcome::live(['delay_seconds' => 0, 'sms_fallback' => true]);
        $user = smsFallbackAccount();
        $send = smsFallbackSend($user);
        $send->forceFill([
            'status' => 'failed', 'skip_reason' => 'not_on_whatsapp', 'sms_status' => 'sending', 'sms_attempts' => 1,
        ])->save();
        if ($ledger !== null) {
            MessagingDelivery::create([
                'uuid' => (string) Str::uuid(), 'user_id' => $user->id, 'provider' => 'micropay', 'channel' => 'sms',
                'purpose' => 'account_welcome', 'recipient_masked' => '•••78', 'recipient_hash' => $send->recipient_hash,
                'status' => $ledger,
            ]);
        }
        WhatsappWelcomeSend::whereKey($send->id)->update(['updated_at' => now()->subMinutes(11)]);

        smsFallbackRun();

        expect($send->refresh()->sms_status)->toBe($status);
        expect(smsFallbackSmsRequests())->toHaveCount($status === 'sent' && $ledger === null ? 1 : 0);
    })->with([
        'accepted before it died' => ['accepted', 'sent'],
        'outcome unknown' => ['unknown', 'failed'],
        'never reached Micropay' => [null, 'pending'],
    ]);
});

describe('the caps', function () {
    it('holds the SMS at the platform hourly ceiling and sends it in the next window', function () {
        smsFallbackFakes();
        config(['messaging.account_welcome.max_per_hour' => 1]);
        Welcome::live(['delay_seconds' => 0, 'sms_fallback' => true]);
        $user = smsFallbackAccount();

        // The WhatsApp attempt took the hour's one platform message.
        smsFallbackRun();
        $send = smsFallbackSend($user);
        expect($send->sms_status)->toBe('pending')->and($send->sms_reason)->toBe('capped');

        $this->travel(61)->minutes();
        smsFallbackRun();
        expect($send->refresh()->sms_status)->toBe('sent')
            ->and(smsFallbackSmsRequests())->toHaveCount(1);
    });

    it('counts an SMS against the welcome hourly cap', function () {
        smsFallbackFakes();
        Welcome::live(['delay_seconds' => 0, 'sms_fallback' => true, 'hourly_cap' => 1]);
        $first = smsFallbackAccount();
        smsFallbackRun();
        expect(smsFallbackSend($first)->sms_status)->toBe('sent');

        $second = smsFallbackAccount(phone: '0532345678', attributes: ['email' => 'second@sms-fallback.invalid']);
        smsFallbackRun();

        $held = smsFallbackSend($second);
        expect($held->status)->toBe('pending')->and($held->skip_reason)->toBe('capped');
    });

    it('does not SMS a number another account reached with a welcome lately', function () {
        smsFallbackFakes();
        Welcome::live(['delay_seconds' => 0, 'sms_fallback' => true]);
        $first = smsFallbackAccount();
        smsFallbackRun();
        expect(smsFallbackSend($first)->sms_status)->toBe('sent');

        $second = smsFallbackAccount(attributes: ['email' => 'shared-number@sms-fallback.invalid']);
        smsFallbackRun();

        expect(smsFallbackSend($second)->status)->toBe('skipped')
            ->and(smsFallbackSend($second)->skip_reason)->toBe('duplicate_phone')
            ->and(smsFallbackSmsRequests())->toHaveCount(1);
    });
});

describe('the message', function () {
    it('fits the full sentence into four parts for every seeded rule, and links each video page', function () {
        foreach (WhatsappWelcomeRule::all() as $rule) {
            $intent = $rule->intent === 'default' ? 'general' : $rule->intent;
            $text = WelcomeSms::text('אלכסנדרה', $rule->topic, WelcomeSms::link($rule->video_url, $intent));

            expect($text)->toContain("שמראה איך {$rule->topic}: https://formy.example.test/videos/")
                ->and($text)->toContain("?utm_source=sms&utm_medium=welcome&utm_campaign={$intent}")
                ->and(WelcomeSms::parts($text))->toBeLessThanOrEqual(WelcomeSms::MAX_PARTS);
        }
    });

    it('drops to the short line when the topic would take it past four parts', function () {
        $link = WelcomeSms::link('/video/how-to/registration-form-from-scratch-portrait.2f0fdb8e.mp4', 'general');
        $text = WelcomeSms::text('נועה', str_repeat('מילה ', 24), $link);

        expect($text)->toBe("שלום נועה, ברוכים הבאים ל-Formy! סרטון הדרכה קצר: {$link}")
            ->and(WelcomeSms::parts($text))->toBe(3);
    });

    it('links the library itself for a video that is not a site clip', function (?string $video) {
        expect(WelcomeSms::link($video, 'signing'))
            ->toBe('https://formy.example.test/videos?utm_source=sms&utm_medium=welcome&utm_campaign=signing');
    })->with([
        'another host' => ['https://cdn.example.org/video/how-to/registration-form-from-scratch-portrait.2f0fdb8e.mp4'],
        'plain http' => ['http://formy.example.test/video/how-to/registration-form-from-scratch-portrait.2f0fdb8e.mp4'],
        'not a how-to clip' => ['/video/other/registration-form-from-scratch-portrait.2f0fdb8e.mp4'],
        'no version' => ['/video/how-to/registration-form-from-scratch.mp4'],
        'protocol-relative' => ['//formy.example.test/video/how-to/registration-form-from-scratch-portrait.2f0fdb8e.mp4'],
        'nothing' => [null],
    ]);

    it('reads the slug from a site clip given as a path or on the site URL', function (string $video) {
        expect(WelcomeSms::videoSlug($video))->toBe('send-form-for-signature-whatsapp');
    })->with([
        'vertical cut' => ['/video/how-to/send-form-for-signature-whatsapp-portrait.45e799a4.mp4'],
        'vertical cut on the site URL' => ['https://formy.example.test/video/how-to/send-form-for-signature-whatsapp-portrait.45e799a4.mp4'],
        'landscape cut' => ['/video/how-to/send-form-for-signature-whatsapp.15d1d5a8.mp4'],
    ]);

    it('counts billed parts as UCS-2 does', function (string $text, int $parts) {
        expect(WelcomeSms::parts($text))->toBe($parts);
    })->with([
        'one full part' => [str_repeat('א', 70), 1],
        'just over one' => [str_repeat('א', 71), 2],
        'two full parts' => [str_repeat('א', 134), 2],
        'just over two' => [str_repeat('א', 135), 3],
        'an emoji counts twice' => [str_repeat('א', 69).'👋', 2],
    ]);
});

describe('the admin screen', function () {
    beforeEach(function () {
        Config::set('opnform.admin_emails', ['sms-admin@example.com']);
        Config::set('opnform.moderator_emails', ['sms-moderator@example.com']);
    });

    it('switches the fallback, audits it and shows its readiness and preview', function () {
        $admin = User::factory()->create(['email' => 'sms-admin@example.com', 'name' => 'Dana Admin']);

        $this->actingAs($admin, 'api')->putJson('/admin/whatsapp-welcome/settings', ['sms_fallback' => true])
            ->assertOk()->assertJsonPath('settings.sms_fallback', true);
        expect(AdminAuditLog::where('action', 'whatsapp_welcome.settings.update')->sole()->summary)
            ->toBe('WhatsApp welcome SMS fallback switched on');

        $response = $this->actingAs($admin, 'api')->getJson('/admin/whatsapp-welcome/settings')->assertOk();
        expect($response->json('readiness.sms'))->toBe(['enabled' => true, 'ready' => true])
            ->and(collect($response->json('readiness.checks'))->pluck('key')->all())->toBe(['template', 'sender', 'webhook'])
            ->and($response->json('sms_preview.parts'))->toBe(4)
            ->and($response->json('sms_preview.text'))->toStartWith('שלום Dana, ברוכים הבאים ל-Formy!')
            ->and($response->json('notices.welcome_v2'))->toContain('או ב-SMS');
    });

    it('keeps the switch to admins', function (string $email, int $status) {
        $user = User::factory()->create(['email' => $email]);

        $this->actingAs($user, 'api')->putJson('/admin/whatsapp-welcome/settings', ['sms_fallback' => true])->assertStatus($status);
    })->with([['sms-moderator@example.com', 403], ['nobody@example.com', 403]]);

    it('shows the SMS outcome in the log and in the user detail', function () {
        smsFallbackFakes();
        Welcome::live(['delay_seconds' => 0, 'sms_fallback' => true]);
        $user = smsFallbackAccount();
        smsFallbackRun();
        $admin = User::factory()->create(['email' => 'sms-admin@example.com']);

        $this->actingAs($admin, 'api')->getJson('/admin/whatsapp-welcome/sends?status=sms')->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.status', 'failed')
            ->assertJsonPath('data.0.skip_reason', 'not_on_whatsapp')
            ->assertJsonPath('data.0.sms.status', 'sent')
            ->assertJsonPath('data.0.sms.delivery.status', 'accepted')
            // Reached by SMS: trying WhatsApp again could only welcome them twice.
            ->assertJsonPath('data.0.retryable', false);
        $this->actingAs($admin, 'api')->postJson('/admin/whatsapp-welcome/sends/'.smsFallbackSend($user)->id.'/retry')->assertStatus(409);
        $this->actingAs($admin, 'api')->getJson('/admin/whatsapp-welcome/settings')
            ->assertJsonPath('counts_7d.sms_sent', 1);
        $this->actingAs($admin, 'api')->getJson("/admin/users/{$user->id}")->assertOk()
            ->assertJsonPath('data.whatsapp.consent.notice_version', 'welcome_v2')
            ->assertJsonPath('data.whatsapp.consent.sms', true)
            ->assertJsonPath('data.whatsapp.welcome.sms_status', 'sent');
    });
});
