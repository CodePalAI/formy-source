<?php

use App\Services\Messaging\Drivers\MetaCloudProvider;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\MetaTemplate;
use App\Services\Messaging\MetaTemplateFactory;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

const META_CLOUD_FAKE_TOKEN = 'meta-fake-token-not-for-production';
const META_CLOUD_FAKE_LINK = 'https://example.test/signing/fixture?signature=meta-private-signature';
const META_CLOUD_FAKE_CODE = '629481';
const META_CLOUD_FAKE_ID = 'wamid.HBgMOTcyNTIyMzQ1Njc4FQIAERgSQUJDREVGR0g=';
const META_CLOUD_FAKE_CORRELATION = 'cf4f054a-91a6-4fe1-810c-5661be621b89';

function metaCloudProviderConfig(array $overrides = []): void
{
    config([
        'messaging.driver' => 'log',
        'messaging.default_region' => 'IL',
        'messaging.channels.sms.driver' => null,
        'messaging.channels.sms.enabled' => false,
        'messaging.channels.whatsapp.driver' => 'meta_cloud',
        'messaging.channels.whatsapp.enabled' => true,
        'messaging.meta' => array_merge([
            'access_token' => META_CLOUD_FAKE_TOKEN,
            'app_secret' => 'meta-fake-app-secret',
            'verify_token' => 'meta-fake-verify-token',
            'app_id' => '123456',
            'waba_id' => '223456',
            'phone_number_id' => '323456',
            'sender' => '+972533531067',
            'sender_ready' => true,
            'graph_version' => 'v26.0',
            'timeout_seconds' => 10,
            'invitation_template' => 'formy_document_invitation',
            'authentication_template' => 'formy_verification_code',
            'template_language' => 'he',
            'authentication_enabled' => false,
            'authentication_ttl_seconds' => 60,
            'authentication_ttl_confirmed' => false,
        ], $overrides),
    ]);
}

function metaCloudProviderMessage(array $overrides = []): OutboundMessage
{
    return new OutboundMessage(...array_merge([
        'to' => PhoneNumber::parse('0522345678', 'IL'),
        'channel' => OutboundMessage::CHANNEL_WHATSAPP,
        'body' => 'private-freeform-fallback-must-not-be-sent',
        'templateSid' => 'legacy-template-must-not-be-sent',
        'templateVariables' => ['1' => 'private-legacy-template-value'],
        'context' => ['private' => 'meta-private-context-must-not-be-sent'],
        'metaTemplate' => MetaTemplateFactory::invitation([
            '1' => 'רות כהן',
            '2' => 'מסמך לחתימה',
            '3' => 'צוות פורמי',
            '4' => META_CLOUD_FAKE_LINK,
        ], 'he'),
    ], $overrides));
}

function metaCloudProviderAuthenticationMessage(array $overrides = []): OutboundMessage
{
    return metaCloudProviderMessage(array_merge([
        'body' => 'קוד האימות שלך: ' . META_CLOUD_FAKE_CODE,
        'purpose' => OutboundMessage::PURPOSE_AUTHENTICATION,
        'metaTemplate' => MetaTemplateFactory::authentication(META_CLOUD_FAKE_CODE, 'he'),
        'expiresAt' => now()->toImmutable()->addMinutes(5),
    ], $overrides));
}

beforeEach(function () {
    metaCloudProviderConfig();
    Http::preventStrayRequests();
    Log::spy();
});

