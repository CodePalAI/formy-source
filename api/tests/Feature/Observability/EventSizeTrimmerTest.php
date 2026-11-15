<?php

namespace Tests\Feature\Observability;

use App\Service\Observability\EventSizeTrimmer;
use Illuminate\Database\QueryException;
use Sentry\Event;
use Sentry\ExceptionDataBag;

/**
 * Sentry rejects an event over 1 MiB outright — no sampling, no truncation, no
 * issue. Production was losing errors that way, and the errors big enough to
 * qualify are database failures whose message carries the whole offending
 * statement: exactly the ones worth having.
 *
 * These pin the trimming that keeps them, what it refuses to throw away, and
 * the deploy-safety of where it is registered.
 *
 * @see \App\Service\Observability\EventSizeTrimmer
 */
function errorEventWith(\Throwable $exception): Event
{
    $event = Event::createEvent();

    // A stacktrace is attached explicitly because the client, not
    // `ExceptionDataBag` itself, is what builds one in production — and the
    // frames surviving the trim is one of the things worth pinning.
    $stacktrace = new \Sentry\Stacktrace([
        new \Sentry\Frame('save', 'app/Http/Controllers/Forms/FormController.php', 120),
    ]);

    $event->setExceptions([new ExceptionDataBag($exception, $stacktrace)]);

    return $event;
}

/**
 * A `QueryException` shaped like the ones that were being rejected: Laravel
 * inlines every binding into the message it reports, so saving a form's
 * `properties` JSON produces an exception message the size of the payload.
 */
function oversizedQueryException(int $bindingBytes): QueryException
{
    return new QueryException(
        'pgsql',
        'insert into "forms" ("properties") values (?)',
        [str_repeat('a', $bindingBytes)],
        new \PDOException('SQLSTATE[22001]: String data, right truncated')
    );
}

beforeEach(function () {
    $this->originalSentryClient = \Sentry\SentrySdk::getCurrentHub()->getClient();
});

afterEach(function () {
    \Sentry\SentrySdk::getCurrentHub()->bindClient(
        $this->originalSentryClient ?? new \Sentry\Client(new \Sentry\Options(), new \Sentry\Transport\NullTransport())
    );
});

it('leaves an ordinary error completely alone', function () {
    // The overwhelmingly common case must be untouched *and* untagged, so the
    // tag means exactly "this one was trimmed".
    $event = errorEventWith(new \RuntimeException('Something broke'));
    $event->setExtra(['form_id' => 42]);

    $result = app(EventSizeTrimmer::class)->trim($event);

    expect($result->getExceptions()[0]->getValue())->toBe('Something broke');
    expect($result->getExtra())->toBe(['form_id' => 42]);
    expect($result->getTags())->not->toHaveKey('event_trimmed');
});

it('brings a megabyte query exception back under the budget', function () {
    // The exact failure this exists for. Before trimming this event is rejected
    // by Sentry and the database error is never seen at all.
    $event = errorEventWith(oversizedQueryException(2_000_000));

    $result = app(EventSizeTrimmer::class)->trim($event);

    $bytes = strlen((new \Sentry\Serializer\PayloadSerializer(new \Sentry\Options()))->serialize($result));

    expect($bytes)->toBeLessThanOrEqual(EventSizeTrimmer::MAX_EVENT_BYTES);
});

it('shortens an oversized exception rather than dropping it', function () {
    $event = errorEventWith(oversizedQueryException(2_000_000));

    $result = app(EventSizeTrimmer::class)->trim($event);

    $exception = $result->getExceptions()[0];

    // Type and stack trace are what make the issue actionable and are never
    // touched; only the message is shortened.
    expect($exception->getType())->toBe(QueryException::class);
    expect($exception->getStacktrace())->not->toBeNull();
    expect($exception->getValue())->toContain('SQLSTATE[22001]');
    expect($exception->getValue())->toContain('truncated');
});

it('keeps the readable head of the message so the issue still groups', function () {
    // Sentry groups on the leading text. Truncating from the front, or replacing
    // the message wholesale, would scatter one bug across many issues.
    $event = errorEventWith(oversizedQueryException(2_000_000));

    $result = app(EventSizeTrimmer::class)->trim($event);

    expect($result->getExceptions()[0]->getValue())->toStartWith('SQLSTATE[22001]');
});

it('sheds the expendable sections before touching the exception', function () {
    // Ordering matters: an event whose bulk is in `extra` should come back with
    // its exception message intact.
    $message = 'Something broke';
    $event = errorEventWith(new \RuntimeException($message));
    $event->setExtra(['payload' => str_repeat('b', 2_000_000)]);

    $result = app(EventSizeTrimmer::class)->trim($event);

    expect($result->getExceptions()[0]->getValue())->toBe($message);
    expect($result->getTags()['event_trimmed'])->toContain('extra_strings');
});

