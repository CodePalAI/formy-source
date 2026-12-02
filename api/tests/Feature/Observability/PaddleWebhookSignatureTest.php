<?php

use Illuminate\Support\Facades\Config;
use Sentry\Event;
use Sentry\Severity;
use Sentry\State\Hub;
use Sentry\State\HubInterface;
use Sentry\SentrySdk;
use Sentry\Transport\Result;
use Sentry\Transport\ResultStatus;
use Sentry\Transport\TransportInterface;

/*
 * A rejected Paddle webhook returns AccessDeniedHttpException, which Laravel
 * classes as non-reportable. Before this middleware existed, a webhook secret
 * that no longer matched the Paddle destination would drop every inbound event
 * in complete silence while subscription state drifted. These tests assert the
 * rejection actually leaves the process as a Sentry event, and that the four
 * causes stay distinguishable — "wrong secret" and "arrived a bit late" need
 * very different responses.
 */

beforeEach(function () {
    // The hub is process-wide static state. Without save/restore a swapped hub
    // leaks into every later test file in the same process, which is how CI
    // runs the suite.
    $this->originalHub = SentrySdk::getCurrentHub();
});

afterEach(function () {
    SentrySdk::setCurrentHub($this->originalHub);
});

/**
 * ArrayObject rather than a plain array: the transport needs to keep appending
 * after this returns, and a returned array would be a copy.
 */
function captureSignatureEvents(): ArrayObject
{
    $captured = new ArrayObject();

    $client = (new Sentry\ClientBuilder(new Sentry\Options([
        'dsn' => 'https://public@example.test/1',
    ])))->setTransport(new class ($captured) implements TransportInterface {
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
    })->getClient();

    SentrySdk::setCurrentHub(new Hub($client));

    return $captured;
}

/**
 * Only the events this middleware raises. The ambient environment pushes its
 * own events through the same transport, so never assert on a raw count.
 *
 * @return array<int, Event>
 */
function signatureIssues(ArrayObject $captured): array
{
    return array_values(array_filter(
        $captured->getArrayCopy(),
        fn (Event $e) => isset($e->getTags()['paddle_webhook_signature_reason'])
    ));
}

function paddleSignature(string $body, string $secret, int $timestamp): string
{
    return 'ts='.$timestamp.';h1='.hash_hmac('sha256', "{$timestamp}:{$body}", $secret);
}

function postSignedWebhook(array $payload, ?string $signature): Illuminate\Testing\TestResponse
{
    $headers = $signature === null ? [] : ['Paddle-Signature' => $signature];

    return test()->call(
        'POST',
        '/paddle/webhook',
        [],
        [],
        [],
        collect($headers)->mapWithKeys(fn ($v, $k) => ['HTTP_'.str_replace('-', '_', strtoupper($k)) => $v])->all()
            + ['CONTENT_TYPE' => 'application/json'],
        json_encode($payload)
    );
}

$payload = ['event_type' => 'api_key.expiring', 'notification_id' => 'ntfntf_01', 'data' => []];

it('accepts a correctly signed webhook', function () use ($payload) {
    Config::set('cashier.webhook_secret', 'pdl_ntfset_testsecret');
    $captured = captureSignatureEvents();

    $body = json_encode($payload);
    postSignedWebhook($payload, paddleSignature($body, 'pdl_ntfset_testsecret', time()))
        ->assertOk();

    // A valid signature must be silent — no alert fatigue on the happy path.
    expect(signatureIssues($captured))->toHaveCount(0);
});

it('raises a fatal issue when the secret does not match the Paddle destination', function () use ($payload) {
    Config::set('cashier.webhook_secret', 'pdl_ntfset_the_right_secret');
    $captured = captureSignatureEvents();

    $body = json_encode($payload);
    postSignedWebhook($payload, paddleSignature($body, 'pdl_ntfset_a_stale_secret', time()))
        ->assertForbidden();

    $issues = signatureIssues($captured);
    expect($issues)->toHaveCount(1);
    // Every webhook is being dropped and billing state is rotting: fatal.
    expect($issues[0]->getLevel())->toEqual(Severity::fatal());
    expect($issues[0]->getTags()['paddle_webhook_signature_reason'])->toBe('hash_mismatch');
    expect($issues[0]->getMessage())->toContain('does not match');
});