it('posts only the approved Hebrew utility template to the fixed Meta endpoint', function (string $raw, string $region, string $recipient) {
    Http::fake(['*' => Http::response(['messages' => [['id' => META_CLOUD_FAKE_ID]]], 200)]);
    $phone = PhoneNumber::parse($raw, $region);
    $original = [$phone->e164, $phone->national, $phone->region, $phone->smsCapable];

    $result = (new MetaCloudProvider())->send(metaCloudProviderMessage(['to' => $phone]));

    expect($result->provider)->toBe('meta_cloud')
        ->and($result->accepted)->toBeTrue()
        ->and($result->delivered)->toBeFalse()
        ->and($result->status)->toBe('accepted')
        ->and($result->providerMessageId)->toBe(META_CLOUD_FAKE_ID)
        ->and($result->retryable)->toBeFalse()
        ->and([$phone->e164, $phone->national, $phone->region, $phone->smsCapable])->toBe($original);
    Http::assertSentCount(1);
    Http::assertSent(fn ($request) => $request->method() === 'POST'
        && $request->url() === 'https://graph.facebook.com/v26.0/323456/messages'
        && $request->hasHeader('Authorization', 'Bearer ' . META_CLOUD_FAKE_TOKEN)
        && $request->hasHeader('Content-Type', 'application/json')
        && $request->data() === [
            'messaging_product' => 'whatsapp',
            'recipient_type' => 'individual',
            'to' => $recipient,
            'type' => 'template',
            'template' => [
                'name' => 'formy_document_invitation',
                'language' => ['code' => 'he'],
                'components' => [[
                    'type' => 'body',
                    'parameters' => [
                        ['type' => 'text', 'text' => 'רות כהן'],
                        ['type' => 'text', 'text' => 'מסמך לחתימה'],
                        ['type' => 'text', 'text' => 'צוות פורמי'],
                        ['type' => 'text', 'text' => META_CLOUD_FAKE_LINK],
                    ],
                ]],
            ],
        ]);
    Log::shouldNotHaveReceived('warning');
    Log::shouldNotHaveReceived('info');
    Log::shouldNotHaveReceived('debug');
})->with([
    'national mobile' => ['0522345678', 'IL', '972522345678'],
    'E164 mobile' => ['+972522345678', 'IL', '972522345678'],
    'national landline' => ['03-555-1234', 'IL', '97235551234'],
    'E164 landline' => ['+97235551234', 'IL', '97235551234'],
    'overseas' => ['+14155552671', 'US', '14155552671'],
]);

it('includes only an opaque ledger UUID for Meta callback reconciliation', function () {
    Http::fake(['*' => Http::response(['messages' => [['id' => META_CLOUD_FAKE_ID]]], 200)]);

    $result = (new MetaCloudProvider())->send(metaCloudProviderMessage(['correlationId' => META_CLOUD_FAKE_CORRELATION]));

    expect($result->accepted)->toBeTrue();
    Http::assertSent(fn ($request) => $request['biz_opaque_callback_data'] === META_CLOUD_FAKE_CORRELATION
        && ! array_key_exists('context', $request->data()));
});

it('rejects personal data masquerading as a Meta correlation identifier', function (string $correlation) {
    Http::fake();

    $result = (new MetaCloudProvider())->send(metaCloudProviderMessage(['correlationId' => $correlation]));

    expect($result->errorCode)->toBe('invalid_correlation_id')
        ->and(json_encode($result->toAudit()))->not->toContain($correlation);
    Http::assertNothingSent();
})->with(['signer@example.test', '+972522345678', META_CLOUD_FAKE_CODE, META_CLOUD_FAKE_LINK]);

it('requires Meta production credentials callback readiness sender and utility template configuration', function (string $key, mixed $value) {
    config(['messaging.meta.' . $key => $value]);
    Http::fake();
    $provider = new MetaCloudProvider();

    expect($provider->supports('whatsapp'))->toBeFalse()
        ->and($provider->send(metaCloudProviderMessage())->status)->toBe('unavailable');
    Http::assertNothingSent();
})->with([
    ['access_token', null],
    ['access_token', '  '],
    ['access_token', "fake-token\r\nInjected: header"],
    ['app_secret', null],
    ['verify_token', null],
    ['app_id', null],
    ['app_id', 'fake-app-id'],
    ['waba_id', null],
    ['waba_id', '0'],
    ['phone_number_id', null],
    ['phone_number_id', '323456/another-endpoint'],
    ['phone_number_id', '323456?access_token=private'],
    ['phone_number_id', []],
    ['sender', null],
    ['sender', 'not-a-phone'],
    ['sender_ready', false],
    ['sender_ready', 'true'],
    ['graph_version', null],
    ['graph_version', 'https://untrusted.example.test'],
    ['graph_version', 'v26.0/other'],
    ['graph_version', 'v26.0?debug=1'],
    ['graph_version', '26.0'],
    ['invitation_template', null],
    ['invitation_template', ''],
    ['invitation_template', 'Unapproved Template'],
    ['template_language', null],
    ['template_language', 'Hebrew'],
]);

