<?php

use App\Http\Controllers\Messaging\MetaWebhookController;
use App\Http\Middleware\CheckUserIsBlocked;
use App\Http\Middleware\EncryptCookies;
use App\Http\Middleware\ImpersonationMiddleware;
use App\Http\Middleware\TrackUserActivity;
use App\Jobs\Messaging\ProcessMetaWebhook;
use App\Models\Messaging\MessagingConsent;
use App\Models\Messaging\MessagingDeliveryEvent;
use App\Models\Messaging\MessagingSuppression;
use App\Models\Messaging\WhatsappUserId;
use App\Services\Messaging\DeliveryLedger;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use Carbon\CarbonImmutable;
use Illuminate\Database\QueryException;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Session\Middleware\StartSession;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;
use Illuminate\Testing\TestResponse;

beforeEach(function () {
    config([
        'app.key' => 'base64:'.base64_encode(str_repeat('k', 32)),
        'messaging.meta.app_secret' => 'test-meta-app-secret',
        'messaging.meta.verify_token' => 'test-meta-verification-token',
        'messaging.meta.waba_id' => '123456789012345',
        'messaging.meta.phone_number_id' => '109876543210987',
        'messaging.meta.access_token' => null,
        'messaging.meta.sender_ready' => false,
        'messaging.channels.whatsapp.enabled' => false,
    ]);
    $this->travelTo(CarbonImmutable::parse('2026-09-09 07:00:00 UTC'));
    Http::preventStrayRequests();
    Queue::fake();
});

function metaWebhookVerificationUrl(array $overrides = []): string
{
    return '/webhooks/meta/whatsapp?'.http_build_query(array_merge([
        'hub.mode' => 'subscribe',
        'hub.verify_token' => 'test-meta-verification-token',
        'hub.challenge' => '1234567890',
    ], $overrides));
}

function metaWebhookSignature(string $body, string $secret = 'test-meta-app-secret'): string
{
    return 'sha256='.hash_hmac('sha256', $body, $secret);
}

function postMetaWebhookBytes(string $body, ?string $signature): TestResponse
{
    $server = ['CONTENT_TYPE' => 'application/json'];
    if ($signature !== null) {
        $server['HTTP_X_HUB_SIGNATURE_256'] = $signature;
    }

    return test()->call('POST', '/webhooks/meta/whatsapp', [], [], [], $server, $body);
}

function postSignedMetaWebhook(array $payload): TestResponse
{
    $body = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);

    return postMetaWebhookBytes($body, metaWebhookSignature($body));
}

function metaWebhookStatus(array $overrides = []): array
{
    return array_merge([
        'id' => 'wamid.webhook-message-001',
        'status' => 'delivered',
        'timestamp' => (string) now()->getTimestamp(),
        'recipient_id' => '972522345678',
    ], $overrides);
}

function metaWebhookInbound(string $body, array $overrides = []): array
{
    return array_merge([
        'from' => '972522345678',
        'id' => 'wamid.inbound-message-001',
        'timestamp' => (string) now()->getTimestamp(),
        'type' => 'text',
        'text' => ['body' => $body],
    ], $overrides);
}

function metaWebhookEnvelope(array $statuses = [], array $messages = []): array
{
    return [
        'object' => 'whatsapp_business_account',
        'entry' => [[
            'id' => (string) config('messaging.meta.waba_id'),
            'changes' => [[
                'field' => 'messages',
                'value' => [
                    'messaging_product' => 'whatsapp',
                    'metadata' => [
                        'phone_number_id' => (string) config('messaging.meta.phone_number_id'),
                        'display_phone_number' => '+972522345678',
                    ],
                    'statuses' => $statuses,
                    'messages' => $messages,
                ],
            ]],
        ]],
    ];
}

function processQueuedMetaWebhooks(): void
{
    foreach (Queue::pushed(ProcessMetaWebhook::class) as $job) {
        app()->call([$job, 'handle']);
    }
}

it('exempts only the webhook routes from browser throttling and session middleware', function (string $name) {
    $this->withMiddleware(ThrottleRequests::class);
    $router = app('router');
    $middleware = $router->gatherRouteMiddleware($router->getRoutes()->getByName($name));
    foreach ([
        ThrottleRequests::class.':formy.api',
        EncryptCookies::class,
        StartSession::class,
        ImpersonationMiddleware::class,
        CheckUserIsBlocked::class,
        TrackUserActivity::class,
    ] as $excluded) {
        expect($middleware)->not->toContain($excluded);
    }
    expect($router->gatherRouteMiddleware($router->getRoutes()->getByName('user.current')))
        ->toContain(ThrottleRequests::class.':formy.api', EncryptCookies::class, StartSession::class);
})->with(['webhooks.meta.whatsapp.verify', 'webhooks.meta.whatsapp.receive']);

