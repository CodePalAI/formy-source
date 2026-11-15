<?php

use App\Services\Messaging\Drivers\MicropayProvider;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

const MICROPAY_FAKE_TOKEN = 'micropay-fake-token-not-for-production';
const MICROPAY_FAKE_LINK = 'https://example.test/signing/fixture?signature=fake-private-signature';

function micropayProviderConfig(array $overrides = []): void
{
    config([
        'messaging.driver' => 'log',
        'messaging.default_region' => 'IL',
        'messaging.channels.sms.driver' => 'micropay',
        'messaging.channels.sms.enabled' => true,
        'messaging.channels.whatsapp.driver' => null,
        'messaging.channels.whatsapp.enabled' => false,
        'messaging.micropay' => array_merge([
            'api_token' => MICROPAY_FAKE_TOKEN,
            'sender' => '+972533531067',
            'sender_approved' => true,
            'timeout_seconds' => 10,
        ], $overrides),
    ]);
}

function micropayProviderMessage(array $overrides = []): OutboundMessage
{
    return new OutboundMessage(...array_merge([
        'to' => PhoneNumber::parse('0522345678', 'IL'),
        'channel' => OutboundMessage::CHANNEL_SMS,
        'body' => 'שלום רות, מסמך ממתין לחתימתך: '.MICROPAY_FAKE_LINK,
        'templateSid' => 'legacy-template-not-for-micropay',
        'templateVariables' => ['1' => 'private-legacy-variable'],
        'context' => ['private' => 'private-context-not-for-provider'],
    ], $overrides));
}

beforeEach(function () {
    micropayProviderConfig();
    Http::preventStrayRequests();
    Log::spy();
});

it('posts exact Micropay JSON and preserves Hebrew and the original phone value', function (string $raw, string $region, string $recipient) {
    Http::fake(['*' => Http::response(['status' => 1, 'message' => 'OK', 'data' => ['taskId' => '123456']], 200)]);
    $phone = PhoneNumber::parse($raw, $region);
    $original = [$phone->e164, $phone->national, $phone->region, $phone->smsCapable];
    $message = micropayProviderMessage(['to' => $phone]);

    $result = (new MicropayProvider())->send($message);

    expect($result->provider)->toBe('micropay')
        ->and($result->accepted)->toBeTrue()
        ->and($result->delivered)->toBeFalse()
        ->and($result->status)->toBe('accepted')
        ->and($result->providerMessageId)->toBe('123456')
        ->and($result->retryable)->toBeFalse()
        ->and([$phone->e164, $phone->national, $phone->region, $phone->smsCapable])->toBe($original);

    Http::assertSentCount(1);
    Http::assertSent(fn ($request) => $request->method() === 'POST'
        && $request->url() === 'https://www.micropay.co.il/extApi/scheduleSms.php'
        && $request->hasHeader('Content-Type', 'application/json')
        && $request->data() === [
            'token' => MICROPAY_FAKE_TOKEN,
            'from' => '0533531067',
            'msg' => $message->body,
            'list' => $recipient,
        ]);
    Log::shouldNotHaveReceived('warning');
    Log::shouldNotHaveReceived('info');
    Log::shouldNotHaveReceived('debug');
})->with([
    'Israeli national' => ['0522345678', 'IL', '0522345678'],
    'Israeli formatted' => ['052-234-5678', 'IL', '0522345678'],
    'Israeli E164' => ['+972522345678', 'IL', '0522345678'],
    'Israeli country code' => ['972522345678', 'IL', '0522345678'],
    'international' => ['+14155552671', 'US', '14155552671'],
]);

it('accepts only the documented success code and flag with a positive numeric campaign id', function (mixed $status, mixed $id) {
    Http::fake(['*' => Http::response(['status' => $status, 'message' => 'OK', 'data' => ['taskId' => $id]], 200)]);

    $result = (new MicropayProvider())->send(micropayProviderMessage());

    expect($result->accepted)->toBeTrue()
        ->and($result->delivered)->toBeFalse()
        ->and($result->providerMessageId)->toBe((string) $id);
})->with([
    [1, '123456'],
    ['1', 123456],
]);

it('normalizes approved numeric senders without inventing a fallback sender', function (string $sender, string $expected) {
    micropayProviderConfig(['sender' => $sender]);
    Http::fake(['*' => Http::response(['status' => 1, 'message' => 'OK', 'data' => ['taskId' => 123456]], 200)]);

    expect((new MicropayProvider())->send(micropayProviderMessage())->accepted)->toBeTrue();

    Http::assertSent(fn ($request) => $request['from'] === $expected);
})->with([
    ['+972533531067', '0533531067'],
    ['0533531067', '0533531067'],
    ['053-353 1067', '0533531067'],
    ['+14155552671', '14155552671'],
    ['Formy', 'Formy'],
    ['Formy 2+*', 'Formy 2+*'],
    ['AB', 'AB'],
    ['*1234', '*1234'],
]);