it('distinguishes a stale signature from a wrong secret', function () use ($payload) {
    Config::set('cashier.webhook_secret', 'pdl_ntfset_testsecret');
    $captured = captureSignatureEvents();

    // Correctly signed, but outside the replay window. Reporting this as a
    // secret mismatch would send someone rotating credentials to fix what is
    // actually latency or clock skew.
    $body = json_encode($payload);
    postSignedWebhook($payload, paddleSignature($body, 'pdl_ntfset_testsecret', time() - 600))
        ->assertForbidden();

    $issues = signatureIssues($captured);
    expect($issues)->toHaveCount(1);
    expect($issues[0]->getTags()['paddle_webhook_signature_reason'])->toBe('timestamp_expired');
    expect($issues[0]->getLevel())->toEqual(Severity::error());

    $context = $issues[0]->getContexts()['paddle_webhook'];
    // The age is the whole diagnostic value: it says how far out we are.
    expect($context['signature_age_seconds'])->toBeGreaterThanOrEqual(600);
    expect($context['maximum_variance_seconds'])->toBe(5);
});

it('reports a missing signature header without crashing', function () use ($payload) {
    Config::set('cashier.webhook_secret', 'pdl_ntfset_testsecret');
    $captured = captureSignatureEvents();

    postSignedWebhook($payload, null)->assertForbidden();

    $issues = signatureIssues($captured);
    expect($issues)->toHaveCount(1);
    expect($issues[0]->getTags()['paddle_webhook_signature_reason'])->toBe('header_missing');
    // Almost certainly an unrelated scanner, so it must not page anyone.
    expect($issues[0]->getLevel())->toEqual(Severity::warning());
    expect($issues[0]->getContexts()['paddle_webhook']['signature_age_seconds'])->toBeNull();
});

it('reports a malformed signature header', function () use ($payload) {
    Config::set('cashier.webhook_secret', 'pdl_ntfset_testsecret');
    $captured = captureSignatureEvents();

    postSignedWebhook($payload, 'this-is-not-a-paddle-signature')->assertForbidden();

    $issues = signatureIssues($captured);
    expect($issues)->toHaveCount(1);
    expect($issues[0]->getTags()['paddle_webhook_signature_reason'])->toBe('header_malformed');
});

it('never records the secret or the signature hashes', function () use ($payload) {
    Config::set('cashier.webhook_secret', 'pdl_ntfset_supersecretvalue');
    $captured = captureSignatureEvents();

    $body = json_encode($payload);
    $signature = paddleSignature($body, 'pdl_ntfset_wrong', time());
    postSignedWebhook($payload, $signature)->assertForbidden();

    $issue = signatureIssues($captured)[0];
    $serialised = json_encode([$issue->getContexts(), $issue->getTags(), $issue->getMessage()]);

    expect($serialised)->not->toContain('pdl_ntfset_supersecretvalue');
    expect($serialised)->not->toContain('supersecretvalue');
    // Nor the received hash, which is derived from the attacker's guess but is
    // still noise we have no reason to store.
    expect($serialised)->not->toContain(explode('h1=', $signature)[1]);
});

it('uses a context name that survives Sentry server-side scrubbing', function () use ($payload) {
    Config::set('cashier.webhook_secret', 'pdl_ntfset_testsecret');
    $captured = captureSignatureEvents();

    postSignedWebhook($payload, null)->assertForbidden();

    $contexts = signatureIssues($captured)[0]->getContexts();
    // Sentry nulls an entire context whose name looks like a credential.
    expect($contexts)->toHaveKey('paddle_webhook');
    foreach (array_keys($contexts) as $name) {
        expect($name)->not->toContain('secret');
        expect($name)->not->toContain('api_key');
        expect($name)->not->toContain('token');
    }
});