it('accepts a shared-IP callback burst without browser cookies or the global 100-request cap', function () {
    $this->withMiddleware(ThrottleRequests::class);
    $raw = json_encode(metaWebhookEnvelope(), JSON_THROW_ON_ERROR);
    $signature = metaWebhookSignature($raw);

    for ($index = 0; $index < 105; $index++) {
        postMetaWebhookBytes($raw, $signature)->assertOk()->assertHeaderMissing('Set-Cookie');
    }
    $this->get(metaWebhookVerificationUrl())->assertOk()->assertHeaderMissing('Set-Cookie');
    Queue::assertNothingPushed();
});

it('verifies the public subscription with PHP-normalized dotted query parameters', function () {
    parse_str('hub.mode=subscribe&hub.verify_token=test-meta-verification-token&hub.challenge=1234567890', $parsed);
    expect($parsed)->toHaveKeys(['hub_mode', 'hub_verify_token', 'hub_challenge']);

    $this->get(metaWebhookVerificationUrl())
        ->assertOk()
        ->assertContent('1234567890')
        ->assertHeader('Content-Type', 'text/plain; charset=UTF-8');
    Queue::assertNothingPushed();
});

it('also accepts underscore query names and returns the literal plain-text challenge', function () {
    $challenge = '<test-challenge>&encoded=שלום';
    $this->get('/webhooks/meta/whatsapp?'.http_build_query([
        'hub_mode' => 'subscribe',
        'hub_verify_token' => 'test-meta-verification-token',
        'hub_challenge' => $challenge,
    ]))->assertOk()->assertContent($challenge)->assertHeader('Content-Type', 'text/plain; charset=UTF-8');
});

it('rejects bad or missing verification fields without normalizing the supplied token', function (array $overrides) {
    Log::spy();
    $this->get(metaWebhookVerificationUrl($overrides))->assertForbidden()->assertDontSee('test-meta-verification-token');
    Log::shouldHaveReceived('warning')->with('messaging.meta.webhook.rejected', [
        'operation' => 'verify', 'reason' => 'verification_failed',
    ])->once();
})->with([
    'wrong token' => [['hub.verify_token' => 'wrong-verification-token']],
    'missing token' => [['hub.verify_token' => null]],
    'leading whitespace' => [['hub.verify_token' => ' test-meta-verification-token']],
    'trailing whitespace' => [['hub.verify_token' => 'test-meta-verification-token ']],
    'wrong mode' => [['hub.mode' => 'unsubscribe']],
    'missing mode' => [['hub.mode' => null]],
    'missing challenge' => [['hub.challenge' => null]],
    'array token' => [['hub.verify_token' => ['test-meta-verification-token']]],
]);

it('returns an explicit configuration failure when verification is not configured', function () {
    config(['messaging.meta.verify_token' => null]);
    Log::spy();

    $this->get(metaWebhookVerificationUrl())->assertStatus(503);
    Log::shouldHaveReceived('error')->with('messaging.meta.webhook.unconfigured', [
        'operation' => 'verify', 'missing' => ['verify_token'],
    ])->once();
});

it('treats an install with no Meta credentials as not offering the webhook at all', function () {
    config([
        'messaging.meta.app_secret' => null,
        'messaging.meta.verify_token' => null,
        'messaging.meta.waba_id' => null,
        'messaging.meta.phone_number_id' => null,
        'messaging.meta.access_token' => null,
    ]);
    Log::spy();

    $this->get(metaWebhookVerificationUrl())->assertStatus(404);
    postMetaWebhookBytes('{"object":"whatsapp_business_account","entry":[]}', 'sha256='.str_repeat('a', 64))
        ->assertStatus(404);

    // These routes are public, so anyone can call them. A deployment that
    // never set Meta up must not let that traffic raise its alerts.
    Log::shouldNotHaveReceived('error');
    Queue::assertNothingPushed();
});

it('processes signed receipts even when sending is disabled or has no access token', function () {
    postSignedMetaWebhook(metaWebhookEnvelope([metaWebhookStatus()]))->assertOk();

    Queue::assertPushed(ProcessMetaWebhook::class, 1);
    expect(MessagingDeliveryEvent::count())->toBe(0);
    processQueuedMetaWebhooks();
    expect(MessagingDeliveryEvent::count())->toBe(1);
});