it('does not enable Meta from credentials or the SMS gate alone', function (mixed $enabled) {
    config(['messaging.channels.whatsapp.enabled' => $enabled, 'messaging.channels.sms.enabled' => true]);
    Http::fake();
    $provider = new MetaCloudProvider();

    expect($provider->supports('whatsapp'))->toBeFalse()
        ->and($provider->send(metaCloudProviderMessage())->errorCode)->toBe('channel_unavailable');
    Http::assertNothingSent();
})->with([[false], [null], ['false']]);

it('selects Meta only for WhatsApp and refuses an incorrectly routed SMS', function (string $channel) {
    config(['messaging.channels.sms.driver' => 'meta_cloud', 'messaging.channels.sms.enabled' => true]);
    Http::fake();
    $provider = MessageDispatcher::resolveProvider('whatsapp');

    expect($provider)->toBeInstanceOf(MetaCloudProvider::class)
        ->and(config('messaging.driver'))->toBe('log')
        ->and($provider->supports('whatsapp'))->toBeTrue()
        ->and($provider->supports($channel))->toBeFalse()
        ->and($provider->send(metaCloudProviderMessage(['channel' => $channel]))->status)->toBe('unavailable');
    Http::assertNothingSent();
})->with(['sms', 'email', 'WhatsApp', '']);

it('never falls back to freeform WhatsApp text without a Meta template', function () {
    Http::fake();

    $result = (new MetaCloudProvider())->send(metaCloudProviderMessage(['metaTemplate' => null]));

    expect($result->errorCode)->toBe('template_required')
        ->and($result->retryable)->toBeFalse();
    Http::assertNothingSent();
});

it('rejects mismatched Meta purpose name and language without substituting another template', function (string $name, string $language, string $templatePurpose, string $messagePurpose, string $error) {
    Http::fake();
    $components = metaCloudProviderMessage()->metaTemplate->components;
    $template = new MetaTemplate($name, $language, $components, $templatePurpose);

    $result = (new MetaCloudProvider())->send(metaCloudProviderMessage([
        'purpose' => $messagePurpose,
        'metaTemplate' => $template,
    ]));

    expect($result->errorCode)->toBe($error)
        ->and($result->accepted)->toBeFalse();
    Http::assertNothingSent();
})->with([
    ['another_invitation', 'he', 'signing_invitation', 'signing_invitation', 'template_mismatch'],
    ['', 'he', 'signing_invitation', 'signing_invitation', 'template_mismatch'],
    ['formy_document_invitation', 'en', 'signing_invitation', 'signing_invitation', 'template_mismatch'],
    ['formy_document_invitation', 'he', 'signer_identity', 'signing_invitation', 'template_purpose_mismatch'],
    ['formy_document_invitation', 'he', 'signing_invitation', 'signer_identity', 'template_purpose_mismatch'],
    ['formy_document_invitation', 'he', 'signing_invitation', 'marketing', 'invalid_purpose'],
]);

it('validates the exact four text components of a Meta signing invitation', function (string $invalid) {
    Http::fake();
    $template = metaCloudProviderMessage()->metaTemplate;
    $components = $template->components;
    switch ($invalid) {
        case 'empty':
            $components = [];
            break;
        case 'associative':
            $components = ['body' => $components[0]];
            break;
        case 'extra component':
            $components[] = ['type' => 'header', 'parameters' => []];
            break;
        case 'wrong component':
            $components[0]['type'] = 'header';
            break;
        case 'missing parameter':
            array_pop($components[0]['parameters']);
            break;
        case 'blank parameter':
            $components[0]['parameters'][0]['text'] = ' ';
            break;
        case 'invalid UTF8':
            $components[0]['parameters'][0]['text'] = "\xC3\x28";
            break;
        case 'not text':
            $components[0]['parameters'][0] = ['type' => 'image', 'image' => ['link' => META_CLOUD_FAKE_LINK]];
            break;
        case 'extra private data':
            $components[0]['parameters'][0]['context'] = 'private-context';
            break;
        case 'not a signing URL':
            $components[0]['parameters'][3]['text'] = META_CLOUD_FAKE_CODE;
            break;
    }

    $result = (new MetaCloudProvider())->send(metaCloudProviderMessage([
        'metaTemplate' => new MetaTemplate($template->name, $template->languageCode, $components, $template->purpose),
    ]));

    expect($result->errorCode)->toBe('invalid_template_components');
    Http::assertNothingSent();
})->with([
    'empty', 'associative', 'extra component', 'wrong component', 'missing parameter',
    'blank parameter', 'invalid UTF8', 'not text', 'extra private data', 'not a signing URL',
]);

