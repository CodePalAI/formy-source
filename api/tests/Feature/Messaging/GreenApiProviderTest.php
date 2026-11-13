<?php

use App\Services\Messaging\Drivers\GreenApiProvider;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;

/*
|--------------------------------------------------------------------------
| GREEN-API WhatsApp driver
|--------------------------------------------------------------------------
|
| Two things here are worth more than the happy path.
|
| The API token is a *path segment* of every request URL, so it appears
| verbatim inside connection-exception messages. Those messages end up in logs
| and in audit rows, so the driver must redact it — a leaked live WhatsApp
| credential is the worst outcome this file can have.
|
| And GREEN-API answers 200 for a request it understood but did not queue. A
| driver that reads "200" as "sent" would mark a signer notified when nothing
| left the building, which is exactly the silent failure the messaging layer
| exists to prevent.
|
*/

const GREEN_API_TOKEN = 'tok_live_should_never_be_logged';

function greenApiConfig(array $overrides = []): void
{
    config()->set('messaging.green_api', array_merge([
        'api_url' => 'https://7107.api.greenapi.com',
        'media_url' => 'https://7107.media.greenapi.com',
        'instance_id' => '710722723532',
        'api_token' => GREEN_API_TOKEN,
        'timeout_seconds' => 10,
    ], $overrides));
}

function greenApiMessage(string $channel = OutboundMessage::CHANNEL_WHATSAPP): OutboundMessage
{
    return new OutboundMessage(
        to: PhoneNumber::parse('0506793057', 'IL'),
        channel: $channel,
        body: 'מסמך ממתין לחתימתך',
    );
}

it('is selectable through the messaging driver config', function (string $driver) {
    greenApiConfig();
    config()->set('messaging.driver', $driver);

    expect(MessageDispatcher::resolveProvider())->toBeInstanceOf(GreenApiProvider::class);
})->with(['green_api', 'greenapi']);

it('sends WhatsApp text to the c.us chat id for the number', function () {
    greenApiConfig();
    Http::fake([
        '*' => Http::response(['idMessage' => 'BAE5F4886F6F2D05'], 200),
    ]);

    $result = (new GreenApiProvider())->send(greenApiMessage());

    expect($result->delivered)->toBeTrue()
        ->and($result->providerMessageId)->toBe('BAE5F4886F6F2D05')
        ->and($result->provider)->toBe('green_api');

    Http::assertSent(function ($request) {
        return $request->url() === 'https://7107.api.greenapi.com/waInstance710722723532/sendMessage/' . GREEN_API_TOKEN
            // No leading "+", and the individual-chat suffix rather than @g.us.
            && $request['chatId'] === '972506793057@c.us'
            && $request['message'] === 'מסמך ממתין לחתימתך';
    });
});

it('reports SMS as unsupported rather than pretending, because GREEN-API is WhatsApp only', function () {
    greenApiConfig();

    $provider = new GreenApiProvider();

    expect($provider->supports(OutboundMessage::CHANNEL_WHATSAPP))->toBeTrue()
        ->and($provider->supports(OutboundMessage::CHANNEL_SMS))->toBeFalse();

    Http::fake();
    $result = $provider->send(greenApiMessage(OutboundMessage::CHANNEL_SMS));

    expect($result->delivered)->toBeFalse()
        ->and($result->errorCode)->toBe('channel_unavailable');

    Http::assertNothingSent();
});

it('treats missing credentials as an unavailable channel and never calls out', function (string $missing) {
    greenApiConfig([$missing => null]);
    Http::fake();

    $result = (new GreenApiProvider())->send(greenApiMessage());

    expect($result->delivered)->toBeFalse()
        ->and($result->errorCode)->toBe('channel_unavailable');

    Http::assertNothingSent();
})->with(['api_url', 'instance_id', 'api_token']);

it('does not report delivery when a 200 carries no idMessage', function () {
    greenApiConfig();
    Http::fake(['*' => Http::response([], 200)]);

    $result = (new GreenApiProvider())->send(greenApiMessage());

    expect($result->delivered)->toBeFalse()
        ->and($result->errorCode)->toBe('missing_message_id')
        // Worth another attempt: the request was well-formed.
        ->and($result->retryable)->toBeTrue();
});

it('marks quota, auth and malformed-request failures permanent so the caller falls back to email', function (int $status) {
    greenApiConfig();
    Http::fake(['*' => Http::response(['message' => 'nope'], $status)]);

    $result = (new GreenApiProvider())->send(greenApiMessage());

    expect($result->delivered)->toBeFalse()
        ->and($result->retryable)->toBeFalse()
        ->and($result->errorCode)->toBe((string) $status);
})->with([400, 401, 403, 404, 466]);

it('marks throttling and provider outages retryable so one blip does not downgrade the channel', function (int $status) {
    greenApiConfig();
    Http::fake(['*' => Http::response(['message' => 'later'], $status)]);

    expect((new GreenApiProvider())->send(greenApiMessage())->retryable)->toBeTrue();
})->with([429, 499, 500, 502, 504]);

it('redacts the api token out of a rejection body before it reaches an audit row', function () {
    greenApiConfig();
    // GREEN-API echoes the requested URL in some error payloads, which puts the
    // token — a path segment — straight into whatever we persist.
    Http::fake(['*' => Http::response(
        'bad request for /waInstance710722723532/sendMessage/' . GREEN_API_TOKEN,
        400
    )]);

    $result = (new GreenApiProvider())->send(greenApiMessage());

    expect($result->errorMessage)->not->toContain(GREEN_API_TOKEN)
        ->and($result->errorMessage)->toContain('[redacted]')
        ->and(json_encode($result->toAudit()))->not->toContain(GREEN_API_TOKEN);
});

it('redacts the api token out of a connection failure and keeps it retryable', function () {
    greenApiConfig();
    Http::fake(fn () => throw new ConnectionException(
        'cURL error 28: timeout for https://7107.api.greenapi.com/waInstance710722723532/sendMessage/' . GREEN_API_TOKEN
    ));

    $result = (new GreenApiProvider())->send(greenApiMessage());

    expect($result->delivered)->toBeFalse()
        ->and($result->retryable)->toBeTrue()
        ->and($result->errorCode)->toBe('connection_failed')
        ->and($result->errorMessage)->not->toContain(GREEN_API_TOKEN)
        ->and(json_encode($result->toAudit()))->not->toContain(GREEN_API_TOKEN);
});

it('tolerates a trailing slash on the configured api url', function () {
    greenApiConfig(['api_url' => 'https://7107.api.greenapi.com/']);
    Http::fake(['*' => Http::response(['idMessage' => 'x'], 200)]);

    (new GreenApiProvider())->send(greenApiMessage());

    Http::assertSent(fn ($request) => ! str_contains($request->url(), '//waInstance'));
});