it('authenticates the exact raw non-ASCII bytes instead of re-encoding JSON', function () {
    $payload = metaWebhookEnvelope([metaWebhookStatus()], [metaWebhookInbound('שלום, קוד פרטי 819204')]);
    $raw = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    $signature = metaWebhookSignature($raw);

    postMetaWebhookBytes($raw, $signature)->assertOk();
    postMetaWebhookBytes($raw."\n", $signature)->assertForbidden();
    postMetaWebhookBytes(json_encode($payload, JSON_THROW_ON_ERROR), $signature)->assertForbidden();

    Queue::assertPushed(ProcessMetaWebhook::class, 1);
});

it('rejects signatures that are missing malformed truncated or not a full SHA256 digest', function (?string $signature) {
    Log::spy();
    $raw = json_encode(metaWebhookEnvelope([metaWebhookStatus()]), JSON_THROW_ON_ERROR);

    postMetaWebhookBytes($raw, $signature)->assertForbidden();

    Queue::assertNothingPushed();
    expect(MessagingDeliveryEvent::count())->toBe(0);
    Log::shouldHaveReceived('warning')->withArgs(function (string $message, array $context): bool {
        return $message === 'messaging.meta.webhook.rejected'
            && $context['operation'] === 'receive'
            && in_array($context['reason'], ['signature_missing', 'signature_invalid', 'signature_mismatch'], true)
            && count($context) === 2;
    })->once();
})->with([
    'missing' => [null],
    'empty' => [''],
    'wrong digest' => ['sha256='.str_repeat('0', 64)],
    'short digest' => ['sha256='.str_repeat('a', 63)],
    'long digest' => ['sha256='.str_repeat('a', 65)],
    'nonhex digest' => ['sha256='.str_repeat('z', 64)],
    'wrong algorithm' => ['sha1='.str_repeat('a', 64)],
    'trailing bytes' => ['sha256='.str_repeat('a', 64).' extra'],
]);

it('uses the App Secret rather than the verification token to authenticate POSTs', function () {
    $raw = json_encode(metaWebhookEnvelope([metaWebhookStatus()]), JSON_THROW_ON_ERROR);
    postMetaWebhookBytes($raw, metaWebhookSignature($raw, 'test-meta-verification-token'))->assertForbidden();
    Queue::assertNothingPushed();
});

it('returns an explicit configuration failure for missing receipt prerequisites', function (string $key, mixed $value) {
    config([$key => $value]);
    Log::spy();
    $raw = '{"object":"whatsapp_business_account","entry":[]}';

    postMetaWebhookBytes($raw, metaWebhookSignature($raw))->assertStatus(503);

    Queue::assertNothingPushed();
    Log::shouldHaveReceived('error')->withArgs(fn (string $message, array $context) => $message === 'messaging.meta.webhook.unconfigured'
        && $context['operation'] === 'receive' && count($context['missing']) === 1)->once();
})->with([
    'App Secret' => ['messaging.meta.app_secret', null],
    'WABA' => ['messaging.meta.waba_id', null],
    'sender' => ['messaging.meta.phone_number_id', null],
    'malformed sender' => ['messaging.meta.phone_number_id', 'not-a-number-id'],
    'fingerprint key' => ['app.key', null],
]);

it('rejects signed malformed JSON without echoing the payload', function (string $raw) {
    postMetaWebhookBytes($raw, metaWebhookSignature($raw))
        ->assertStatus(400)->assertDontSee('private-secret-819204');
    Queue::assertNothingPushed();
    expect(MessagingDeliveryEvent::count())->toBe(0);
})->with([
    'truncated JSON' => ['{"private-secret-819204":'],
    'invalid UTF8' => ["{\"invalid\":\"\xB1\x31\"}"],
    'scalar JSON' => ['"private-secret-819204"'],
]);

it('rejects oversized signed raw bodies before retaining or dispatching any payload', function () {
    $raw = '{"private-secret-819204":"'.str_repeat('x', MetaWebhookController::MAX_BODY_BYTES).'"}';
    postMetaWebhookBytes($raw, metaWebhookSignature($raw))
        ->assertStatus(413)->assertDontSee('private-secret-819204');

    Queue::assertNothingPushed();
    expect(MessagingDeliveryEvent::count())->toBe(0);
});

it('ignores other Meta objects without dispatching their messages', function () {
    $payload = metaWebhookEnvelope([metaWebhookStatus()], [metaWebhookInbound('STOP')]);
    $payload['object'] = 'page';
    postSignedMetaWebhook($payload)->assertOk();
    Queue::assertNothingPushed();
});

