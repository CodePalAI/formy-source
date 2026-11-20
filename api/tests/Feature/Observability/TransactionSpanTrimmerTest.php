<?php

namespace Tests\Feature\Observability;

use App\Service\Observability\TransactionSpanTrimmer;
use Sentry\Event;
use Sentry\Tracing\Span;
use Sentry\Tracing\SpanContext;

/**
 * Sentry rejects an oversized transaction whole — name, duration and every span
 * — on its own side, so nothing in the app can see it happen. Production was
 * losing its slowest transactions that way, which are the ones most worth
 * having.
 *
 * These pin the trimming that keeps them, and the deploy-safety of where it is
 * registered.
 *
 * @see \App\Service\Observability\TransactionSpanTrimmer
 */
function makeSpan(float $durationSeconds): Span
{
    $span = new Span(new SpanContext());
    $span->setStartTimestamp(1000.0);
    $span->finish(1000.0 + $durationSeconds);

    return $span;
}

function transactionWithSpans(int $count, callable $duration): Event
{
    $event = Event::createTransaction();

    $spans = [];
    for ($i = 0; $i < $count; $i++) {
        $spans[] = makeSpan($duration($i));
    }

    $event->setSpans($spans);

    return $event;
}

/**
 * The two wiring tests below bind a client to the *global* hub, which outlives
 * the test. Restore whatever was there so nothing after this file inherits it.
 */
beforeEach(function () {
    $this->originalSentryClient = \Sentry\SentrySdk::getCurrentHub()->getClient();
});

afterEach(function () {
    \Sentry\SentrySdk::getCurrentHub()->bindClient(
        $this->originalSentryClient ?? new \Sentry\Client(new \Sentry\Options(), new \Sentry\Transport\NullTransport())
    );
});

it('leaves an ordinary transaction completely alone', function () {
    // The busiest endpoint in production averages ~18 spans, so the common case
    // must be untouched — and, importantly, untagged, so the tag means exactly
    // "this one was trimmed".
    $event = transactionWithSpans(20, fn (int $i) => $i / 100);

    $result = app(TransactionSpanTrimmer::class)->trim($event);

    expect($result->getSpans())->toHaveCount(20);
    expect($result->getTags())->not->toHaveKey('spans_trimmed');
});

it('does not trim a transaction sitting exactly on the limit', function () {
    $event = transactionWithSpans(TransactionSpanTrimmer::MAX_SPANS, fn (int $i) => $i / 1000);

    $result = app(TransactionSpanTrimmer::class)->trim($event);

    expect($result->getSpans())->toHaveCount(TransactionSpanTrimmer::MAX_SPANS);
    expect($result->getTags())->not->toHaveKey('spans_trimmed');
});

it('cuts an oversized transaction down to the limit and records what it was', function () {
    // 1,001 is the real-world shape: SpanRecorder stops at 1,000, and a
    // transaction that reaches the cap is the one whose payload is then rejected.
    $event = transactionWithSpans(1001, fn (int $i) => $i / 10000);

    $result = app(TransactionSpanTrimmer::class)->trim($event);

    expect($result->getSpans())->toHaveCount(TransactionSpanTrimmer::MAX_SPANS);

    // The count is the whole point of the tag: it turns a path that could not
    // previously be observed at all into something searchable.
    expect($result->getTags()['spans_trimmed'])->toBe('1001');
});

it('keeps the slowest spans, because they are what explains the duration', function () {
    // Ascending durations, so the slowest are the ones added last.
    $event = transactionWithSpans(TransactionSpanTrimmer::MAX_SPANS + 10, fn (int $i) => $i / 1000);

    $result = app(TransactionSpanTrimmer::class)->trim($event);

    $durations = array_map(
        fn (Span $span) => round(($span->getEndTimestamp() - $span->getStartTimestamp()) * 1000),
        $result->getSpans()
    );

    // The ten fastest were dropped, so nothing below 10ms survives.
    expect(min($durations))->toBe(10.0);
    expect(max($durations))->toBe(509.0);
});

