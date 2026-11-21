<?php

use Illuminate\Support\Facades\Config;
use Sentry\ClientBuilder;
use Sentry\Event;
use Sentry\Severity;
use Sentry\State\Hub;
use Sentry\Transport\Result;
use Sentry\Transport\ResultStatus;
use Sentry\Transport\TransportInterface;

/**
 * Paddle Billing API keys expire — 90 days by default, one year at most — and an
 * expired key cannot be revalidated, only replaced. The production key expired
 * on 2026-08-02 and every Paddle call failed for nine days: no new
 * subscriptions, no invoice downloads, no billing portal, so a past_due
 * customer had no way to fix their card.
 *
 * Paddle warns seven days ahead via `api_key.expiring`. We simply were not
 * listening. These tests keep it that way only if they actually assert an event
 * left the building, which is why they use a recording transport.
 */
/**
 * These tests swap the global Sentry hub, which is process-wide static state.
 * Without restoring it every later test in the run inherits the stand-in — the
 * throwing hub below turned a green suite into 89 unrelated failures once.
 */
beforeEach(function () {
    $this->originalSentryHub = \Sentry\SentrySdk::getCurrentHub();

    // Paddle sends api_key.* for every key on the seller account, so the
    // handler compares the event against the key this app authenticates with.
    // Every test below except the ones explicitly about a foreign key means
    // "this is our key", so say so once here rather than in each of them. The
    // value is the full secret whose redacted form the fixture carries.
    Config::set('cashier.api_key', 'pdl_live_apikey_01jkdpbhazrestofthesecret');
});

afterEach(function () {
    \Sentry\SentrySdk::setCurrentHub($this->originalSentryHub);
});

function captureWebhookSentryEvents(): ArrayObject
{
    $captured = new ArrayObject();

    $transport = new class ($captured) implements TransportInterface {
        public function __construct(private ArrayObject $captured)
        {
        }

        public function send(Event $event): Result
        {
            $this->captured[] = $event;

            return new Result(ResultStatus::success());
        }

        public function close(?int $timeout = null): Result
        {
            return new Result(ResultStatus::success());
        }
    };

    $client = (new ClientBuilder(new \Sentry\Options(['dsn' => 'https://public@example.test/1'])))
        ->setTransport($transport)->getClient();

    \Sentry\SentrySdk::setCurrentHub(new Hub($client));

    return $captured;
}

/**
 * The api_key events this suite is about, identified by their tag.
 *
 * Filtering matters: the ambient environment also pushes events through the
 * same transport (PHP 8.5 deprecation notices locally, tracing transactions),
 * and a raw count assertion would fail for reasons unrelated to the handler.
 */
function apiKeyIssues(ArrayObject $captured): array
{
    return array_values(array_filter(
        iterator_to_array($captured),
        fn (Event $event) => isset($event->getTags()['paddle_api_key_state'])
    ));
}

function apiKeyWebhook(string $eventType, array $overrides = []): array
{
    // Mirrors Paddle's published example payload field-for-field, including the
    // seven fields beyond the five we read. Using a hand-waved fixture here
    // would let a schema mismatch pass locally and fail in production, which is
    // the entire failure mode this suite exists to prevent.
    // @see https://developer.paddle.com/webhooks/api-keys/api-key-expiring
    return [
        'event_id' => 'evt_01jkdr0rc527wcjdg1txsdxhtj',
        'event_type' => $eventType,
        'occurred_at' => '2026-08-02T10:44:00.000000Z',
        'notification_id' => 'ntf_01jkdr1mgbe62eqkh3p0fq8b0m',
        'data' => array_merge([
            'id' => 'apikey_01jkdpbhazdpn3wpcya45as9tg',
            'name' => 'Formy production server',
            'description' => 'Used by the API, queue and scheduler tiers.',
            // Paddle types this as ApiKeySecretRedacted: always ends in ****.
            'key' => 'pdl_live_apikey_01jkdpbhaz****',
            'status' => 'active',
            'permissions' => ['customer.read', 'customer.write', 'transaction.read'],
            'expires_at' => '2026-08-02T10:44:00.000000Z',
            'rotatable' => true,
            'last_used_at' => '2026-08-02T10:43:00.000000Z',
            'created_at' => '2026-05-04T10:44:00.000000Z',
            'updated_at' => '2026-05-04T10:44:00.000000Z',
            'exposed_at' => null,
        ], $overrides),
    ];
}

function postApiKeyWebhook(array $payload)
{
    // The signature middleware is exercised by the existing webhook tests; this
    // suite is about what the handlers do once an event is accepted.
    Config::set('cashier.webhook_secret', null);

    return test()->postJson('/paddle/webhook', $payload);
}