it('refuses invalid or unspecified Micropay sender formats', function (mixed $sender) {
    micropayProviderConfig(['sender' => $sender]);
    Http::fake();
    $provider = new MicropayProvider();

    expect($provider->supports('sms'))->toBeFalse()
        ->and($provider->send(micropayProviderMessage())->status)->toBe('unavailable');
    Http::assertNothingSent();
})->with([
    [null], [''], ['123'], ['+97253353106'], ['Formy_sender'], ['FormySenderTooLong'],
    ['F'], ['פורמי'], ["Formy\n"], [' Formy'], ['***'], [false], [[]],
]);

it('keeps Micropay unavailable when credentials approval or the SMS gate are missing', function (string $key, mixed $value) {
    config([$key => $value, 'messaging.channels.whatsapp.enabled' => true]);
    Http::fake();
    $provider = new MicropayProvider();

    expect($provider->supports('sms'))->toBeFalse()
        ->and($provider->send(micropayProviderMessage())->errorCode)->toBe('channel_unavailable');
    Http::assertNothingSent();
})->with([
    ['messaging.channels.sms.enabled', false],
    ['messaging.channels.sms.enabled', null],
    ['messaging.channels.sms.enabled', 'false'],
    ['messaging.micropay.api_token', null],
    ['messaging.micropay.api_token', '   '],
    ['messaging.micropay.api_token', []],
    ['messaging.micropay.sender', null],
    ['messaging.micropay.sender_approved', false],
    ['messaging.micropay.sender_approved', null],
    ['messaging.micropay.sender_approved', 'true'],
]);

it('selects Micropay for SMS without enabling WhatsApp or allowing a wrong-channel send', function (string $channel) {
    config(['messaging.channels.whatsapp.driver' => 'micropay', 'messaging.channels.whatsapp.enabled' => true]);
    Http::fake();
    $provider = MessageDispatcher::resolveProvider('sms');

    expect($provider)->toBeInstanceOf(MicropayProvider::class)
        ->and(config('messaging.driver'))->toBe('log')
        ->and($provider->supports('sms'))->toBeTrue()
        ->and($provider->supports($channel))->toBeFalse()
        ->and($provider->send(micropayProviderMessage(['channel' => $channel]))->status)->toBe('unavailable');
    Http::assertNothingSent();
})->with(['whatsapp', 'email', 'SMS', '']);

it('refuses a landline directly even when the dispatcher was bypassed', function () {
    Http::fake();
    $phone = PhoneNumber::parse('03-555-1234', 'IL');

    expect($phone->smsCapable)->toBeFalse()
        ->and((new MicropayProvider())->send(micropayProviderMessage(['to' => $phone]))->errorCode)
        ->toBe('phone_not_sms_capable');
    Http::assertNothingSent();
});

it('rejects blank invalid UTF8 and oversized SMS rather than truncating a code or link', function (string $body) {
    Http::fake();

    $result = (new MicropayProvider())->send(micropayProviderMessage(['body' => $body]));

    expect($result->accepted)->toBeFalse()
        ->and($result->errorCode)->toBe('invalid_body')
        ->and($result->retryable)->toBeFalse();
    Http::assertNothingSent();
})->with([
    'empty' => [''],
    'whitespace' => [" \r\n\t"],
    'Unicode whitespace' => ["\u{00A0}\u{2003}"],
    'invalid UTF8' => ["\xC3\x28"],
    'oversized Hebrew' => [str_repeat('א', 1001)],
    'oversized signed link' => [str_repeat('a', 1000).MICROPAY_FAKE_LINK],
]);

it('preserves exactly one thousand Hebrew characters', function () {
    Http::fake(['*' => Http::response(['status' => 1, 'message' => 'OK', 'data' => ['taskId' => 123456]], 200)]);
    $body = str_repeat('א', 1000);

    expect((new MicropayProvider())->send(micropayProviderMessage(['body' => $body]))->accepted)->toBeTrue();
    Http::assertSent(fn ($request) => $request['msg'] === $body);
});

it('never submits an expired SMS or authentication code', function (int $offset, string $purpose) {
    $this->travelTo(now()->startOfSecond());
    Http::fake();

    $result = (new MicropayProvider())->send(micropayProviderMessage([
        'purpose' => $purpose,
        'expiresAt' => now()->toImmutable()->addSeconds($offset),
    ]));

    expect($result->errorCode)->toBe('message_expired')
        ->and($result->retryable)->toBeFalse();
    Http::assertNothingSent();
})->with([
    [-1, OutboundMessage::PURPOSE_INVITATION],
    [0, OutboundMessage::PURPOSE_INVITATION],
    [-1, OutboundMessage::PURPOSE_AUTHENTICATION],
    [0, OutboundMessage::PURPOSE_AUTHENTICATION],
]);

