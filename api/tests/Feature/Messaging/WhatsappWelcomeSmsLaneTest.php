<?php

use App\Models\Messaging\AccountMessagingConsent;
use App\Models\Messaging\MessagingSuppression;
use App\Models\Messaging\WhatsappWelcomeRule;
use App\Models\User;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use App\Services\Messaging\Welcome\WelcomeSms;
use App\Services\Messaging\Welcome\WhatsappWelcome;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Tests\Helpers\WhatsappWelcomeFixtures as Welcome;

/*
 * The welcome_v2 notice names SMS, and only it grants the welcome on SMS. The
 * platform lane sends an account welcome by SMS through Micropay under that
 * permission, without workspace billing or pilot. Every request is faked.
 */

beforeEach(function () {
    Notification::fake();
    Welcome::configureMeta();
    Welcome::configureMicropay();
    Http::preventStrayRequests();
    Cache::flush();
    config(['formy.allow_public_registration' => true, 'formy.registration_phone' => 'required']);
    test()->travelTo(CarbonImmutable::parse('2026-10-13 10:00', 'Asia/Jerusalem'));
});

/** An account that gave its number on the phone step under the given notice. */
function smsLaneAccount(string $notice): User
{
    $user = User::factory()->create(['name' => 'Noa Levi']);
    test()->actingAs($user, 'api')->postJson('/user/phone', ['phone' => '0522345678', 'whatsapp_notice' => $notice])->assertSuccessful();

    return $user->refresh();
}

describe('the notice and the flag', function () {
    it('records SMS permission only under the notice that names SMS', function (string $notice, array $channels) {
        $user = smsLaneAccount($notice);

        expect(AccountMessagingConsent::where('user_id', $user->id)->orderBy('channel')->pluck('notice_version', 'channel')->all())
            ->toBe(array_fill_keys($channels, $notice));
    })->with([
        'welcome_v2' => ['welcome_v2', ['sms', 'whatsapp']],
        'welcome_v1' => ['welcome_v1', ['whatsapp']],
        'contact_v1' => ['contact_v1', []],
    ]);

    it('keeps the video wording for a landline under either welcome notice', function (string $notice) {
        app()->setLocale('he');
        $user = User::factory()->create();

        $this->actingAs($user, 'api')->postJson('/user/phone', ['phone' => '02-6234567', 'whatsapp_notice' => $notice])
            ->assertStatus(422)
            ->assertJsonPath('errors.phone', ['זה נראה כמו מספר קווי. כדי לקבל את הסרטון בוואטסאפ צריך מספר נייד.']);
    })->with(['welcome_v1', 'welcome_v2']);

    it('publishes the fallback only while the welcome is live, it is switched on and Micropay can send', function (array $settings, array $config, bool $flag) {
        Welcome::live($settings);
        config($config);

        expect(app(WhatsappWelcome::class)->smsFallbackLive())->toBe($flag);
        $this->getJson('/content/feature-flags')->assertOk()
            ->assertJsonPath('auth.whatsapp_welcome', ($settings['mode'] ?? 'live') === 'live')
            ->assertJsonPath('auth.welcome_sms_fallback', $flag);
    })->with([
        'all on' => [['sms_fallback' => true], [], true],
        'switch off' => [['sms_fallback' => false], [], false],
        'welcome off' => [['mode' => 'off', 'sms_fallback' => true], [], false],
        'Micropay off' => [['sms_fallback' => true], ['messaging.channels.sms.enabled' => false], false],
        'Micropay sender not approved' => [['sms_fallback' => true], ['messaging.micropay.sender_approved' => false], false],
    ]);
});

describe('the platform lane on SMS', function () {
    it('needs the account\'s own SMS permission, not its WhatsApp one', function () {
        Http::fake([Welcome::SMS_URL => Welcome::smsAccepted()]);
        $user = Welcome::account(notice: 'welcome_v1');
        $rule = WhatsappWelcomeRule::where('is_default', true)->sole();

        $result = MessageDispatcher::make()->send(WelcomeSms::message($rule, PhoneNumber::parse($user->phone), $user->name, 'general', [
            'user_id' => $user->id,
        ]));

        expect($result->errorCode)->toBe('consent_missing');
        Http::assertNothingSent();
    });

    it('sends without a workspace, pilot or plan credit and checks the SMS opt-out list', function (bool $suppressed) {
        Http::fake([Welcome::SMS_URL => Welcome::smsAccepted()]);
        config(['messaging.pilot_workspace_ids' => [], 'messaging.channels.sms.all_workspaces' => false]);
        $user = Welcome::account(notice: 'welcome_v2');
        if ($suppressed) {
            MessagingSuppression::create([
                'channel' => 'sms', 'recipient_hash' => RecipientConsent::fingerprint(PhoneNumber::parse($user->phone)), 'last_opt_out_at' => now(),
            ]);
        }
        $rule = WhatsappWelcomeRule::where('is_default', true)->sole();

        $result = MessageDispatcher::make()->send(WelcomeSms::message($rule, PhoneNumber::parse($user->phone), $user->name, 'general', [
            'user_id' => $user->id,
        ]));

        expect($result->accepted)->toBe(! $suppressed)
            ->and($result->errorCode)->toBe($suppressed ? 'recipient_opted_out' : null);
        Http::assertSentCount($suppressed ? 0 : 1);
    })->with(['allowed' => [false], 'opted out' => [true]]);
});
