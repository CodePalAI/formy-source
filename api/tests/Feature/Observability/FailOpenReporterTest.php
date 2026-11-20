<?php

use App\Service\Observability\FailOpenReporter;
use Sentry\ClientBuilder;
use Sentry\Event;
use Sentry\Severity;
use Sentry\State\Hub;
use Sentry\Transport\Result;
use Sentry\Transport\ResultStatus;
use Sentry\Transport\TransportInterface;

/**
 * These tests guard a failure that is invisible by construction.
 *
 * Production runs `SENTRY_LOG_LEVEL=error` (infra/terraform/service_common.tf),
 * and `config/sentry.php` enables `logs` only under `breadcrumbs`. So the
 * `Log::warning()` these fail-open paths used to end with raised nothing in
 * Sentry at all: a validation rule could stop being enforced on every
 * submission of a form and the only trace was a CloudWatch line nobody reads.
 *
 * Asserting "an event was actually sent, at a level that clears the threshold"
 * is the only thing that stops this regressing back into silence.
 */

/**
 * These tests swap the global Sentry hub, which is process-wide static state.
 * Without restoring it, every later test in the run inherits the stand-in.
 */
beforeEach(function () {
    $this->originalSentryHub = \Sentry\SentrySdk::getCurrentHub();
});

afterEach(function () {
    \Sentry\SentrySdk::setCurrentHub($this->originalSentryHub);
});

/**
 * Installs a Sentry hub whose transport records events instead of sending them.
 * Named apart from `captureSentryEvents()` in PaddleFailureReporterTest: Pest
 * loads every test file into one process, so a shared name is a redeclare
 * fatal.
 */
function captureFailOpenEvents(): ArrayObject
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

it('reports a swallowed failure to Sentry instead of only logging it', function () {
    $captured = captureFailOpenEvents();

    FailOpenReporter::report(
        new RuntimeException('condition operator not recognised'),
        'form.custom_validation',
        'A custom validation rule could not be evaluated.',
        ['form_id' => 7]
    );

    expect($captured)->toHaveCount(1);
    expect($captured[0]->getTags()['fail_open_operation'])->toBe('form.custom_validation');
});

/**
 * The whole point. `warning` is below the production threshold, so anything
 * less than `error` here is indistinguishable from not reporting at all.
 */
it('reports at error level so it clears the production threshold', function () {
    $captured = captureFailOpenEvents();

    FailOpenReporter::report(new RuntimeException('boom'), 'audit.persistence', 'Audit row lost.');

    expect($captured[0]->getLevel())->toEqual(Severity::error());
});

it('groups by call site so two bugs in one evaluator stay one alert', function () {
    $captured = captureFailOpenEvents();

    FailOpenReporter::report(new RuntimeException('a'), 'form.custom_validation', 'Rule skipped.');
    FailOpenReporter::report(new TypeError('b'), 'form.custom_validation', 'Rule skipped.');

    // Different exception classes, same remedy and same owner — grouping by
    // class would split them into issues that each look too rare to matter.
    expect($captured[0]->getFingerprint())->toBe(['fail-open', 'form.custom_validation']);
    expect($captured[1]->getFingerprint())->toBe(['fail-open', 'form.custom_validation']);
});

/**
 * The alert is read by whoever is woken by it, and "conditionsMetWithForm
 * threw" does not say what broke for a customer. The impact line does.
 */
it('carries the user-visible impact and the call-site context', function () {
    $captured = captureFailOpenEvents();

    FailOpenReporter::report(
        new RuntimeException('unreadable'),
        'signing.flow.start_conditions',
        'The document routed as if no conditions were set.',
        ['form_id' => 42]
    );

    $context = $captured[0]->getContexts()['fail_open'];

    expect($context['impact'])->toBe('The document routed as if no conditions were set.');
    expect($context['operation'])->toBe('signing.flow.start_conditions');
    expect($context['form_id'])->toBe(42);
});

/**
 * These call sites exist specifically so a failure does not reach the user. A
 * reporter that can throw would hand the outage straight back.
 */
it('never throws when reporting itself fails', function () {
    $throwingTransport = new class () implements TransportInterface {
        public function send(Event $event): Result
        {
            throw new RuntimeException('sentry unreachable');
        }

        public function close(?int $timeout = null): Result
        {
            return new Result(ResultStatus::success());
        }
    };

    $client = (new ClientBuilder(new \Sentry\Options([
        'dsn' => 'https://public@example.test/1',
    ])))->setTransport($throwingTransport)->getClient();

    \Sentry\SentrySdk::setCurrentHub(new Hub($client));

    expect(fn () => FailOpenReporter::report(
        new RuntimeException('original'),
        'audit.persistence',
        'Audit row lost.'
    ))->not->toThrow(Throwable::class);
});

/**
 * Reporting must stay inert with no DSN, or local runs and CI would try to
 * reach Sentry on every swallowed failure.
 */
it('stays silent when no DSN is configured', function () {
    $captured = captureFailOpenEvents();

    \Sentry\SentrySdk::setCurrentHub(new Hub(
        (new ClientBuilder(new \Sentry\Options(['dsn' => null])))->getClient()
    ));

    FailOpenReporter::report(new RuntimeException('boom'), 'audit.persistence', 'Audit row lost.');

    expect($captured)->toHaveCount(0);
});