it('treats HTTP 200 status zero as rejection without sender fallback or sensitive audit data', function (mixed $status) {
    $private = [MICROPAY_FAKE_TOKEN, '629481', '+972522345678', MICROPAY_FAKE_LINK, 'private-context-not-for-provider'];
    Http::fake(['*' => Http::response([
        'status' => $status,
        'data' => ['taskId' => 'not-accepted', 'description' => 'Sender not approved: '.implode(' ', $private)],
    ], 200)]);

    $result = (new MicropayProvider())->send(micropayProviderMessage(['body' => implode(' ', $private)]));

    expect($result->status)->toBe('failed')
        ->and($result->accepted)->toBeFalse()
        ->and($result->delivered)->toBeFalse()
        ->and($result->retryable)->toBeFalse()
        ->and($result->errorCode)->toBe('provider_rejected');
    foreach ($private as $value) {
        expect(json_encode($result->toAudit()))->not->toContain($value);
    }
    Http::assertSentCount(1);
    Http::assertSent(fn ($request) => $request['from'] === '0533531067');
    Log::shouldHaveReceived('warning')->once()->with('messaging.micropay.rejected', [
        'status' => 200, 'error_code' => 'provider_rejected',
    ]);
    foreach (['emergency', 'alert', 'critical', 'error', 'notice', 'info', 'debug', 'log'] as $level) {
        Log::shouldNotHaveReceived($level);
    }
})->with([0, '0']);

it('treats an explicit insufficient-credit result as rejection even when the status flag is one', function () {
    Http::fake(['*' => Http::response(['status' => 1, 'message' => 'NOT_ENOUGH_CREDIT'], 200)]);

    $result = (new MicropayProvider())->send(micropayProviderMessage());

    expect($result->status)->toBe('failed')
        ->and($result->accepted)->toBeFalse()
        ->and($result->errorCode)->toBe('insufficient_credit')
        ->and($result->providerMessageId)->toBeNull();
    Http::assertSentCount(1);
});

it('holds an ambiguous Micropay success for reconciliation without claiming delivery or retrying', function (mixed $body, string $error) {
    Http::fake(['*' => Http::response($body, 200)]);

    $result = (new MicropayProvider())->send(micropayProviderMessage());

    expect($result->status)->toBe('unknown')
        ->and($result->accepted)->toBeFalse()
        ->and($result->delivered)->toBeFalse()
        ->and($result->retryable)->toBeFalse()
        ->and($result->errorCode)->toBe($error)
        ->and($result->providerMessageId)->toBeNull();
    Http::assertSentCount(1);
})->with([
    'missing status' => [[], 'invalid_response'],
    'boolean is not success' => [['status' => true, 'data' => ['taskId' => 123456]], 'invalid_response'],
    'unexpected status' => [['status' => 2, 'data' => ['taskId' => 123456]], 'invalid_response'],
    'non-JSON response' => ['<html>unexpected response</html>', 'invalid_response'],
    'missing success code' => [['status' => 1, 'data' => ['taskId' => 123456]], 'invalid_response'],
    'unknown result code' => [['status' => 1, 'message' => 'UNEXPECTED', 'data' => ['taskId' => 123456]], 'invalid_response'],
    'no task id' => [['status' => 1, 'message' => 'OK'], 'missing_task_id'],
    'empty task id' => [['status' => 1, 'message' => 'OK', 'data' => ['taskId' => '']], 'missing_task_id'],
    'blank task id' => [['status' => 1, 'message' => 'OK', 'data' => ['taskId' => '  ']], 'missing_task_id'],
    'null task id' => [['status' => 1, 'message' => 'OK', 'data' => ['taskId' => null]], 'missing_task_id'],
    'array task id' => [['status' => 1, 'message' => 'OK', 'data' => ['taskId' => ['private']]], 'missing_task_id'],
    'boolean task id' => [['status' => 1, 'message' => 'OK', 'data' => ['taskId' => true]], 'missing_task_id'],
    'zero task id' => [['status' => 1, 'message' => 'OK', 'data' => ['taskId' => 0]], 'missing_task_id'],
    'negative task id' => [['status' => 1, 'message' => 'OK', 'data' => ['taskId' => -1]], 'missing_task_id'],
    'unsafe task id' => [['status' => 1, 'message' => 'OK', 'data' => ['taskId' => MICROPAY_FAKE_LINK]], 'missing_task_id'],
    'oversized task id' => [['status' => 1, 'message' => 'OK', 'data' => ['taskId' => str_repeat('9', 31)]], 'missing_task_id'],
]);