it('drops breadcrumbs before it drops anything that explains the crash', function () {
    $event = errorEventWith(new \RuntimeException('Something broke'));

    $breadcrumbs = [];
    for ($i = 0; $i < 100; $i++) {
        $breadcrumbs[] = new \Sentry\Breadcrumb(
            \Sentry\Breadcrumb::LEVEL_INFO,
            \Sentry\Breadcrumb::TYPE_DEFAULT,
            'query',
            str_repeat('c', 20_000)
        );
    }
    $event->setBreadcrumb($breadcrumbs);

    $result = app(EventSizeTrimmer::class)->trim($event);

    expect($result->getExceptions()[0]->getValue())->toBe('Something broke');
    expect($result->getBreadcrumbs())->toBe([]);
});

it('never touches the fields that make an issue attributable', function () {
    $event = errorEventWith(oversizedQueryException(2_000_000));
    $event->setLevel(\Sentry\Severity::error());
    $event->setTag('feature', 'form-save');
    $event->setUser(\Sentry\UserDataBag::createFromUserIdentifier(7));

    $result = app(EventSizeTrimmer::class)->trim($event);

    expect($result->getTags()['feature'])->toBe('form-save');
    expect($result->getUser()->getId())->toBe(7);
    expect((string) $result->getLevel())->toBe('error');
});

it('records what it removed and how big the event was', function () {
    // Rejected events are never stored, so the size of the problem was
    // previously unknowable. This is the diagnostic that makes it searchable.
    $event = errorEventWith(oversizedQueryException(2_000_000));

    $result = app(EventSizeTrimmer::class)->trim($event);

    expect($result->getTags())->toHaveKey('event_trimmed');
    expect((int) $result->getTags()['event_original_bytes'])->toBeGreaterThan(EventSizeTrimmer::MAX_EVENT_BYTES);
    expect((int) $result->getTags()['event_final_bytes'])->toBeLessThanOrEqual(EventSizeTrimmer::MAX_EVENT_BYTES);
});

it('cuts multi-byte text without corrupting it', function () {
    // This product is Hebrew-first. `substr` would split a character and
    // `mb_substr` counts characters, keeping twice the intended bytes.
    $hebrew = str_repeat('שלום עולם ', 300_000);
    $event = errorEventWith(new \RuntimeException($hebrew));

    $result = app(EventSizeTrimmer::class)->trim($event);

    $value = $result->getExceptions()[0]->getValue();

    expect(mb_check_encoding($value, 'UTF-8'))->toBeTrue();
    expect(strlen($value))->toBeLessThan(EventSizeTrimmer::MAX_MESSAGE_BYTES + 100);
});

it('stays under the limit that triggers rejection', function () {
    // Sentry's hard limit is 1 MiB and the envelope adds headers on top of what
    // is measured here. Raising this to the limit reintroduces the rejections.
    expect(EventSizeTrimmer::MAX_EVENT_BYTES)->toBeLessThan(1024 * 1024);
});

it('installs the trimmer on the live client without discarding sentry-laravel own callback', function () {
    // The wiring, not just the trimming: replacing rather than wrapping would
    // silently disable `ignore_exceptions`, which is a callback installed here.
    $called = false;

    $client = (new \Sentry\ClientBuilder(new \Sentry\Options([
        'dsn' => 'https://apub@o1.ingest.us.sentry.io/1',
        'before_send' => function (Event $event) use (&$called) {
            $called = true;

            return $event;
        },
    ])))->getClient();

    \Sentry\SentrySdk::getCurrentHub()->bindClient($client);

    $provider = new \App\Providers\AppServiceProvider($this->app);
    $method = new \ReflectionMethod($provider, 'trimOversizedSentryEvents');
    $method->setAccessible(true);
    $method->invoke($provider);

    $callback = $client->getOptions()->getBeforeSendCallback();
    $result = $callback(errorEventWith(oversizedQueryException(2_000_000)), null);

    expect($called)->toBeTrue('The pre-existing before_send callback was replaced instead of wrapped.');
    expect($result->getTags())->toHaveKey('event_trimmed');
});

it('honours an event the wrapped callback chose to drop', function () {
    $client = (new \Sentry\ClientBuilder(new \Sentry\Options([
        'dsn' => 'https://apub@o1.ingest.us.sentry.io/1',
        'before_send' => fn () => null,
    ])))->getClient();

    \Sentry\SentrySdk::getCurrentHub()->bindClient($client);

    $provider = new \App\Providers\AppServiceProvider($this->app);
    $method = new \ReflectionMethod($provider, 'trimOversizedSentryEvents');
    $method->setAccessible(true);
    $method->invoke($provider);

    $callback = $client->getOptions()->getBeforeSendCallback();

    expect($callback(errorEventWith(new \RuntimeException('dropped')), null))->toBeNull();
});