it('filters every entry and change by the configured WABA and sender while retaining valid batches', function () {
    $valid = metaWebhookEnvelope([metaWebhookStatus()], [metaWebhookInbound('STOP')])['entry'][0];
    $secondValid = $valid;
    $secondValid['changes'][0]['value']['statuses'] = [metaWebhookStatus(['status' => 'read'])];
    $secondValid['changes'][0]['value']['messages'] = [];
    $wrongSenderChange = $valid['changes'][0];
    $wrongSenderChange['value']['metadata']['phone_number_id'] = '209876543210987';
    $wrongSenderChange['value']['statuses'][0]['id'] = 'wamid.wrong-sender';
    $valid['changes'][] = $wrongSenderChange;
    $valid['changes'][] = $secondValid['changes'][0];
    $wrongWaba = $valid;
    $wrongWaba['id'] = '223456789012345';
    $payload = ['object' => 'whatsapp_business_account', 'entry' => [$wrongWaba, $valid, $secondValid]];

    postSignedMetaWebhook($payload)->assertOk();

    Queue::assertPushed(ProcessMetaWebhook::class, function (ProcessMetaWebhook $job): bool {
        expect($job->statuses)->toHaveCount(3)
            ->and($job->optOuts)->toHaveCount(1);
        foreach (array_merge($job->statuses, $job->optOuts) as $event) {
            expect($event['waba_id'])->toBe(config('messaging.meta.waba_id'))
                ->and($event['sender_phone_number_id'])->toBe(config('messaging.meta.phone_number_id'));
        }

        return true;
    });
    processQueuedMetaWebhooks();
    expect(MessagingDeliveryEvent::count())->toBe(2)
        ->and(MessagingSuppression::count())->toBe(1);
});

it('never honors opt-outs for another WABA or sender number', function (string $scope) {
    $payload = metaWebhookEnvelope([], [metaWebhookInbound('STOP')]);
    if ($scope === 'waba') {
        $payload['entry'][0]['id'] = '223456789012345';
    } else {
        $payload['entry'][0]['changes'][0]['value']['metadata']['phone_number_id'] = '209876543210987';
    }

    postSignedMetaWebhook($payload)->assertOk();
    Queue::assertNothingPushed();
    expect(MessagingSuppression::count())->toBe(0);
})->with(['waba', 'number']);

it('skips malformed batch members without dropping valid neighboring statuses', function () {
    $payload = metaWebhookEnvelope([
        'invalid-status-member',
        metaWebhookStatus(['status' => 'pending']),
        metaWebhookStatus(['recipient_id' => ['972522345678']]),
        metaWebhookStatus(['timestamp' => 'yesterday']),
        metaWebhookStatus(['biz_opaque_callback_data' => 'https://example.test/private-signing-link']),
        metaWebhookStatus(['id' => ['private-message-body']]),
        metaWebhookStatus(),
    ]);
    $payload['entry'][] = 'invalid-entry-member';
    $payload['entry'][0]['changes'][] = ['field' => 'messages', 'value' => ['metadata' => 'invalid-metadata']];
    $payload['entry'][0]['changes'][] = ['field' => 'account_update', 'value' => $payload['entry'][0]['changes'][0]['value']];

    postSignedMetaWebhook($payload)->assertOk();
    Queue::assertPushed(ProcessMetaWebhook::class, fn (ProcessMetaWebhook $job) => count($job->statuses) === 1);
});

