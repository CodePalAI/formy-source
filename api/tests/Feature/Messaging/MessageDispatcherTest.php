<?php

use App\Services\Messaging\Drivers\LogProvider;
use App\Services\Messaging\Drivers\NullProvider;
use App\Services\Messaging\Drivers\TwilioProvider;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/*
|--------------------------------------------------------------------------
| Outbound messaging
|--------------------------------------------------------------------------
|
| Israeli recipients answer WhatsApp and ignore email, so this is the channel
| that decides whether a signing chain moves. Two properties matter more than
| the sending itself:
|
| 1. A deployment with no credentials must degrade to "nothing was sent, and
|    we said so" — never throw mid-chain, never appear to have delivered.
| 2. A permanent failure (bad number) and a transient one (provider blip) must
|    be distinguishable, because the first should fall back to email forever
|    and the second must not downgrade the recipient's channel after one blip.
|
*/

function outbound(string $channel = OutboundMessage::CHANNEL_SMS): OutboundMessage
{
    return new OutboundMessage(
        to: PhoneNumber::parse('0522345678', 'IL'),
        channel: $channel,
        body: 'מסמך ממתין לחתימתך',
    );
}

it('ships a config default of log so a fresh checkout exercises the full path', function () {
    // Mirrors FORMY_SIGNATURE_SEAL_DRIVER: an install with no credentials
    // still runs channel selection and template rendering end to end, and a
    // developer can read the exact text that would have been sent.
    expect(require __DIR__ . '/../../../config/messaging.php')
        ->toHaveKey('driver')
        ->and(MessageDispatcher::resolveProvider())->toBeInstanceOf(LogProvider::class);
})->skip(
    fn () => env('FORMY_MESSAGING_DRIVER') !== null,
    'FORMY_MESSAGING_DRIVER is set in this environment.'
);

it('falls back to off, not to log, when the driver is explicitly empty', function (mixed $driver) {
    // The safety-critical case. LogProvider reports delivered=true, so a
    // misconfigured deployment resolving to it would mark every participant
    // "notified" while nothing was sent. Off is the honest failure.
    config(['messaging.driver' => $driver]);

    $provider = MessageDispatcher::resolveProvider();

    expect($provider)->toBeInstanceOf(NullProvider::class)
        ->and($provider->supports(OutboundMessage::CHANNEL_SMS))->toBeFalse();
})->with([null, '']);

it('selects the driver named in config', function (string $driver, string $class) {
    config(['messaging.driver' => $driver]);

    expect(MessageDispatcher::resolveProvider())->toBeInstanceOf($class);
})->with([
    ['log', LogProvider::class],
    ['null', NullProvider::class],
    ['twilio', TwilioProvider::class],
]);

it('reports the channel unavailable rather than throwing when switched off', function () {
    config(['messaging.driver' => 'null']);

    $result = MessageDispatcher::make()->send(outbound());

    expect($result->delivered)->toBeFalse()
        ->and($result->errorCode)->toBe('channel_unavailable')
        ->and($result->retryable)->toBeFalse();
});

it('refuses a channel Twilio has no sender configured for', function () {
    config([
        'messaging.driver' => 'twilio',
        'messaging.twilio.account_sid' => 'AC123',
        'messaging.twilio.auth_token' => 'secret',
        'messaging.twilio.sms_from' => '+15550000000',
        'messaging.twilio.whatsapp_from' => null,
    ]);

    $dispatcher = MessageDispatcher::make();

    expect($dispatcher->supports(OutboundMessage::CHANNEL_SMS))->toBeTrue()
        ->and($dispatcher->supports(OutboundMessage::CHANNEL_WHATSAPP))->toBeFalse();
});

it('treats missing credentials as unsupported rather than attempting a send', function () {
    config([
        'messaging.driver' => 'twilio',
        'messaging.twilio.account_sid' => null,
        'messaging.twilio.auth_token' => null,
    ]);

    Http::fake();

    $result = MessageDispatcher::make()->send(outbound());

    expect($result->delivered)->toBeFalse()
        ->and($result->errorCode)->toBe('channel_unavailable');

    Http::assertNothingSent();
});