it('sends an enabled dedicated authentication template with the same code in body and copy button only', function () {
    metaCloudProviderConfig(['authentication_enabled' => true, 'authentication_ttl_confirmed' => true]);
    Http::fake(['*' => Http::response(['messages' => [['id' => META_CLOUD_FAKE_ID]]], 200)]);

    $result = (new MetaCloudProvider())->send(metaCloudProviderAuthenticationMessage());

    expect($result->accepted)->toBeTrue()
        ->and($result->delivered)->toBeFalse()
        ->and(json_encode($result->toAudit()))->not->toContain(META_CLOUD_FAKE_CODE);
    Http::assertSentCount(1);
    Http::assertSent(fn ($request) => $request->data() === [
        'messaging_product' => 'whatsapp',
        'recipient_type' => 'individual',
        'to' => '972522345678',
        'type' => 'template',
        'template' => [
            'name' => 'formy_verification_code',
            'language' => ['code' => 'he'],
            'components' => [
                ['type' => 'body', 'parameters' => [['type' => 'text', 'text' => META_CLOUD_FAKE_CODE]]],
                [
                    'type' => 'button',
                    'sub_type' => 'url',
                    'index' => '0',
                    'parameters' => [['type' => 'text', 'text' => META_CLOUD_FAKE_CODE]],
                ],
            ],
        ],
    ]);
    Log::shouldNotHaveReceived('warning');
    Log::shouldNotHaveReceived('info');
    Log::shouldNotHaveReceived('debug');
});

it('never sends a Meta OTP when authentication is disabled missing or reuses the utility template', function (string $key, mixed $value) {
    metaCloudProviderConfig(['authentication_enabled' => true, 'authentication_ttl_confirmed' => true]);
    $message = metaCloudProviderAuthenticationMessage();
    config(['messaging.meta.' . $key => $value]);
    Http::fake();

    $result = (new MetaCloudProvider())->send($message);

    expect($result->status)->toBe('unavailable')
        ->and($result->retryable)->toBeFalse();
    Http::assertNothingSent();
})->with([
    ['authentication_enabled', false],
    ['authentication_template', null],
    ['authentication_template', ''],
    ['authentication_template', 'formy_document_invitation'],
]);

it('uses the selected authentication readiness rather than requiring an unrelated utility template', function () {
    metaCloudProviderConfig(['authentication_enabled' => true, 'authentication_ttl_confirmed' => true, 'invitation_template' => null]);
    Http::fake(['*' => Http::response(['messages' => [['id' => META_CLOUD_FAKE_ID]]], 200)]);

    expect((new MetaCloudProvider())->send(metaCloudProviderAuthenticationMessage())->accepted)->toBeTrue();
    Http::assertSent(fn ($request) => $request['template']['name'] === 'formy_verification_code');
});

it('does not accept an invitation template relabeled as an authentication template', function () {
    metaCloudProviderConfig(['authentication_enabled' => true, 'authentication_ttl_confirmed' => true]);
    Http::fake();
    $template = metaCloudProviderAuthenticationMessage()->metaTemplate;

    $result = (new MetaCloudProvider())->send(metaCloudProviderAuthenticationMessage([
        'metaTemplate' => new MetaTemplate('formy_document_invitation', 'he', $template->components, $template->purpose),
    ]));

    expect($result->errorCode)->toBe('template_mismatch');
    Http::assertNothingSent();
});

it('requires an expiry for every Meta authentication message', function () {
    metaCloudProviderConfig(['authentication_enabled' => true, 'authentication_ttl_confirmed' => true]);
    Http::fake();

    $result = (new MetaCloudProvider())->send(metaCloudProviderAuthenticationMessage(['expiresAt' => null]));

    expect($result->errorCode)->toBe('authentication_expiry_required');
    Http::assertNothingSent();
});