it('queues and persists only normalized safe fields with numeric error codes', function () {
    Log::spy();
    $phone = PhoneNumber::parse('0522345678', 'IL');
    $row = app(DeliveryLedger::class)->begin(new OutboundMessage(
        to: $phone,
        channel: 'whatsapp',
        body: 'private-body 819204 private-signing-link'
    ), 'meta_cloud');
    $payload = metaWebhookEnvelope([
        metaWebhookStatus([
            'status' => 'failed',
            'biz_opaque_callback_data' => $row->uuid,
            'errors' => [[
                'code' => 131047,
                'title' => 'private-body 819204 +972522345678',
                'message' => 'test-meta-app-secret',
                'error_data' => ['details' => 'private-signing-link private-parameter'],
            ]],
            'conversation' => ['private-conversation' => 'private-body'],
        ]),
    ], [metaWebhookInbound('private-body 819204')]);
    $payload['entry'][0]['changes'][0]['value']['contacts'] = [[
        'wa_id' => '972522345678', 'profile' => ['name' => 'private-contact-name'],
    ]];

    postSignedMetaWebhook($payload)->assertOk();
    Queue::assertPushed(ProcessMetaWebhook::class, function (ProcessMetaWebhook $job) use ($row, $phone): bool {
        expect($job->statuses)->toHaveCount(1)
            ->and($job->optOuts)->toBe([])
            ->and($job->statuses[0])->toBe([
                'waba_id' => config('messaging.meta.waba_id'),
                'sender_phone_number_id' => config('messaging.meta.phone_number_id'),
                'provider_message_id' => 'wamid.webhook-message-001',
                'recipient_hash' => RecipientConsent::fingerprint($phone),
                'correlation_uuid' => $row->uuid,
                'status' => 'failed',
                'occurred_at' => now()->getTimestamp(),
                'error_code' => '131047',
            ]);
        $serialized = serialize($job);
        foreach (['972522345678', '819204', 'private-', 'test-meta-app-secret', 'test-meta-verification-token'] as $sensitive) {
            expect($serialized)->not->toContain($sensitive);
        }

        return true;
    });
    expect(MessagingDeliveryEvent::count())->toBe(0);
    processQueuedMetaWebhooks();
    $serialized = $row->refresh()->toJson().MessagingDeliveryEvent::first()->toJson();
    foreach (['972522345678', '819204', 'private-', 'test-meta-app-secret'] as $sensitive) {
        expect($serialized)->not->toContain($sensitive);
    }
    expect($row->status)->toBe('failed')->and($row->error_code)->toBe('131047');
    Log::shouldNotHaveReceived('warning');
    Log::shouldNotHaveReceived('error');
});

it('omits nonnumeric provider error codes and all descriptive error details', function () {
    postSignedMetaWebhook(metaWebhookEnvelope([metaWebhookStatus([
        'status' => 'failed',
        'errors' => [['code' => 'private-error-819204', 'title' => 'private-body', 'message' => 'private-contents']],
    ])]))->assertOk();
    processQueuedMetaWebhooks();

    expect(MessagingDeliveryEvent::first()->error_code)->toBeNull()
        ->and(MessagingDeliveryEvent::first()->toJson())->not->toContain('private-');
});

it('acknowledges retries but persists each status transition only once including seven-day retries', function () {
    $payload = metaWebhookEnvelope([
        metaWebhookStatus(['status' => 'sent']),
        metaWebhookStatus(['status' => 'delivered']),
        metaWebhookStatus(['status' => 'read']),
    ]);
    postSignedMetaWebhook($payload)->assertOk();
    processQueuedMetaWebhooks();
    $this->travel(7)->days();
    postSignedMetaWebhook($payload)->assertOk();
    processQueuedMetaWebhooks();

    expect(MessagingDeliveryEvent::count())->toBe(3)
        ->and(MessagingDeliveryEvent::whereNull('delivery_id')->count())->toBe(3);
});

it('recognizes exact English and Hebrew opt-out keywords without queuing text or full numbers', function (string $keyword) {
    postSignedMetaWebhook(metaWebhookEnvelope([], [metaWebhookInbound($keyword)]))->assertOk();

    Queue::assertPushed(ProcessMetaWebhook::class, function (ProcessMetaWebhook $job): bool {
        expect($job->statuses)->toBe([])
            ->and($job->optOuts)->toBe([[
                'waba_id' => config('messaging.meta.waba_id'),
                'sender_phone_number_id' => config('messaging.meta.phone_number_id'),
                'recipient_hash' => RecipientConsent::fingerprint(PhoneNumber::parse('0522345678', 'IL')),
                'occurred_at' => now()->getTimestamp(),
                'opt_out' => true,
            ]])
            ->and(serialize($job))->not->toContain('972522345678');

        return true;
    });
    processQueuedMetaWebhooks();
    expect(MessagingSuppression::count())->toBe(1)
        ->and(MessagingConsent::count())->toBe(0)
        ->and(MessagingDeliveryEvent::count())->toBe(0);
})->with(['STOP', ' unsubscribe ', 'Quit', 'CANCEL', 'END', 'הסר', 'הסרה', 'הפסק']);

it('does not create an inbox grant consent or send replies for ordinary inbound messages', function (string $body) {
    postSignedMetaWebhook(metaWebhookEnvelope([], [metaWebhookInbound($body)]))->assertOk();

    Queue::assertNothingPushed();
    expect(MessagingSuppression::count())->toBe(0)
        ->and(MessagingConsent::count())->toBe(0)
        ->and(MessagingDeliveryEvent::count())->toBe(0);
})->with(['START', 'שלום', 'please STOP now', 'STOP!', '819204', 'I consent']);