it('sanitizes Micropay HTTP rejections and only marks rate limits retryable', function (int $status) {
    $private = MICROPAY_FAKE_TOKEN.' 629481 '.MICROPAY_FAKE_LINK.' +972522345678';
    Http::fake(['*' => Http::response($private, $status)]);

    $result = (new MicropayProvider())->send(micropayProviderMessage());

    expect($result->status)->toBe('failed')
        ->and($result->retryable)->toBe($status === 429)
        ->and($result->errorCode)->toBe((string) $status)
        ->and($result->errorMessage)->toBe('Micropay rejected the SMS request.')
        ->and(json_encode($result->toAudit()))->not->toContain($private);
    Http::assertSentCount(1);
    Log::shouldHaveReceived('warning')->once()->with('messaging.micropay.rejected', [
        'status' => $status, 'error_code' => (string) $status,
    ]);
})->with([400, 401, 403, 404, 422, 429]);

it('does not automatically replay an ambiguous Micropay gateway failure', function (int $status) {
    Http::fake(['*' => Http::response(['status' => 0, 'message' => MICROPAY_FAKE_TOKEN], $status)]);

    $result = (new MicropayProvider())->send(micropayProviderMessage());

    expect($result->status)->toBe('unknown')
        ->and($result->retryable)->toBeFalse()
        ->and($result->accepted)->toBeFalse()
        ->and($result->delivered)->toBeFalse()
        ->and(json_encode($result->toAudit()))->not->toContain(MICROPAY_FAKE_TOKEN);
    Http::assertSentCount(1);
})->with([408, 500, 502, 503, 504]);

it('treats a Micropay timeout as unknown once and never logs an echoed token OTP phone or URL', function () {
    $attempts = 0;
    $private = [MICROPAY_FAKE_TOKEN, '629481', '+972522345678', MICROPAY_FAKE_LINK, 'private-context-not-for-provider'];
    Http::fake(function () use (&$attempts, $private) {
        $attempts++;
        throw new ConnectionException(implode(' ', $private));
    });

    $result = (new MicropayProvider())->send(micropayProviderMessage(['body' => implode(' ', $private)]));

    expect($attempts)->toBe(1)
        ->and($result->status)->toBe('unknown')
        ->and($result->retryable)->toBeFalse()
        ->and($result->errorCode)->toBe('connection_failed');
    foreach ($private as $value) {
        expect(json_encode($result->toAudit()))->not->toContain($value);
    }
    Log::shouldHaveReceived('warning')->once()->with('messaging.micropay.unknown', ['error_code' => 'connection_failed']);
    foreach (['emergency', 'alert', 'critical', 'error', 'notice', 'info', 'debug', 'log'] as $level) {
        Log::shouldNotHaveReceived($level);
    }
});

it('blocks Micropay redirects instead of leaking or replaying its JSON token', function (int $status) {
    $attempts = 0;
    Http::fake(function ($request, array $options) use ($status, &$attempts) {
        $attempts++;
        expect($options['allow_redirects'])->toBeFalse()
            ->and($request->url())->toBe('https://www.micropay.co.il/extApi/scheduleSms.php');

        return Http::response('', $status, ['Location' => 'https://untrusted.example.test/collect']);
    });

    $result = (new MicropayProvider())->send(micropayProviderMessage());

    expect($attempts)->toBe(1)
        ->and($result->status)->toBe('failed')
        ->and($result->retryable)->toBeFalse();
})->with([301, 302, 307, 308]);

it('bounds Micropay connection and overall timeouts and ignores arbitrary configured hosts', function (int $configured, int $timeout) {
    micropayProviderConfig(['timeout_seconds' => $configured, 'api_url' => 'https://untrusted.example.test']);
    Http::fake(function ($request, array $options) use ($timeout) {
        expect($options['timeout'])->toBe($timeout)
            ->and($options['connect_timeout'])->toBe(min(5, $timeout))
            ->and($options['allow_redirects'])->toBeFalse()
            ->and($request->url())->toBe('https://www.micropay.co.il/extApi/scheduleSms.php')
            ->and($options)->not->toHaveKey('query')
            ->not->toHaveKey('form_params');

        return Http::response(['status' => 1, 'message' => 'OK', 'data' => ['taskId' => 123456]], 200);
    });

    expect((new MicropayProvider())->send(micropayProviderMessage())->accepted)->toBeTrue();
})->with([[-10, 1], [0, 1], [10, 10], [9999, 30]]);