it('separates the four causes into distinct Sentry issues', function () use ($payload) {
    Config::set('cashier.webhook_secret', 'pdl_ntfset_testsecret');
    $captured = captureSignatureEvents();

    $body = json_encode($payload);
    postSignedWebhook($payload, null);
    postSignedWebhook($payload, 'garbage');
    postSignedWebhook($payload, paddleSignature($body, 'pdl_ntfset_testsecret', time() - 600));
    postSignedWebhook($payload, paddleSignature($body, 'pdl_ntfset_other', time()));

    $fingerprints = array_map(
        fn (Event $e) => $e->getFingerprint(),
        signatureIssues($captured)
    );

    // Four causes, four remedies, so four issues rather than one bucket.
    expect($fingerprints)->toHaveCount(4);
    expect(array_unique(array_map('json_encode', $fingerprints)))->toHaveCount(4);
});

it('never lets a reporting failure turn the rejection into a 500', function () use ($payload) {
    Config::set('cashier.webhook_secret', 'pdl_ntfset_testsecret');

    // A Sentry outage must not change how we answer Paddle.
    SentrySdk::setCurrentHub(new class () implements HubInterface {
        public function getClient(): ?Sentry\ClientInterface
        {
            throw new RuntimeException('Sentry is down');
        }

        public function getLastEventId(): ?Sentry\EventId
        {
            throw new RuntimeException('Sentry is down');
        }

        public function pushScope(): Sentry\State\Scope
        {
            throw new RuntimeException('Sentry is down');
        }

        public function popScope(): bool
        {
            throw new RuntimeException('Sentry is down');
        }

        public function withScope(callable $callback): mixed
        {
            throw new RuntimeException('Sentry is down');
        }

        public function configureScope(callable $callback): void
        {
            throw new RuntimeException('Sentry is down');
        }

        public function bindClient(Sentry\ClientInterface $client): void
        {
        }

        public function addBreadcrumb(Sentry\Breadcrumb $breadcrumb): bool
        {
            throw new RuntimeException('Sentry is down');
        }

        public function captureMessage(string $message, ?Severity $level = null, ?Sentry\EventHint $hint = null): ?Sentry\EventId
        {
            throw new RuntimeException('Sentry is down');
        }

        public function captureException(Throwable $exception, ?Sentry\EventHint $hint = null): ?Sentry\EventId
        {
            throw new RuntimeException('Sentry is down');
        }

        public function captureEvent(Event $event, ?Sentry\EventHint $hint = null): ?Sentry\EventId
        {
            throw new RuntimeException('Sentry is down');
        }

        public function captureLastError(?Sentry\EventHint $hint = null): ?Sentry\EventId
        {
            throw new RuntimeException('Sentry is down');
        }

        public function captureCheckIn(string $slug, Sentry\CheckInStatus $status, $duration = null, ?Sentry\MonitorConfig $monitorConfig = null, ?string $checkInId = null): ?string
        {
            throw new RuntimeException('Sentry is down');
        }

        public function getIntegration(string $className): ?Sentry\Integration\IntegrationInterface
        {
            return null;
        }

        public function startTransaction(Sentry\Tracing\TransactionContext $context, array $customSamplingContext = []): Sentry\Tracing\Transaction
        {
            throw new RuntimeException('Sentry is down');
        }

        public function getTransaction(): ?Sentry\Tracing\Transaction
        {
            return null;
        }

        public function getSpan(): ?Sentry\Tracing\Span
        {
            return null;
        }

        public function setSpan(?Sentry\Tracing\Span $span): HubInterface
        {
            return $this;
        }
    });

    // Not expect()->not->toThrow(): that assertion passes even when the
    // closure throws, which let an earlier mutation survive.
    $caught = null;
    try {
        $response = postSignedWebhook($payload, null);
    } catch (Throwable $e) {
        $caught = $e;
    }

    expect($caught)->toBeNull();
    expect($response->getStatusCode())->toBe(403);
});