it('makes repeated opt-outs idempotent and does not override a later manual restoration', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    config(['messaging.pilot_workspace_ids' => [$workspace->id]]);
    $phone = PhoneNumber::parse('0522345678', 'IL');
    $message = new OutboundMessage(to: $phone, channel: 'whatsapp', body: 'private-invitation');
    $consent = app(RecipientConsent::class);
    $consent->grant($workspace->id, $phone, 'whatsapp', 'test-recorded-consent');
    expect($consent->blockedReason($message, $workspace->id))->toBeNull();

    $optOutAt = now()->getTimestamp();
    $payload = metaWebhookEnvelope([], [metaWebhookInbound('STOP')]);
    postSignedMetaWebhook($payload)->assertOk();
    processQueuedMetaWebhooks();
    processQueuedMetaWebhooks();
    expect($consent->blockedReason($message, $workspace->id))->toBe('recipient_opted_out')
        ->and(MessagingSuppression::count())->toBe(1)
        ->and(MessagingSuppression::first()->last_opt_out_at->getTimestamp())->toBe($optOutAt);

    $this->travel(1)->minutes();
    $consent->grant($workspace->id, $phone, 'whatsapp', 'test-new-manual-consent', restore: true);
    postSignedMetaWebhook($payload)->assertOk();
    processQueuedMetaWebhooks();
    expect($consent->blockedReason($message, $workspace->id))->toBeNull();

    $this->travel(1)->minutes();
    postSignedMetaWebhook(metaWebhookEnvelope([], [metaWebhookInbound('הסר')]))->assertOk();
    processQueuedMetaWebhooks();
    expect($consent->blockedReason($message, $workspace->id))->toBe('recipient_opted_out')
        ->and(MessagingSuppression::first()->last_opt_out_at->getTimestamp())->toBe(now()->getTimestamp());
});

it('does not grant consent from ordinary inbound traffic after an opt-out', function () {
    postSignedMetaWebhook(metaWebhookEnvelope([], [metaWebhookInbound('STOP')]))->assertOk();
    processQueuedMetaWebhooks();
    $suppression = MessagingSuppression::first();
    $this->travel(1)->minutes();
    postSignedMetaWebhook(metaWebhookEnvelope([], [metaWebhookInbound('START')]))->assertOk();

    expect($suppression->refresh()->isActive())->toBeTrue()
        ->and(MessagingConsent::count())->toBe(0);
    Queue::assertPushed(ProcessMetaWebhook::class, 1);
});

it('returns a retryable HTTP failure rather than falsely acknowledging unavailable queues', function () {
    Log::spy();
    Bus::shouldReceive('dispatch')->once()->andThrow(new QueryException(
        'testing',
        'insert into jobs',
        [],
        new RuntimeException('private-queue-credentials private-body-819204'),
    ));

    postSignedMetaWebhook(metaWebhookEnvelope([metaWebhookStatus()]))
        ->assertStatus(503)->assertDontSee('private-');

    Log::shouldHaveReceived('error')->with('messaging.meta.webhook.queue_unavailable', ['operation' => 'receive'])->once();
    Queue::assertNothingPushed();
});

it('propagates unexpected dispatch errors instead of concealing programming failures', function () {
    $this->withoutExceptionHandling();
    Bus::shouldReceive('dispatch')->once()->andThrow(new LogicException('Unexpected dispatch bug.'));

    expect(fn () => postSignedMetaWebhook(metaWebhookEnvelope([metaWebhookStatus()])))
        ->toThrow(LogicException::class, 'Unexpected dispatch bug.');
});

it('logs only structured rejection reasons and never received secrets signatures phones or text', function () {
    Log::spy();
    $raw = json_encode(metaWebhookEnvelope([], [metaWebhookInbound('private-body 819204 test-meta-app-secret')]), JSON_THROW_ON_ERROR);
    $signature = metaWebhookSignature($raw, 'private-wrong-secret');

    postMetaWebhookBytes($raw, $signature)->assertForbidden()->assertDontSee('private-');

    Log::shouldHaveReceived('warning')->with('messaging.meta.webhook.rejected', [
        'operation' => 'receive', 'reason' => 'signature_mismatch',
    ])->once();
    Log::shouldNotHaveReceived('error');
});

/*
 * WhatsApp business-scoped user IDs (BSUIDs). Meta names a user by `user_id`
 * beside their phone, and by `user_id` alone once they adopt a username and
 * neither side has messaged the other for 30 days.
 */
function metaWebhookUserId(): string
{
    return 'IL.13491208655302741918';
}

function metaWebhookWithContacts(array $payload, array $contacts): array
{
    $payload['entry'][0]['changes'][0]['value']['contacts'] = $contacts;

    return $payload;
}

/** An inbound message or status that names its user by user ID only. */
function withoutPhone(array $event): array
{
    unset($event['from'], $event['recipient_id']);

    return $event;
}