describe('twilio', function () {
    beforeEach(function () {
        config([
            'messaging.driver' => 'twilio',
            'messaging.twilio.account_sid' => 'AC123',
            'messaging.twilio.auth_token' => 'secret',
            'messaging.twilio.sms_from' => '+15550000000',
            'messaging.twilio.whatsapp_from' => '+15551111111',
            'messaging.twilio.whatsapp_template_sid' => null,
            'messaging.twilio.status_callback_url' => null,
        ]);
    });

    it('sends an SMS and returns the provider message id', function () {
        Http::fake(['api.twilio.com/*' => Http::response(['sid' => 'SM999'], 201)]);

        $result = MessageDispatcher::make()->send(outbound());

        expect($result->delivered)->toBeTrue()
            ->and($result->providerMessageId)->toBe('SM999');

        Http::assertSent(function ($request) {
            return $request['To'] === '+972522345678'
                && $request['From'] === '+15550000000'
                && ! str_contains($request['To'], 'whatsapp:');
        });
    });

    it('prefixes both ends of a WhatsApp message', function () {
        Http::fake(['api.twilio.com/*' => Http::response(['sid' => 'SM1'], 201)]);

        MessageDispatcher::make()->send(outbound(OutboundMessage::CHANNEL_WHATSAPP));

        Http::assertSent(fn ($request) => $request['To'] === 'whatsapp:+972522345678'
            && $request['From'] === 'whatsapp:+15551111111');
    });

    it('tolerates a whatsapp_from that already carries the prefix', function () {
        // The single most common Twilio misconfiguration. Left unhandled it
        // produces "whatsapp:whatsapp:+972..." and an error that never
        // mentions the duplication.
        config(['messaging.twilio.whatsapp_from' => 'whatsapp:+15551111111']);

        Http::fake(['api.twilio.com/*' => Http::response(['sid' => 'SM1'], 201)]);

        MessageDispatcher::make()->send(outbound(OutboundMessage::CHANNEL_WHATSAPP));

        Http::assertSent(fn ($request) => $request['From'] === 'whatsapp:+15551111111');
    });

    it('sends the approved template when WhatsApp needs one', function () {
        // Business-initiated WhatsApp outside the 24h window is rejected as
        // 63016 without a template, and a signing invitation is always
        // business-initiated.
        config(['messaging.twilio.whatsapp_template_sid' => 'HX123']);

        Http::fake(['api.twilio.com/*' => Http::response(['sid' => 'SM1'], 201)]);

        $message = new OutboundMessage(
            to: PhoneNumber::parse('0522345678', 'IL'),
            channel: OutboundMessage::CHANNEL_WHATSAPP,
            body: 'fallback',
            templateVariables: ['1' => 'דנה', '2' => 'הסכם העסקה'],
        );

        MessageDispatcher::make()->send($message);

        Http::assertSent(function ($request) {
            $vars = json_decode($request['ContentVariables'], true);

            return $request['ContentSid'] === 'HX123'
                // Hebrew must survive the round trip unescaped.
                && $vars['1'] === 'דנה';
        });
    });

    it('marks a bad number permanent so the chain falls back to email for good', function () {
        Http::fake(['api.twilio.com/*' => Http::response([
            'code' => 21211,
            'message' => "The 'To' number is not a valid phone number.",
        ], 400)]);

        $result = MessageDispatcher::make()->send(outbound());

        expect($result->delivered)->toBeFalse()
            ->and($result->retryable)->toBeFalse()
            ->and($result->errorCode)->toBe('21211');
    });

    it('marks throttling and outages retryable so one blip does not downgrade the recipient', function (int $status) {
        Http::fake(['api.twilio.com/*' => Http::response(['message' => 'later'], $status)]);

        expect(MessageDispatcher::make()->send(outbound())->retryable)->toBeTrue();
    })->with([429, 500, 503]);

    it('marks a credentials error permanent, because it will not fix itself', function () {
        Http::fake(['api.twilio.com/*' => Http::response(['code' => 20003], 401)]);

        expect(MessageDispatcher::make()->send(outbound())->retryable)->toBeFalse();
    });
});

describe('spend ceiling', function () {
    beforeEach(function () {
        config([
            'messaging.driver' => 'log',
            'messaging.abuse.max_messages_per_workspace_per_hour' => 2,
        ]);

        Cache::flush();
    });

    it('stops a workspace once it exhausts the hourly ceiling', function () {
        // Tighter than the email cap on purpose: a recipient taken from a form
        // answer lets a stranger choose who we pay to message.
        $dispatcher = MessageDispatcher::make();

        expect($dispatcher->send(outbound(), 7)->delivered)->toBeTrue()
            ->and($dispatcher->send(outbound(), 7)->delivered)->toBeTrue();

        $blocked = $dispatcher->send(outbound(), 7);

        expect($blocked->delivered)->toBeFalse()
            ->and($blocked->errorCode)->toBe('rate_limited')
            // The window resets, so this must not permanently downgrade the
            // recipient's chosen channel.
            ->and($blocked->retryable)->toBeTrue();
    });

    it('counts each workspace separately', function () {
        $dispatcher = MessageDispatcher::make();

        $dispatcher->send(outbound(), 7);
        $dispatcher->send(outbound(), 7);

        expect($dispatcher->send(outbound(), 8)->delivered)->toBeTrue();
    });

    it('does not cap system messages that belong to no workspace', function () {
        $dispatcher = MessageDispatcher::make();

        foreach (range(1, 5) as $ignored) {
            expect($dispatcher->send(outbound(), null)->delivered)->toBeTrue();
        }
    });
});

/*
| What the editor is told
|
| The feature-flags payload answers one question: can this deployment actually
| put a message on a phone. The log driver accepts every channel and delivers
| none of them, and it is also the default when FORMY_MESSAGING_DRIVER is
| unset — so reporting it as available would tell a production box with no
| credentials that WhatsApp works while nothing is sent.
*/

it('does not advertise a channel the log driver only pretends to send', function () {
    config(['messaging.driver' => 'log']);

    $flags = $this->getJson('/content/feature-flags')->assertOk()->json('messaging');

    expect($flags['provider'])->toBe('log')
        ->and($flags['sms'])->toBeFalse()
        ->and($flags['whatsapp'])->toBeFalse();
});

it('advertises the channels a configured provider can reach', function () {
    config([
        'messaging.driver' => 'twilio',
        'messaging.twilio.account_sid' => 'AC123',
        'messaging.twilio.auth_token' => 'secret',
        'messaging.twilio.whatsapp_from' => '+15551111111',
        // No SMS sender configured, so SMS must stay false while WhatsApp
        // goes true — the payload is per channel, not per provider.
        'messaging.twilio.sms_from' => null,
    ]);

    $flags = $this->getJson('/content/feature-flags')->assertOk()->json('messaging');

    expect($flags['whatsapp'])->toBeTrue()
        ->and($flags['sms'])->toBeFalse();
});