it('requires explicit confirmation of a valid Meta authentication template TTL without affecting invitations', function (string $key, mixed $value) {
    metaCloudProviderConfig(['authentication_enabled' => true, 'authentication_ttl_confirmed' => true]);
    $message = metaCloudProviderAuthenticationMessage();
    config(['messaging.meta.' . $key => $value]);
    Http::fake();
    $provider = new MetaCloudProvider();

    $result = $provider->send($message);

    expect($provider->supports('whatsapp'))->toBeTrue()
        ->and($result->status)->toBe('unavailable')
        ->and($result->retryable)->toBeFalse();
    Http::assertNothingSent();
})->with([
    ['authentication_ttl_confirmed', false],
    ['authentication_ttl_confirmed', null],
    ['authentication_ttl_confirmed', 'true'],
    ['authentication_ttl_seconds', null],
    ['authentication_ttl_seconds', 0],
    ['authentication_ttl_seconds', 29],
    ['authentication_ttl_seconds', 901],
    ['authentication_ttl_seconds', -60],
    ['authentication_ttl_seconds', true],
    ['authentication_ttl_seconds', 60.5],
    ['authentication_ttl_seconds', '60 seconds'],
    ['authentication_ttl_seconds', '6e1'],
    ['authentication_ttl_seconds', []],
]);

it('defaults a missing Meta TTL confirmation to disabled and its configured TTL to sixty seconds', function () {
    metaCloudProviderConfig(['authentication_enabled' => true, 'authentication_ttl_confirmed' => true]);
    $this->travelTo(now()->startOfSecond());
    $message = metaCloudProviderAuthenticationMessage(['expiresAt' => now()->toImmutable()->addSeconds(75)]);
    $config = config('messaging.meta');
    unset($config['authentication_ttl_seconds'], $config['authentication_ttl_confirmed']);
    config(['messaging.meta' => $config]);
    Http::fake(['*' => Http::response(['messages' => [['id' => META_CLOUD_FAKE_ID]]], 200)]);
    $provider = new MetaCloudProvider();

    expect($provider->send($message)->status)->toBe('unavailable');
    Http::assertNothingSent();

    config(['messaging.meta.authentication_ttl_confirmed' => true]);

    expect($provider->send($message)->accepted)->toBeTrue();
    Http::assertSentCount(1);
});

it('requires the full confirmed Meta TTL plus bounded HTTP timeout and five seconds before sending authentication', function (mixed $ttl, int $timeout, int $remaining, bool $accepted) {
    metaCloudProviderConfig([
        'authentication_enabled' => true,
        'authentication_ttl_confirmed' => true,
        'authentication_ttl_seconds' => $ttl,
        'timeout_seconds' => $timeout,
    ]);
    $this->travelTo(now()->startOfSecond());
    Http::fake(['*' => Http::response(['messages' => [['id' => META_CLOUD_FAKE_ID]]], 200)]);

    $result = (new MetaCloudProvider())->send(metaCloudProviderAuthenticationMessage([
        'expiresAt' => now()->toImmutable()->addSeconds($remaining),
    ]));

    expect($result->accepted)->toBe($accepted)
        ->and($result->delivered)->toBeFalse()
        ->and($result->retryable)->toBeFalse()
        ->and($result->status)->toBe($accepted ? 'accepted' : 'failed');

    if (! $accepted) {
        expect($result->errorCode)->toBe('authentication_expiry_too_soon');
        Http::assertNothingSent();

        return;
    }

    Http::assertSentCount(1);
    Http::assertSent(fn ($request) => ! array_key_exists('message_send_ttl_seconds', $request->data())
        && ! array_key_exists('authentication_ttl_seconds', $request->data())
        && ! array_key_exists('message_send_ttl_seconds', $request['template']));
})->with([
    'insufficient default window' => [60, 10, 74, false],
    'exact default window' => [60, 10, 75, true],
    'numeric string TTL' => ['60', 10, 75, true],
    'insufficient minimum TTL' => [30, 10, 44, false],
    'exact minimum TTL' => [30, 10, 45, true],
    'insufficient maximum TTL' => [900, 10, 914, false],
    'exact maximum TTL' => [900, 10, 915, true],
    'insufficient capped timeout' => [60, 9999, 94, false],
    'exact capped timeout' => [60, 9999, 95, true],
    'insufficient minimum timeout' => [60, 0, 65, false],
    'exact minimum timeout' => [60, 0, 66, true],
]);