it('learns which phone a business-scoped user ID belongs to and keeps only keyed hashes', function (string $source) {
    $userId = metaWebhookUserId();
    $payload = match ($source) {
        'status' => metaWebhookEnvelope([metaWebhookStatus(['recipient_user_id' => $userId])]),
        'message' => metaWebhookEnvelope([], [metaWebhookInbound('תודה', ['from_user_id' => $userId])]),
        'contact card' => metaWebhookWithContacts(metaWebhookEnvelope([], [metaWebhookInbound('תודה')]), [[
            'wa_id' => '972522345678', 'user_id' => $userId, 'profile' => ['name' => 'private-contact-name'],
        ]]),
    };
    $pair = [
        'user_hash' => RecipientConsent::userIdFingerprint($userId),
        'recipient_hash' => RecipientConsent::fingerprint(PhoneNumber::parse('0522345678', 'IL')),
    ];

    postSignedMetaWebhook($payload)->assertOk();

    Queue::assertPushed(ProcessMetaWebhook::class, function (ProcessMetaWebhook $job) use ($pair, $userId): bool {
        expect($job->identities)->toBe([$pair])
            ->and(serialize($job))->not->toContain($userId)->not->toContain('972522345678');

        return true;
    });
    processQueuedMetaWebhooks();
    expect(WhatsappUserId::sole()->only(['user_id_hash', 'recipient_hash']))->toBe([
        'user_id_hash' => $pair['user_hash'],
        'recipient_hash' => $pair['recipient_hash'],
    ])
        ->and(WhatsappUserId::sole()->toJson())->not->toContain($userId)->not->toContain('972522345678')
        ->and(MessagingSuppression::count())->toBe(0);
})->with(['status', 'message', 'contact card']);

it('applies an opt-out named only by user ID to the phone that ID was last seen with', function (string $carrier) {
    $userId = metaWebhookUserId();
    postSignedMetaWebhook(metaWebhookEnvelope([metaWebhookStatus(['recipient_user_id' => $userId])]))->assertOk();
    processQueuedMetaWebhooks();

    $this->travel(31)->days();
    $optOut = withoutPhone(metaWebhookInbound('הסר'));
    $payload = $carrier === 'from_user_id'
        ? metaWebhookEnvelope([], [$optOut + ['from_user_id' => $userId]])
        : metaWebhookWithContacts(metaWebhookEnvelope([], [$optOut]), [[
            'user_id' => $userId, 'profile' => ['name' => 'private-contact-name', 'username' => 'private-username'],
        ]]);
    postSignedMetaWebhook($payload)->assertOk();
    processQueuedMetaWebhooks();

    $suppression = MessagingSuppression::sole();
    expect($suppression->recipient_hash)->toBe(RecipientConsent::fingerprint(PhoneNumber::parse('0522345678', 'IL')))
        ->and($suppression->isActive())->toBeTrue()
        ->and($suppression->last_opt_out_at->getTimestamp())->toBe(now()->getTimestamp());
})->with(['from_user_id', 'contact card']);

it('resolves a user-ID-only opt-out through a pair from the same webhook', function () {
    $userId = metaWebhookUserId();

    postSignedMetaWebhook(metaWebhookEnvelope(
        [metaWebhookStatus(['recipient_user_id' => $userId])],
        [withoutPhone(metaWebhookInbound('STOP', ['from_user_id' => $userId]))],
    ))->assertOk();
    processQueuedMetaWebhooks();

    expect(MessagingSuppression::sole()->recipient_hash)
        ->toBe(RecipientConsent::fingerprint(PhoneNumber::parse('0522345678', 'IL')));
});

it('logs an opt-out from a user ID never seen beside a phone without identifiers and still acknowledges it', function () {
    Log::spy();

    postSignedMetaWebhook(metaWebhookEnvelope([], [
        withoutPhone(metaWebhookInbound('הסר', ['from_user_id' => metaWebhookUserId()])),
    ]))->assertOk();
    processQueuedMetaWebhooks();

    expect(MessagingSuppression::count())->toBe(0)
        ->and(WhatsappUserId::count())->toBe(0);
    Log::shouldHaveReceived('warning')
        ->with('messaging.meta.webhook.opt_out_unresolved', ['channel' => 'whatsapp'])->once();
});