it('refuses unsigned webhooks outside testing when no secret is configured', function () use ($payload) {
    // Cashier registers signature verification only when the secret is set, so
    // an unset secret silently turns this route into an unauthenticated way to
    // forge subscription and transaction events. Exercised through the
    // middleware directly because the suite itself runs in the testing
    // environment that is deliberately exempt.
    Config::set('cashier.webhook_secret', null);
    $captured = captureSignatureEvents();
    app()->detectEnvironment(fn () => 'production');

    $middleware = new App\Http\Middleware\VerifyPaddleWebhookSignature();
    $request = Illuminate\Http\Request::create(
        '/paddle/webhook',
        'POST',
        [],
        [],
        [],
        ['CONTENT_TYPE' => 'application/json'],
        json_encode($payload)
    );

    $reachedController = false;
    $caught = null;
    try {
        $middleware->handle($request, function () use (&$reachedController) {
            $reachedController = true;

            return response('ok');
        });
    } catch (Throwable $e) {
        $caught = $e;
    }

    expect($reachedController)->toBeFalse();
    expect($caught)->toBeInstanceOf(
        Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException::class
    );

    $issues = signatureIssues($captured);
    expect($issues)->toHaveCount(1);
    expect($issues[0]->getTags()['paddle_webhook_signature_reason'])->toBe('secret_missing');
    // Nothing can be verified, so this is an outage, not a warning.
    expect($issues[0]->getLevel())->toEqual(Severity::fatal());
});

it('still lets the test suite drive the webhook without a signature', function () use ($payload) {
    // Documents the deliberate carve-out the rest of the webhook suites rely on.
    Config::set('cashier.webhook_secret', null);

    postSignedWebhook($payload, null)->assertOk();
});

it('logs a forged event type or notification id by its shape only', function () {
    Config::set('cashier.webhook_secret', 'pdl_ntfset_testsecret');
    $captured = captureSignatureEvents();
    $logged = [];
    Illuminate\Support\Facades\Log::listen(function ($message) use (&$logged) {
        if ($message->message === 'Paddle webhook signature rejected') {
            $logged[] = $message->context;
        }
    });

    $forged = "x\n1 production.INFO: StudioStartingAnswered x\n1 production.CRITICAL: AiProviderUnavailable: x";
    postSignedWebhook(['event_type' => $forged, 'notification_id' => ['a', 'b']], null)->assertForbidden();
    postSignedWebhook(['event_type' => str_repeat('a', 65), 'notification_id' => 'ntf_01h8bkrfe7w1vwf8xmsyp0bh2c x'], null)->assertForbidden();

    $contexts = array_map(fn (Event $e) => $e->getContexts()['paddle_webhook'], signatureIssues($captured));
    expect($logged)->toHaveCount(2)->and($contexts)->toHaveCount(2);
    foreach ([$logged, $contexts] as $sink) {
        expect($sink[0]['event_type'])->toBe(['type' => 'string', 'length' => strlen($forged)])
            ->and($sink[0]['notification_id'])->toBe(['type' => 'array', 'length' => 2])
            ->and($sink[1]['event_type'])->toBe(['type' => 'string', 'length' => 65])
            ->and($sink[1]['notification_id'])->toBe(['type' => 'string', 'length' => 32])
            ->and(json_encode($sink))->not->toContain('production.');
    }
});

it('logs an event type and notification id shaped like Paddle\'s as they came', function () {
    Config::set('cashier.webhook_secret', 'pdl_ntfset_testsecret');
    $captured = captureSignatureEvents();

    postSignedWebhook(['event_type' => 'subscription.past_due', 'notification_id' => 'ntf_01h8bkrfe7w1vwf8xmsyp0bh2c'], null)
        ->assertForbidden();

    $context = signatureIssues($captured)[0]->getContexts()['paddle_webhook'];
    expect($context['event_type'])->toBe('subscription.past_due')
        ->and($context['notification_id'])->toBe('ntf_01h8bkrfe7w1vwf8xmsyp0bh2c');
});