it('rechecks the Meta authentication expiry budget after a queued message has waited', function () {
    metaCloudProviderConfig(['authentication_enabled' => true, 'authentication_ttl_confirmed' => true]);
    $this->travelTo(now()->startOfSecond());
    $message = metaCloudProviderAuthenticationMessage(['expiresAt' => now()->toImmutable()->addSeconds(76)]);
    $this->travel(2)->seconds();
    Http::fake();

    $result = (new MetaCloudProvider())->send($message);

    expect($result->errorCode)->toBe('authentication_expiry_too_soon')
        ->and($result->retryable)->toBeFalse();
    Http::assertNothingSent();
});

it('supports matching Meta COPY_CODE values up to fifteen characters without truncation', function (string $code, bool $accepted) {
    metaCloudProviderConfig(['authentication_enabled' => true, 'authentication_ttl_confirmed' => true]);
    Http::fake(['*' => Http::response(['messages' => [['id' => META_CLOUD_FAKE_ID]]], 200)]);
    $template = metaCloudProviderAuthenticationMessage()->metaTemplate;
    $components = $template->components;
    $components[0]['parameters'][0]['text'] = $code;
    $components[1]['parameters'][0]['text'] = $code;

    $result = (new MetaCloudProvider())->send(metaCloudProviderAuthenticationMessage([
        'body' => 'קוד האימות שלך: ' . $code,
        'metaTemplate' => new MetaTemplate($template->name, 'he', $components, $template->purpose),
    ]));

    expect($result->accepted)->toBe($accepted);
    if (! $accepted) {
        expect($result->errorCode)->toBe('invalid_template_components');
        Http::assertNothingSent();

        return;
    }

    Http::assertSentCount(1);
    Http::assertSent(fn ($request) => $request['template']['components'][0]['parameters'][0]['text'] === $code
        && $request['template']['components'][1]['parameters'][0]['text'] === $code);
})->with([
    ['629481', true],
    ['A1B2C3D4E5F6G7H', true],
    [str_repeat('1', 16), false],
]);

it('rejects malformed Meta authentication codes and copy button components', function (string $invalid) {
    metaCloudProviderConfig(['authentication_enabled' => true, 'authentication_ttl_confirmed' => true]);
    Http::fake();
    $template = metaCloudProviderAuthenticationMessage()->metaTemplate;
    $components = $template->components;
    switch ($invalid) {
        case 'missing button':
            array_pop($components);
            break;
        case 'different codes':
            $components[1]['parameters'][0]['text'] = '123456';
            break;
        case 'URL not code':
            $components[0]['parameters'][0]['text'] = META_CLOUD_FAKE_LINK;
            $components[1]['parameters'][0]['text'] = META_CLOUD_FAKE_LINK;
            break;
        case 'blank code':
            $components[0]['parameters'][0]['text'] = '';
            $components[1]['parameters'][0]['text'] = '';
            break;
        case 'wrong button type':
            $components[1]['sub_type'] = 'quick_reply';
            break;
        case 'wrong button index':
            $components[1]['index'] = '1';
            break;
        case 'extra parameter':
            $components[0]['parameters'][] = ['type' => 'text', 'text' => META_CLOUD_FAKE_LINK];
            break;
    }

    $result = (new MetaCloudProvider())->send(metaCloudProviderAuthenticationMessage([
        'metaTemplate' => new MetaTemplate($template->name, 'he', $components, $template->purpose),
    ]));

    expect($result->errorCode)->toBe('invalid_template_components');
    Http::assertNothingSent();
})->with([
    'missing button', 'different codes', 'URL not code', 'blank code',
    'wrong button type', 'wrong button index', 'extra parameter',
]);

it('does not submit an expired Meta invitation or authentication code', function (int $offset, bool $authentication) {
    metaCloudProviderConfig(['authentication_enabled' => true, 'authentication_ttl_confirmed' => true]);
    $this->travelTo(now()->startOfSecond());
    Http::fake();
    $overrides = ['expiresAt' => now()->toImmutable()->addSeconds($offset)];
    $message = $authentication ? metaCloudProviderAuthenticationMessage($overrides) : metaCloudProviderMessage($overrides);

    $result = (new MetaCloudProvider())->send($message);

    expect($result->errorCode)->toBe('message_expired')
        ->and($result->retryable)->toBeFalse();
    Http::assertNothingSent();
})->with([[-1, false], [0, false], [-1, true], [0, true]]);

