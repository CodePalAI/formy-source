<?php

use App\Service\Observability\SentryUrlScrubber;
use Sentry\Breadcrumb;
use Sentry\Event;
use Sentry\EventId;
use Sentry\Tracing\Span;
use Sentry\Tracing\SpanContext;

/*
|--------------------------------------------------------------------------
| Sentry URL scrubbing
|--------------------------------------------------------------------------
|
| GREEN-API is the only outbound integration here that carries its credential
| as a URL *path* segment rather than a header. Sentry's HTTP-client
| integration records request URLs from Laravel's own events — independently of
| anything the driver logs — and its `getPartialUri()` strips the query string
| but keeps the path. So without these hooks a live WhatsApp token ships to
| Sentry on every send, as a breadcrumb, and on sampled transactions as a span,
| with no exception required to trigger it.
|
| The rewrite is deliberately narrow: host and method stay readable, because a
| breadcrumb with neither is not worth recording.
|
*/

const GREEN_API_TOKEN_FIXTURE = 'tok_live_must_not_reach_sentry';

function greenApiUrl(string $token = GREEN_API_TOKEN_FIXTURE): string
{
    return "https://7107.api.greenapi.com/waInstance710722723532/sendMessage/{$token}";
}

it('redacts the token from a GREEN-API url', function () {
    $scrubbed = SentryUrlScrubber::scrubUrl(greenApiUrl());

    expect($scrubbed)->not->toContain(GREEN_API_TOKEN_FIXTURE)
        ->toBe('https://7107.api.greenapi.com/waInstance710722723532/sendMessage/[redacted]');
});

it('keeps the host and the method, which is what makes the breadcrumb useful', function () {
    expect(SentryUrlScrubber::scrubUrl(greenApiUrl()))
        ->toContain('7107.api.greenapi.com')
        ->toContain('sendMessage');
});

it('redacts every GREEN-API method, not just sendMessage', function (string $method) {
    $url = "https://7107.api.greenapi.com/waInstance123/{$method}/".GREEN_API_TOKEN_FIXTURE;

    expect(SentryUrlScrubber::scrubUrl($url))->not->toContain(GREEN_API_TOKEN_FIXTURE);
})->with(['sendMessage', 'sendFileByUrl', 'getStateInstance', 'receiveNotification']);

it('leaves unrelated urls untouched', function (string $url) {
    expect(SentryUrlScrubber::scrubUrl($url))->toBe($url);
})->with([
    'https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json',
    'https://formy.co.il/forms/customer-intake',
    'https://sheets.googleapis.com/v4/spreadsheets/abc/values/A1:append',
]);

it('handles null and empty input', function () {
    expect(SentryUrlScrubber::scrubUrl(null))->toBeNull()
        ->and(SentryUrlScrubber::scrubUrl(''))->toBe('');
});


it('redacts bearer credential route tokens from urls', function (string $url) {
    $scrubbed = SentryUrlScrubber::scrubUrl($url);

    expect($scrubbed)->not->toContain('LIVE-CREDENTIAL')
        ->toContain('[redacted]');
})->with([
    'https://formy.co/evidence/copies/LIVE-CREDENTIAL/package',
    'https://formy.co/api/evidence/copies/LIVE-CREDENTIAL/certificate',
    'GET https://formy.co/signing/LIVE-CREDENTIAL/submit',
    'https://formy.co/api/pro-offers/LIVE-CREDENTIAL/accept',
    'https://formy.co/annual-report/LIVE-CREDENTIAL',
    'POST https://formy.co/api/annual-report-signing/LIVE-CREDENTIAL/verify',
    'https://formy.co/k/LIVE-CREDENTIAL?step=12',
    'POST https://formy.co/api/employee-portal/LIVE-CREDENTIAL/items/12/submit',
]);