it('attributes a status named only by user ID to the phone that ID was last seen with', function () {
    $userId = metaWebhookUserId();
    $phone = PhoneNumber::parse('0522345678', 'IL');
    $row = app(DeliveryLedger::class)->begin(new OutboundMessage(
        to: $phone, channel: 'whatsapp', body: 'private-body',
    ), 'meta_cloud');
    postSignedMetaWebhook(metaWebhookEnvelope([metaWebhookStatus([
        'status' => 'sent', 'recipient_user_id' => $userId, 'biz_opaque_callback_data' => $row->uuid,
    ])]))->assertOk();
    processQueuedMetaWebhooks();

    $this->travel(1)->minutes();
    postSignedMetaWebhook(metaWebhookEnvelope([withoutPhone(metaWebhookStatus([
        'status' => 'delivered', 'recipient_user_id' => $userId, 'biz_opaque_callback_data' => $row->uuid,
    ]))]))->assertOk();
    processQueuedMetaWebhooks();

    expect($row->refresh()->status)->toBe('delivered')
        ->and(MessagingDeliveryEvent::where('status', 'delivered')->sole()->recipient_hash)
        ->toBe(RecipientConsent::fingerprint($phone));
});

it('drops a status from a user ID never seen beside a phone and says so without identifiers', function () {
    Log::spy();

    postSignedMetaWebhook(metaWebhookEnvelope([withoutPhone(metaWebhookStatus([
        'recipient_user_id' => metaWebhookUserId(),
    ]))]))->assertOk();
    processQueuedMetaWebhooks();

    expect(MessagingDeliveryEvent::count())->toBe(0);
    Log::shouldHaveReceived('info')
        ->with('messaging.meta.webhook.status_unresolved', ['channel' => 'whatsapp'])->once();
});

it('keeps phone-named statuses and opt-outs exactly as before, user ID or not', function (bool $withUserId) {
    $extra = fn (string $key) => $withUserId ? [$key => metaWebhookUserId()] : [];

    postSignedMetaWebhook(metaWebhookEnvelope(
        [metaWebhookStatus($extra('recipient_user_id'))],
        [metaWebhookInbound('הסר', $extra('from_user_id'))],
    ))->assertOk();

    Queue::assertPushed(ProcessMetaWebhook::class, function (ProcessMetaWebhook $job) use ($withUserId): bool {
        expect(array_keys($job->statuses[0]))->toBe([
            'waba_id', 'sender_phone_number_id', 'provider_message_id', 'recipient_hash',
            'correlation_uuid', 'status', 'occurred_at', 'error_code',
        ])
            ->and(array_keys($job->optOuts[0]))->toBe([
                'waba_id', 'sender_phone_number_id', 'recipient_hash', 'occurred_at', 'opt_out',
            ])
            ->and($job->identities)->toHaveCount($withUserId ? 1 : 0);

        return true;
    });
    processQueuedMetaWebhooks();
    expect(MessagingSuppression::sole()->recipient_hash)
        ->toBe(RecipientConsent::fingerprint(PhoneNumber::parse('0522345678', 'IL')))
        ->and(MessagingDeliveryEvent::count())->toBe(1)
        ->and(WhatsappUserId::count())->toBe($withUserId ? 1 : 0);
})->with(['phone only' => [false], 'phone and user ID' => [true]]);

it('ignores events that name no phone and no valid business-scoped user ID', function (string $userId) {
    postSignedMetaWebhook(metaWebhookEnvelope(
        [withoutPhone(metaWebhookStatus(['recipient_user_id' => $userId]))],
        [withoutPhone(metaWebhookInbound('STOP', ['from_user_id' => $userId]))],
    ))->assertOk();

    Queue::assertNothingPushed();
})->with(['parent ID' => ['US.ENT.11815799212886844830'], 'no ID' => ['IL.'], 'no country' => ['13491208655302741918'],
    'punctuation' => ['IL.1349-1208'], 'long country' => ['ISR.1349120865']]);

it('still processes a job queued before user IDs were learned', function () {
    $optOut = [
        'waba_id' => config('messaging.meta.waba_id'),
        'sender_phone_number_id' => config('messaging.meta.phone_number_id'),
        'recipient_hash' => RecipientConsent::fingerprint(PhoneNumber::parse('0522345678', 'IL')),
        'occurred_at' => now()->getTimestamp(),
        'opt_out' => true,
    ];
    // What unserializing a job from before `identities` existed gives:
    // the constructor never runs, so that property stays uninitialized.
    $job = (new ReflectionClass(ProcessMetaWebhook::class))->newInstanceWithoutConstructor();
    Closure::bind(function () use ($optOut): void {
        $this->statuses = [];
        $this->optOuts = [$optOut];
    }, $job, ProcessMetaWebhook::class)();

    app()->call([$job, 'handle']);

    expect(MessagingSuppression::sole()->isActive())->toBeTrue();
});
