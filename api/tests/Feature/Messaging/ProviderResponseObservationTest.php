<?php

use App\Services\Messaging\Drivers\GreenApiProvider;
use App\Services\Messaging\Drivers\TwilioProvider;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;

beforeEach(function () {
    config([
        'messaging.twilio.account_sid' => 'AC'.str_repeat('1', 32),
        'messaging.twilio.auth_token' => 'fixture-secret',
        'messaging.twilio.sms_from' => '+15551230000',
        'messaging.green_api.api_url' => 'https://7107.api.greenapi.com',
        'messaging.green_api.instance_id' => '710722723532',
        'messaging.green_api.api_token' => 'fixture-secret',
    ]);
});

it('records the actual legacy HTTP facts without changing ordinary public outcomes', function (string $provider, int $status, array $payload) {
    Http::fake(['*' => Http::response($payload, $status)]);
    $driver = $provider === 'twilio' ? new TwilioProvider() : new GreenApiProvider();
    $message = new OutboundMessage(
        PhoneNumber::parse('+972506793057'),
        $provider === 'twilio' ? 'sms' : 'whatsapp',
        'ordinary message',
    );
    $result = $driver->send($message);
    $observation = $result->providerResponseObservation();
    expect($observation->httpStatus)->toBe($status)
        ->and($observation->acknowledgementWasString)->toBe(false)
        ->and($result->delivered)->toBe($status === 200)
        ->and($result->providerResponseObservation())->toBe($observation)
        ->and(array_keys($result->toAudit()))->not->toContain('http_status', 'acknowledgement_was_string');
    if ($status === 200) {
        expect($result->providerMessageId)->toBe('1');
    }
    Http::assertSentCount(1);
})->with([
    ['twilio', 200, ['sid' => true]],
    ['green_api', 200, ['idMessage' => true]],
    ['twilio', 500, ['code' => 21610]],
    ['twilio', 408, ['code' => 21610]],
    ['green_api', 500, ['message' => 'ordinary rejection']],
]);

it('does not invent an HTTP observation for a connection failure', function () {
    Http::fake(static fn () => throw new ConnectionException('ordinary connection failure'));
    $result = (new TwilioProvider())->send(new OutboundMessage(PhoneNumber::parse('+972506793057'), 'sms', 'ordinary'));
    expect($result->providerResponseObservation())->toBeNull()
        ->and($result->retryable)->toBeTrue()
        ->and($result->errorMessage)->toBe('ordinary connection failure');
});
