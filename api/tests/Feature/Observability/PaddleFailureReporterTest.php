<?php

use App\Service\Billing\PaddleFailureReporter;
use Laravel\Paddle\Exceptions\PaddleException;
use Sentry\ClientBuilder;
use Sentry\Event;
use Sentry\Severity;
use Sentry\State\Hub;
use Sentry\Transport\Result;
use Sentry\Transport\ResultStatus;
use Sentry\Transport\TransportInterface;

/**
 * These tests exist because the failure they guard against is invisible by
 * construction. `config/logging.php` has no Sentry channel and
 * `config/sentry.php` enables `logs` only under `breadcrumbs`, so a caught
 * PaddleException plus Log::warning() raises nothing in Sentry.
 *
 * The production API key expired on 2026-08-02 and every Paddle call failed for
 * nine days without a single alert. Asserting "an event was actually sent" is
 * the only thing that keeps this from silently regressing.
 */

/**
 * These tests swap the global Sentry hub, which is process-wide static state.
 * Without restoring it every later test in the run inherits the stand-in — the
 * throwing hub below turned a green suite into 89 unrelated failures once.
 */
beforeEach(function () {
    $this->originalSentryHub = \Sentry\SentrySdk::getCurrentHub();
});

afterEach(function () {
    \Sentry\SentrySdk::setCurrentHub($this->originalSentryHub);
});

/** Installs a Sentry hub whose transport records events instead of sending. */
function captureSentryEvents(): ArrayObject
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

    $client = (new ClientBuilder(new \Sentry\Options([
        'dsn' => 'https://public@example.test/1',
    ])))->setTransport($transport)->getClient();

    \Sentry\SentrySdk::setCurrentHub(new Hub($client));

    return $captured;
}

function paddleError(string $code, string $detail): PaddleException
{
    return (new PaddleException("Paddle API error '{$detail}' occurred"))
        ->setError(['type' => 'request_error', 'code' => $code, 'detail' => $detail]);
}

it('reports a handled Paddle failure to Sentry instead of only logging it', function () {
    $captured = captureSentryEvents();

    PaddleFailureReporter::report(
        paddleError('not_found', 'Entity not found'),
        'billing.invoice_url',
        ['user_id' => 42]
    );

    expect($captured)->toHaveCount(1);

    $event = $captured[0];
    expect($event->getTags()['paddle_operation'])->toBe('billing.invoice_url');
    expect($event->getTags()['paddle_error_code'])->toBe('not_found');
    expect($event->getTags()['paddle_credential_failure'])->toBe('no');
});

it('escalates a broken credential to fatal and groups it away from the endpoint', function () {
    $captured = captureSentryEvents();

    // The exact error the expired production key returned for nine days.
    PaddleFailureReporter::report(
        paddleError('forbidden', "You aren't permitted to perform this request."),
        'checkout.create_customer',
        ['user_id' => 102]
    );

    $event = $captured[0];
    expect($event->getLevel())->toEqual(Severity::fatal());
    expect($event->getTags()['paddle_credential_failure'])->toBe('yes');
    // Grouped by the credential, not the endpoint: a dead key breaks every
    // operation, and one issue per endpoint would bury the single real cause.
    expect($event->getFingerprint())->toBe(['paddle-credential-failure', 'forbidden']);
});

it('treats an expired or revoked key as a credential failure too', function () {
    foreach (['invalid_token', 'authentication_malformed', 'paddle_billing_not_enabled'] as $code) {
        $captured = captureSentryEvents();
        PaddleFailureReporter::report(paddleError($code, 'nope'), 'billing.portal_session');

        expect($captured[0]->getTags()['paddle_credential_failure'])
            ->toBe('yes', "expected {$code} to be treated as a credential failure");
    }
});

it('still reports failures that are not Paddle errors at all', function () {
    $captured = captureSentryEvents();

    // A timeout never reaches Paddle, so there is no error code to read.
    PaddleFailureReporter::report(
        new \Illuminate\Http\Client\ConnectionException('cURL error 28: timed out'),
        'billing.seat_sync'
    );

    expect($captured)->toHaveCount(1);
    expect($captured[0]->getTags()['paddle_error_code'])->toBe('unknown');
    expect($captured[0]->getTags()['paddle_credential_failure'])->toBe('no');
});