it('raises a fatal Sentry issue when the Paddle API key expires', function () {
    $captured = captureWebhookSentryEvents();

    postApiKeyWebhook(apiKeyWebhook('api_key.expired', ['status' => 'expired']))->assertOk();

    $issues = apiKeyIssues($captured);
    expect($issues)->toHaveCount(1);

    $event = $issues[0];
    expect($event->getLevel())->toEqual(Severity::fatal());
    expect($event->getTags()['paddle_api_key_state'])->toBe('expired');
    expect($event->getMessage())->toContain('expired');
});

it('warns ahead of time when Paddle says the key is about to expire', function () {
    $captured = captureWebhookSentryEvents();

    postApiKeyWebhook(apiKeyWebhook('api_key.expiring', ['status' => 'active']))->assertOk();

    $event = apiKeyIssues($captured)[0];
    // Not fatal: billing still works, this is the seven-day heads-up.
    expect($event->getLevel())->toEqual(Severity::warning());
    expect($event->getTags()['paddle_api_key_state'])->toBe('expiring');

    // A warning must not collapse into the same Sentry issue as an actual
    // expiry, or resolving one would hide the other.
    expect($event->getFingerprint())->not->toContain('expired');
});

it('treats a revoked key as urgently as an expired one', function () {
    $captured = captureWebhookSentryEvents();

    postApiKeyWebhook(apiKeyWebhook('api_key.revoked', ['status' => 'revoked']))->assertOk();

    $event = apiKeyIssues($captured)[0];
    expect($event->getLevel())->toEqual(Severity::fatal());
    expect($event->getTags()['paddle_api_key_state'])->toBe('revoked');
});

it('records the redacted key but never anything that could be a usable secret', function () {
    $captured = captureWebhookSentryEvents();

    postApiKeyWebhook(apiKeyWebhook('api_key.expired', ['status' => 'expired']))->assertOk();

    $serialised = json_encode(apiKeyIssues($captured)[0]->getContexts());
    expect($serialised)->toContain('pdl_live_apikey_01jkdpbhaz****');
    // Nothing resembling a full key may ever appear.
    expect($serialised)->not->toMatch('/pdl_live_apikey_[a-z\d]{20,}/');
});

it('refuses to record a key that is not in the redacted shape', function () {
    $captured = captureWebhookSentryEvents();

    // Defensive: Paddle's schema says the value always ends in ****, but if
    // that ever changed we must not be the ones writing a live credential into
    // an error tracker.
    postApiKeyWebhook(apiKeyWebhook('api_key.expired', [
        'key' => 'pdl_live_apikey_'.str_repeat('0', 26).'NOTAREALKEYFIXTURE',
    ]))->assertOk();

    $serialised = json_encode(apiKeyIssues($captured)[0]->getContexts());
    expect($serialised)->not->toContain('NOTAREALKEYFIXTURE');
    expect($serialised)->toContain('redacted');
});

it('treats a publicly exposed key as urgently as a revoked one', function () {
    $captured = captureWebhookSentryEvents();

    // Paddle's secret scanning may revoke the key automatically, so this is an
    // outage in progress rather than a hygiene note.
    postApiKeyWebhook(apiKeyWebhook('api_key_exposure.created', [
        'exposed_at' => '2026-08-11T01:00:00.000000Z',
    ]))->assertOk();

    $event = apiKeyIssues($captured)[0];
    expect($event->getLevel())->toEqual(Severity::fatal());
    expect($event->getTags()['paddle_api_key_state'])->toBe('exposed');
});

it('records how to remediate, not just that something broke', function () {
    $captured = captureWebhookSentryEvents();

    postApiKeyWebhook(apiKeyWebhook('api_key.expiring'))->assertOk();

    $contexts = apiKeyIssues($captured)[0]->getContexts();

    // The context name must not look like a credential. Sentry's server-side
    // scrubber nulls the whole object when it does, which is exactly how the
    // first version of this shipped: the tag arrived, the actionable detail
    // did not. Verified against the live project.
    expect($contexts)->toHaveKey('paddle_credential');
    expect($contexts)->not->toHaveKey('paddle_api_key');

    $context = $contexts['paddle_credential'];
    // rotatable decides the remedy: a rotatable key can have its expiry
    // extended in place through Secrets Manager, an expired one cannot.
    expect($context['rotatable'])->toBeTrue();
    expect($context['last_used_at'])->not->toBeNull();
    // Stored without the `apikey_` prefix so Sentry's value scrubber does not
    // filter the id as if it were a secret.
    expect($context['key_id_suffix'])->toBe('01jkdpbhazdpn3wpcya45as9tg');
    expect($context['key_id_suffix'])->not->toStartWith('apikey_');
});

