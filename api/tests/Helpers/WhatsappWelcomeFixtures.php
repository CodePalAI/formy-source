<?php

namespace Tests\Helpers;

use App\Models\Messaging\AccountMessagingConsent;
use App\Models\User;
use App\Services\Messaging\AccountConsent;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\Welcome\WelcomeSettings;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

/**
 * A configured Meta sender, a live welcome and accounts that can receive it,
 * all synthetic. Nothing here talks to Meta: every request is faked.
 */
final class WhatsappWelcomeFixtures
{
    public const TOKEN = 'meta-welcome-fake-token';

    public const MESSAGE_ID = 'wamid.HBgMOTcyNTIyMzQ1Njc4FQIAERgSV0VMQ09NRTE=';

    public const SEND_URL = 'https://graph.facebook.com/v26.0/323456/messages';

    public const SMS_URL = 'https://www.micropay.co.il/extApi/scheduleSms.php';

    public static function configureMeta(array $meta = []): void
    {
        config([
            'app.front_url' => 'https://formy.example.test',
            'opnform.webhooks.allow_private_urls' => true,
            'messaging.driver' => 'log',
            'messaging.default_region' => 'IL',
            'messaging.pilot_workspace_ids' => [],
            'messaging.channels.sms.driver' => null,
            'messaging.channels.sms.enabled' => false,
            'messaging.channels.whatsapp.driver' => 'meta_cloud',
            'messaging.channels.whatsapp.enabled' => true,
            'messaging.meta' => array_merge([
                'access_token' => self::TOKEN,
                'app_secret' => 'meta-welcome-fake-secret',
                'verify_token' => 'meta-welcome-fake-verify',
                'app_id' => '123456',
                'waba_id' => '223456',
                'phone_number_id' => '323456',
                'sender' => '+972533531067',
                'sender_ready' => true,
                'graph_version' => 'v26.0',
                'timeout_seconds' => 10,
                'invitation_template' => null,
                'authentication_template' => null,
                'welcome_template' => 'formy_account_welcome',
                'template_language' => 'he',
                'authentication_enabled' => false,
                'authentication_ttl_seconds' => 60,
                'authentication_ttl_confirmed' => false,
            ], $meta),
        ]);
    }

    /** Micropay as the SMS channel, switched on with an approved sender: the welcome's fallback lane. */
    public static function configureMicropay(array $micropay = []): void
    {
        config([
            'messaging.channels.sms.driver' => 'micropay',
            'messaging.channels.sms.enabled' => true,
            'messaging.micropay' => array_merge([
                'api_token' => 'micropay-welcome-fake-token',
                'sender' => '+972533531067',
                'sender_approved' => true,
                'timeout_seconds' => 10,
            ], $micropay),
        ]);
    }

    /** What Micropay answers for an accepted SMS. */
    public static function smsAccepted(string $taskId = '424242'): \GuzzleHttp\Promise\PromiseInterface
    {
        return Http::response(['status' => 1, 'message' => 'OK', 'data' => ['taskId' => $taskId]], 200);
    }

    public static function live(array $settings = []): WelcomeSettings
    {
        $welcome = app(WelcomeSettings::class);
        $welcome->update(['mode' => WelcomeSettings::MODE_LIVE, ...$settings]);

        return $welcome;
    }

    /**
     * Videos answer HEAD as a small MP4; Meta accepts every message, unless a
     * test fakes something else for the send URL first.
     *
     * @param  array<string, mixed>  $extra
     */
    public static function fakeHttp(array $extra = []): void
    {
        // The test's own stubs first and winning outright: Laravel takes the
        // first pattern that matches, and a repeated key would keep its first
        // position but the last value.
        Http::fake($extra + [
            'https://formy.example.test/video/*' => Http::response('', 200, [
                'Content-Type' => 'video/mp4', 'Content-Length' => '1227211',
            ]),
            // A message id of its own for every accepted send, as Meta gives.
            self::SEND_URL => fn () => Http::response(['messages' => [['id' => self::messageId()]]], 200),
        ]);
    }

    public static function messageId(): string
    {
        return 'wamid.HBgMOTcyNTIyMzQ1Njc4FQIAERgS'.Str::random(16).'=';
    }

    public static function account(array $attributes = [], string $phone = '+972522345678', bool $consent = true, string $notice = 'welcome_v1'): User
    {
        $user = User::factory()->create(['name' => 'Noa Levi', ...$attributes]);
        $user->forceFill(['phone' => $phone, 'phone_added_at' => now()])->save();

        if ($consent) {
            app(AccountConsent::class)->record($user, PhoneNumber::parse($phone), $notice, AccountMessagingConsent::SOURCE_REGISTER);
        }

        return $user->refresh();
    }
}