it('redacts the token from a Make webhook url and keeps its host', function (string $url, string $expected) {
    expect(SentryUrlScrubber::scrubUrl($url))->toBe($expected)->not->toContain('LIVE-HOOK-TOKEN');
})->with([
    ['https://hook.eu1.make.com/LIVE-HOOK-TOKEN', 'https://hook.eu1.make.com/[redacted]'],
    ['https://hook.us2.make.com/LIVE-HOOK-TOKEN?debug=1', 'https://hook.us2.make.com/[redacted]?debug=1'],
    ['POST https://hook.integromat.com/LIVE-HOOK-TOKEN', 'POST https://hook.integromat.com/[redacted]'],
]);

it('scrubs credential route urls from event requests', function () {
    $event = Event::createEvent();
    $event->setRequest(['url' => 'https://formy.co/api/evidence/copies/LIVE-CREDENTIAL/package', 'method' => 'GET']);

    $scrubbed = SentryUrlScrubber::scrubEvent($event);

    expect(json_encode($scrubbed->getRequest()))->not->toContain('LIVE-CREDENTIAL')
        ->and($scrubbed->getRequest()['url'])->toBe('https://formy.co/api/evidence/copies/[redacted]/package');
});

it('scrubs the url out of an http breadcrumb', function () {
    $breadcrumb = new Breadcrumb(
        Breadcrumb::LEVEL_INFO,
        Breadcrumb::TYPE_HTTP,
        'http',
        null,
        ['url' => greenApiUrl(), 'http.request.method' => 'POST']
    );

    $scrubbed = SentryUrlScrubber::scrubBreadcrumb($breadcrumb);

    expect($scrubbed->getMetadata()['url'])->not->toContain(GREEN_API_TOKEN_FIXTURE)
        // Everything else about the breadcrumb survives.
        ->and($scrubbed->getMetadata()['http.request.method'])->toBe('POST')
        ->and(json_encode($scrubbed->getMetadata()))->not->toContain(GREEN_API_TOKEN_FIXTURE);
});

it('leaves a breadcrumb without a url alone', function () {
    $breadcrumb = new Breadcrumb(Breadcrumb::LEVEL_INFO, Breadcrumb::TYPE_DEFAULT, 'cache', 'hit');

    expect(SentryUrlScrubber::scrubBreadcrumb($breadcrumb))->toBe($breadcrumb);
});

it('scrubs the url out of a transaction span, including its description', function () {
    $span = new Span(SpanContext::make()->setOp('http.client'));
    $span->setDescription('POST '.greenApiUrl());
    $span->setData(['url' => greenApiUrl(), 'http.request.method' => 'POST']);

    $transaction = Event::createTransaction(EventId::generate());
    $transaction->setSpans([$span]);

    $scrubbed = SentryUrlScrubber::scrubTransaction($transaction);
    $scrubbedSpan = $scrubbed->getSpans()[0];

    expect($scrubbedSpan->getData()['url'])->not->toContain(GREEN_API_TOKEN_FIXTURE)
        ->and($scrubbedSpan->getDescription())->not->toContain(GREEN_API_TOKEN_FIXTURE)
        ->and($scrubbedSpan->getData()['http.request.method'])->toBe('POST');
});


it('scrubs credential route urls from breadcrumb metadata and transaction spans', function () {
    $breadcrumb = new Breadcrumb(
        Breadcrumb::LEVEL_INFO,
        Breadcrumb::TYPE_HTTP,
        'http',
        null,
        ['url' => 'https://formy.co/api/evidence/copies/LIVE-CREDENTIAL/package']
    );
    $scrubbedBreadcrumb = SentryUrlScrubber::scrubBreadcrumb($breadcrumb);

    $span = new Span(SpanContext::make()->setOp('http.client'));
    $span->setDescription('GET https://formy.co/api/evidence/copies/LIVE-CREDENTIAL/package');
    $span->setData(['url' => 'https://formy.co/api/evidence/copies/LIVE-CREDENTIAL/package']);
    $transaction = Event::createTransaction(EventId::generate());
    $transaction->setSpans([$span]);
    $scrubbedSpan = SentryUrlScrubber::scrubTransaction($transaction)->getSpans()[0];

    expect(json_encode($scrubbedBreadcrumb->getMetadata()))->not->toContain('LIVE-CREDENTIAL')
        ->and(json_encode($scrubbedSpan->getData()))->not->toContain('LIVE-CREDENTIAL')
        ->and($scrubbedSpan->getDescription())->not->toContain('LIVE-CREDENTIAL');
});