it('handles an api_key event whose payload is missing the data block', function () {
    $captured = captureWebhookSentryEvents();

    // A malformed webhook must not 500: Paddle retries failures, so a crash
    // here would turn one bad event into a retry storm.
    postApiKeyWebhook([
        'event_id' => 'evt_test_bare',
        'event_type' => 'api_key.expired',
    ])->assertOk();

    expect(apiKeyIssues($captured))->toHaveCount(1);
});

/**
 * Paddle sends api_key.* for every key on the seller account, not only the one
 * this app authenticates with. The account carries keys for other integrations,
 * so an expiry is not necessarily *our* expiry.
 *
 * This is not hypothetical. On 2026-08-31 a key named "For Owner Tools" expired
 * and the alert said "all Paddle API calls are failing" at fatal. It was read as
 * a Formy billing outage for two days, while production had not thrown a single
 * Paddle error in that window and the key Formy authenticates with was a
 * different one entirely.
 */
it('does not call someone else’s expired key our outage', function () {
    Config::set('cashier.api_key', 'pdl_live_apikey_01ourownkey0000000000000000');
    $captured = captureWebhookSentryEvents();

    postApiKeyWebhook(apiKeyWebhook('api_key.expired', [
        'status' => 'expired',
        'name' => 'For Owner Tools',
        'key' => 'pdl_live_apikey_01someoneelse****',
    ]))->assertOk();

    $event = apiKeyIssues($captured)[0];

    // Reported — it is the same account and worth knowing — but not ours to be
    // paged for, and never described as our outage.
    expect($event->getLevel())->toEqual(Severity::warning());
    expect($event->getTags()['paddle_api_key_is_ours'])->toBe('no');
    expect($event->getMessage())->toContain('does not use');
    expect($event->getMessage())->not->toContain('all Paddle API calls are failing');
    expect($event->getContexts()['paddle_credential']['belongs_to_this_app'])->toBeFalse();
});

it('still treats our own expired key as fatal', function () {
    Config::set('cashier.api_key', 'pdl_live_apikey_01jkdpbhazrestofthesecret');
    $captured = captureWebhookSentryEvents();

    // The default fixture's redacted value is this key's prefix.
    postApiKeyWebhook(apiKeyWebhook('api_key.expired', ['status' => 'expired']))->assertOk();

    $event = apiKeyIssues($captured)[0];
    expect($event->getLevel())->toEqual(Severity::fatal());
    expect($event->getTags()['paddle_api_key_is_ours'])->toBe('yes');
    expect($event->getMessage())->toContain('all Paddle API calls are failing');
});

it('downgrades a foreign key’s expiry warning to information', function () {
    Config::set('cashier.api_key', 'pdl_live_apikey_01ourownkey0000000000000000');
    $captured = captureWebhookSentryEvents();

    postApiKeyWebhook(apiKeyWebhook('api_key.expiring', [
        'key' => 'pdl_live_apikey_01someoneelse****',
    ]))->assertOk();

    $event = apiKeyIssues($captured)[0];
    expect($event->getLevel())->toEqual(Severity::info());
    expect($event->getTags()['paddle_api_key_is_ours'])->toBe('no');
});

/**
 * When the comparison cannot be made, the alert must get louder rather than
 * quieter. A missing config or an unexpected payload shape is a reason to
 * involve a human, not a reason to stay quiet about a possible billing outage.
 */
it('keeps the original severity when ownership cannot be determined', function (
    ?string $configured,
    string $webhookKey,
) {
    Config::set('cashier.api_key', $configured);
    $captured = captureWebhookSentryEvents();

    postApiKeyWebhook(apiKeyWebhook('api_key.expired', [
        'status' => 'expired',
        'key' => $webhookKey,
    ]))->assertOk();

    $event = apiKeyIssues($captured)[0];
    expect($event->getLevel())->toEqual(Severity::fatal());
    expect($event->getTags()['paddle_api_key_is_ours'])->toBe('unknown');
})->with([
    'no key configured' => [null, 'pdl_live_apikey_01anything****'],
    'webhook value not redacted' => ['pdl_live_apikey_01ourownkey0000', 'not-a-paddle-key'],
    'prefix identifies nothing' => ['pdl_live_apikey_01ourownkey0000', 'pdl_live_apikey_****'],
]);

/**
 * The scheme prefix is shared by every key on the account, so matching on it
 * alone would call every key ours — the same bug inverted, and a silent one.
 */
it('never matches on the shared scheme prefix alone', function () {
    Config::set('cashier.api_key', 'pdl_live_apikey_01ourownkey0000000000000000');
    $captured = captureWebhookSentryEvents();

    postApiKeyWebhook(apiKeyWebhook('api_key.expired', [
        'status' => 'expired',
        'key' => 'pdl_live_apikey_****',
    ]))->assertOk();

    expect(apiKeyIssues($captured)[0]->getTags()['paddle_api_key_is_ours'])->toBe('unknown');
});