it('classifies Meta rejection codes without logging provider descriptions or blindly retrying', function (int $status, mixed $code, bool $transient, bool $retryable) {
    $private = [
        META_CLOUD_FAKE_TOKEN, 'meta-fake-app-secret', 'meta-fake-verify-token',
        META_CLOUD_FAKE_CODE, '+972522345678', META_CLOUD_FAKE_LINK, 'meta-private-context-must-not-be-sent',
    ];
    Http::fake(['*' => Http::response([
        'error' => ['code' => $code, 'is_transient' => $transient, 'message' => implode(' ', $private), 'fbtrace_id' => implode(' ', $private)],
    ], $status)]);

    $result = (new MetaCloudProvider())->send(metaCloudProviderMessage());
    $expectedCode = $code === null ? (string) $status : (string) $code;

    expect($result->status)->toBe('failed')
        ->and($result->retryable)->toBe($retryable)
        ->and($result->errorCode)->toBe($expectedCode)
        ->and($result->errorMessage)->toBe('Meta Cloud API rejected the WhatsApp template request.');
    foreach ($private as $value) {
        expect(json_encode($result->toAudit()))->not->toContain($value);
    }
    Http::assertSentCount(1);
    Log::shouldHaveReceived('warning')->once()->with('messaging.meta_cloud.rejected', [
        'status' => $status, 'error_code' => $expectedCode, 'is_transient' => $transient,
    ]);
    foreach (['emergency', 'alert', 'critical', 'error', 'notice', 'info', 'debug', 'log'] as $level) {
        Log::shouldNotHaveReceived($level);
    }
})->with([
    [400, 190, false, false],
    [400, '190', true, false],
    [401, null, true, false],
    [403, 10, true, false],
    [400, 100, true, false],
    [400, '132001', true, false],
    [429, 130429, false, true],
    [400, 2, true, true],
    [422, 131009, false, false],
]);

it('discards arbitrary Meta error-code and transient strings instead of leaking echoed secrets', function () {
    Http::fake(['*' => Http::response([
        'error' => [
            'code' => META_CLOUD_FAKE_TOKEN,
            'is_transient' => META_CLOUD_FAKE_LINK,
            'message' => META_CLOUD_FAKE_CODE,
        ],
    ], 400)]);

    $result = (new MetaCloudProvider())->send(metaCloudProviderMessage());

    expect($result->errorCode)->toBe('400')
        ->and($result->retryable)->toBeFalse();
    foreach ([META_CLOUD_FAKE_TOKEN, META_CLOUD_FAKE_LINK, META_CLOUD_FAKE_CODE] as $private) {
        expect(json_encode($result->toAudit()))->not->toContain($private);
    }
    Log::shouldHaveReceived('warning')->once()->with('messaging.meta_cloud.rejected', [
        'status' => 400, 'error_code' => '400',
    ]);
});

it('reserves an ambiguous Meta successful response for reconciliation without claiming delivery', function (mixed $body) {
    Http::fake(['*' => Http::response($body, 200)]);

    $result = (new MetaCloudProvider())->send(metaCloudProviderMessage());

    expect($result->status)->toBe('unknown')
        ->and($result->accepted)->toBeFalse()
        ->and($result->delivered)->toBeFalse()
        ->and($result->providerMessageId)->toBeNull()
        ->and($result->retryable)->toBeFalse();
    Http::assertSentCount(1);
})->with([
    'no messages' => [[]],
    'non-JSON' => ['<html>unexpected response</html>'],
    'no message id' => [['messages' => [[]]]],
    'empty message id' => [['messages' => [['id' => '']]]],
    'numeric message id' => [['messages' => [['id' => 123456]]]],
    'array message id' => [['messages' => [['id' => ['unexpected']]]]],
    'non-wamid message id' => [['messages' => [['id' => 'not-a-wamid']]]],
    'empty wamid' => [['messages' => [['id' => 'wamid.']]]],
    'sensitive malformed id' => [['messages' => [['id' => META_CLOUD_FAKE_LINK]]]],
]);