it('never lets a reporting failure escape into the caller', function () {
    // Simulates the SDK itself misbehaving (misconfigured hub, a throwing
    // event processor, an integration blowing up). Every caller of this class
    // is already inside a catch block, degrading a provider outage into a
    // translated 502. If reporting throws, that handled failure becomes an
    // unhandled 500 — strictly worse than not reporting at all.
    \Sentry\SentrySdk::setCurrentHub(new class () implements \Sentry\State\HubInterface {
        public function __call(string $name, array $arguments)
        {
            throw new RuntimeException('sentry hub is broken');
        }

        public function getClient(): ?\Sentry\ClientInterface
        {
            throw new RuntimeException('sentry hub is broken');
        }

        public function getLastEventId(): ?\Sentry\EventId
        {
            throw new RuntimeException('sentry hub is broken');
        }

        public function captureCheckIn(string $slug, \Sentry\CheckInStatus $status, $duration = null, ?\Sentry\MonitorConfig $monitorConfig = null, ?string $checkInId = null): ?string
        {
            throw new RuntimeException('sentry hub is broken');
        }

        public function pushScope(): \Sentry\State\Scope
        {
            throw new RuntimeException('sentry hub is broken');
        }

        public function popScope(): bool
        {
            throw new RuntimeException('sentry hub is broken');
        }

        public function withScope(callable $callback)
        {
            throw new RuntimeException('sentry hub is broken');
        }

        public function configureScope(callable $callback): void
        {
            throw new RuntimeException('sentry hub is broken');
        }

        public function bindClient(\Sentry\ClientInterface $client): void
        {
            throw new RuntimeException('sentry hub is broken');
        }

        public function captureMessage(string $message, ?\Sentry\Severity $level = null, ?\Sentry\EventHint $hint = null): ?\Sentry\EventId
        {
            throw new RuntimeException('sentry hub is broken');
        }

        public function captureException(Throwable $exception, ?\Sentry\EventHint $hint = null): ?\Sentry\EventId
        {
            throw new RuntimeException('sentry hub is broken');
        }

        public function captureEvent(\Sentry\Event $event, ?\Sentry\EventHint $hint = null): ?\Sentry\EventId
        {
            throw new RuntimeException('sentry hub is broken');
        }

        public function captureLastError(?\Sentry\EventHint $hint = null): ?\Sentry\EventId
        {
            throw new RuntimeException('sentry hub is broken');
        }

        public function addBreadcrumb(\Sentry\Breadcrumb $breadcrumb): bool
        {
            throw new RuntimeException('sentry hub is broken');
        }

        public function getIntegration(string $className): ?\Sentry\Integration\IntegrationInterface
        {
            throw new RuntimeException('sentry hub is broken');
        }

        public function startTransaction(\Sentry\Tracing\TransactionContext $context, array $customSamplingContext = []): \Sentry\Tracing\Transaction
        {
            throw new RuntimeException('sentry hub is broken');
        }

        public function getTransaction(): ?\Sentry\Tracing\Transaction
        {
            throw new RuntimeException('sentry hub is broken');
        }

        public function getSpan(): ?\Sentry\Tracing\Span
        {
            throw new RuntimeException('sentry hub is broken');
        }

        public function setSpan(?\Sentry\Tracing\Span $span): \Sentry\State\HubInterface
        {
            throw new RuntimeException('sentry hub is broken');
        }
    });

    $escaped = null;
    try {
        PaddleFailureReporter::report(paddleError('forbidden', 'x'), 'checkout.create_customer');
    } catch (Throwable $e) {
        $escaped = $e;
    }

    expect($escaped)->toBeNull(
        'PaddleFailureReporter must swallow its own failures; it escaped: '
        . ($escaped ? $escaped::class . ' ' . $escaped->getMessage() : '')
    );
});