it('keeps the surviving spans in their original order', function () {
    // Trimming by duration must not reorder the trace, or the waterfall in the
    // UI reads as nonsense.
    $event = transactionWithSpans(TransactionSpanTrimmer::MAX_SPANS + 5, fn (int $i) => ($i % 7) / 100);

    $spans = $event->getSpans();
    $result = app(TransactionSpanTrimmer::class)->trim($event);

    $originalOrder = [];
    foreach ($spans as $index => $span) {
        $originalOrder[spl_object_id($span)] = $index;
    }

    $seen = array_map(fn (Span $span) => $originalOrder[spl_object_id($span)], $result->getSpans());
    $sorted = $seen;
    sort($sorted);

    expect($seen)->toBe($sorted);
});

it('survives a span that never finished', function () {
    // This runs inside the SDK's send path. Throwing here would lose the entire
    // event, which is worse than the problem being solved.
    $event = transactionWithSpans(TransactionSpanTrimmer::MAX_SPANS + 1, fn (int $i) => $i / 1000);

    $unfinished = new Span(new SpanContext());
    $unfinished->setStartTimestamp(1000.0);

    $event->setSpans(array_merge([$unfinished], $event->getSpans()));

    $result = app(TransactionSpanTrimmer::class)->trim($event);

    expect($result->getSpans())->toHaveCount(TransactionSpanTrimmer::MAX_SPANS);
});

it('stays comfortably under the span cap that triggers rejection', function () {
    // SpanRecorder is hard-coded to 1,000 and is not configurable, so the limit
    // here is the only lever. Raising it back towards 1,000 reintroduces the
    // rejections.
    expect(TransactionSpanTrimmer::MAX_SPANS)->toBeLessThan(1000);
});

it('keeps the sentry config serializable so deploys can cache it', function () {
    // `docker/php-fpm-entrypoint` runs `artisan optimize`, which runs
    // `config:cache`, which throws on a closure. Registering the trimmer as
    // `before_send_transaction` in config/sentry.php therefore breaks the boot
    // rather than the transaction — hence AppServiceProvider.
    $encoded = @var_export(config('sentry'), true);

    expect($encoded)->not->toContain('Closure');
});

it('installs the trimmer on the live client without discarding sentry-laravel own callback', function () {
    // The wiring, not just the trimming: a replacement rather than a wrapper
    // would silently disable `ignore_transactions`, which is the callback
    // sentry-laravel installs here.
    $dropped = false;

    $client = (new \Sentry\ClientBuilder(new \Sentry\Options([
        'dsn' => 'https://apub@o1.ingest.us.sentry.io/1',
        'before_send_transaction' => function (\Sentry\Event $transaction) use (&$dropped) {
            $dropped = true;

            return $transaction;
        },
    ])))->getClient();

    \Sentry\SentrySdk::getCurrentHub()->bindClient($client);

    $provider = new \App\Providers\AppServiceProvider($this->app);
    $method = new \ReflectionMethod($provider, 'trimOversizedSentryTransactions');
    $method->setAccessible(true);
    $method->invoke($provider);

    $callback = $client->getOptions()->getBeforeSendTransactionCallback();
    $result = $callback(transactionWithSpans(1001, fn (int $i) => $i / 10000), null);

    expect($dropped)->toBeTrue('The pre-existing before_send_transaction callback was replaced instead of wrapped.');
    expect($result->getSpans())->toHaveCount(TransactionSpanTrimmer::MAX_SPANS);
    expect($result->getTags()['spans_trimmed'])->toBe('1001');
});

it('honours a transaction the wrapped callback chose to drop', function () {
    $client = (new \Sentry\ClientBuilder(new \Sentry\Options([
        'dsn' => 'https://apub@o1.ingest.us.sentry.io/1',
        'before_send_transaction' => fn () => null,
    ])))->getClient();

    \Sentry\SentrySdk::getCurrentHub()->bindClient($client);

    $provider = new \App\Providers\AppServiceProvider($this->app);
    $method = new \ReflectionMethod($provider, 'trimOversizedSentryTransactions');
    $method->setAccessible(true);
    $method->invoke($provider);

    $callback = $client->getOptions()->getBeforeSendTransactionCallback();

    expect($callback(transactionWithSpans(1001, fn (int $i) => $i / 10000), null))->toBeNull();
});