it('is wired into the Sentry config, not merely available', function () {
    // The class being correct is worth nothing if nothing calls it.
    expect(config('sentry.before_breadcrumb'))->toBe([SentryUrlScrubber::class, 'scrubBreadcrumb'])
        ->and(config('sentry.before_send'))->toBe([SentryUrlScrubber::class, 'scrubEvent'])
        ->and(config('sentry.before_send_transaction'))->toBe([SentryUrlScrubber::class, 'scrubTransaction']);
});

it('drops journey payloads and transactions instead of transmitting them to a vendor', function (string $path) {
    $event = Event::createEvent();
    $event->setRequest(['url' => 'https://formy.co.il' . $path, 'data' => ['context_token' => 'private']]);
    expect(SentryUrlScrubber::scrubEvent($event))->toBeNull();
    $transaction = Event::createTransaction();
    $transaction->setRequest($event->getRequest());
    expect(SentryUrlScrubber::scrubTransaction($transaction))->toBeNull();
})->with(['/journey/events', '/api/journey/replay-segments', '/admin/users/1/journey/replay/uuid']);

dataset('meta callback paths', [
    '/api/webhooks/meta/whatsapp',
    '/api/webhooks/meta/whatsapp/',
    '/api/webhooks/meta/whatsapp///',
    '/webhooks/meta/whatsapp',
    '/webhooks/meta/whatsapp/',
    '/api/%77ebhooks/meta/whatsapp/',
]);

it('excludes Meta callback content and verification credentials from error events and transactions', function (bool $transaction, string $path) {
    $event = $transaction ? Event::createTransaction() : Event::createEvent();
    $event->setRequest([
        'url' => 'https://formy.co.il'.$path.'?hub.verify_token=private-verification',
        'method' => 'POST',
        'data' => ['messages' => [['text' => 'private-message', 'from' => '+972522345678']]],
        'query_string' => 'hub.verify_token=private-verification',
        'headers' => ['x-hub-signature-256' => 'private-signature'],
    ]);

    $scrubbed = $transaction ? SentryUrlScrubber::scrubTransaction($event) : SentryUrlScrubber::scrubEvent($event);

    expect(json_encode($scrubbed->getRequest()))
        ->not->toContain('private-verification')
        ->not->toContain('private-message')
        ->not->toContain('private-signature')
        ->not->toContain('+972522345678')
        ->and($scrubbed->getRequest()['method'])->toBe('POST');
})->with([true, false])->with('meta callback paths');

it('removes Meta verification queries from span URLs and descriptions for every callback path', function (string $path) {
    $url = 'https://formy.co.il'.$path.'?hub.verify_token=private-verification&hub.challenge=123';
    $span = new Span(SpanContext::make()->setOp('http.server'));
    $span->setDescription('GET '.$url);
    $span->setData(['url' => $url]);
    $transaction = Event::createTransaction();
    $transaction->setSpans([$span]);

    $scrubbed = SentryUrlScrubber::scrubTransaction($transaction)->getSpans()[0];

    expect($scrubbed->getData()['url'])->toBe('https://formy.co.il'.$path)
        ->and($scrubbed->getDescription())->toBe('GET https://formy.co.il'.$path);
})->with('meta callback paths');

it('keeps unrelated webhook paths and their query strings unchanged', function () {
    $url = 'https://formy.co.il/api/webhooks/meta/whatsapp/other?ordinary=value';
    expect(SentryUrlScrubber::scrubUrl($url))->toBe($url);
});