it('does not replay a Meta gateway failure even if its body says the error is transient', function (int $status) {
    Http::fake(['*' => Http::response([
        'error' => ['code' => 2, 'is_transient' => true, 'message' => META_CLOUD_FAKE_TOKEN],
    ], $status)]);

    $result = (new MetaCloudProvider())->send(metaCloudProviderMessage(['correlationId' => META_CLOUD_FAKE_CORRELATION]));

    expect($result->status)->toBe('unknown')
        ->and($result->retryable)->toBeFalse()
        ->and($result->accepted)->toBeFalse()
        ->and(json_encode($result->toAudit()))->not->toContain(META_CLOUD_FAKE_TOKEN);
    Http::assertSentCount(1);
    Http::assertSent(fn ($request) => $request['biz_opaque_callback_data'] === META_CLOUD_FAKE_CORRELATION);
})->with([408, 500, 502, 503, 504]);

it('keeps a timed-out Meta OTP ambiguous without retrying or logging any echoed private data', function () {
    metaCloudProviderConfig(['authentication_enabled' => true, 'authentication_ttl_confirmed' => true]);
    $attempts = 0;
    $private = [
        META_CLOUD_FAKE_TOKEN, 'meta-fake-app-secret', 'meta-fake-verify-token',
        META_CLOUD_FAKE_CODE, '+972522345678', META_CLOUD_FAKE_LINK, 'meta-private-context-must-not-be-sent',
    ];
    Http::fake(function ($request) use (&$attempts, $private) {
        $attempts++;
        expect($request['biz_opaque_callback_data'])->toBe(META_CLOUD_FAKE_CORRELATION);
        throw new ConnectionException(implode(' ', $private));
    });

    $result = (new MetaCloudProvider())->send(metaCloudProviderAuthenticationMessage(['correlationId' => META_CLOUD_FAKE_CORRELATION]));

    expect($attempts)->toBe(1)
        ->and($result->status)->toBe('unknown')
        ->and($result->retryable)->toBeFalse()
        ->and($result->errorCode)->toBe('connection_failed');
    foreach ($private as $value) {
        expect(json_encode($result->toAudit()))->not->toContain($value);
    }
    Log::shouldHaveReceived('warning')->once()->with('messaging.meta_cloud.unknown', ['error_code' => 'connection_failed']);
    foreach (['emergency', 'alert', 'critical', 'error', 'notice', 'info', 'debug', 'log'] as $level) {
        Log::shouldNotHaveReceived($level);
    }
});

it('blocks Meta redirects rather than following them with a billable template request', function (int $status) {
    $attempts = 0;
    Http::fake(function ($request, array $options) use ($status, &$attempts) {
        $attempts++;
        expect($options['allow_redirects'])->toBeFalse()
            ->and($request->url())->toBe('https://graph.facebook.com/v26.0/323456/messages');

        return Http::response('', $status, ['Location' => 'https://untrusted.example.test/collect']);
    });

    $result = (new MetaCloudProvider())->send(metaCloudProviderMessage());

    expect($attempts)->toBe(1)
        ->and($result->status)->toBe('failed')
        ->and($result->retryable)->toBeFalse();
})->with([301, 302, 307, 308]);

it('bounds Meta timeouts and refuses to use a configured alternate graph host', function (int $configured, int $timeout) {
    metaCloudProviderConfig(['timeout_seconds' => $configured, 'api_url' => 'https://untrusted.example.test']);
    Http::fake(function ($request, array $options) use ($timeout) {
        expect($options['timeout'])->toBe($timeout)
            ->and($options['connect_timeout'])->toBe(min(5, $timeout))
            ->and($options['allow_redirects'])->toBeFalse()
            ->and($request->url())->toBe('https://graph.facebook.com/v26.0/323456/messages')
            ->and($request->data())->not->toHaveKey('message_send_ttl_seconds');

        return Http::response(['messages' => [['id' => META_CLOUD_FAKE_ID]]], 200);
    });

    expect((new MetaCloudProvider())->send(metaCloudProviderMessage())->accepted)->toBeTrue();
})->with([[-10, 1], [0, 1], [10, 10], [9999, 30]]);
