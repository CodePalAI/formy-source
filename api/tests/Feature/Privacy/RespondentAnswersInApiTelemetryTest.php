<?php

use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\AdminAuditLog;
use App\Service\Audit\RequestContext;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Queue;
use Psr\Http\Message\ServerRequestInterface;
use Sentry\ClientBuilder;
use Sentry\Event;
use Sentry\Integration\RequestIntegration;
use Sentry\Laravel\Http\LaravelRequestFetcher;
use Sentry\SentrySdk;
use Sentry\State\Hub;
use Sentry\State\Scope;
use Sentry\Tracing\TransactionContext;
use Sentry\Transport\Result;
use Sentry\Transport\ResultStatus;
use Sentry\Transport\TransportInterface;

/*
 * A public form page takes answers in its query string: a prefill or
 * bulk-send link carries them there, and so does a submit pressed before the
 * page hydrated. That page is then the Referer of every API call it makes, and
 * the submission itself carries every answer in its body. Neither belongs in
 * the API's audit rows or in Sentry.
 */

const TELEMETRY_ANSWER = 'Dana Respondent 0501234567';
const TELEMETRY_FIELD = '6f1c2b8e-5d4a-4c3b-9a1e-2f7d8c9b0a1e';

function telemetryFormPage(string $base = 'https://formy.test/forms/customer-intake'): string
{
    return $base.'?'.TELEMETRY_FIELD.'='.rawurlencode(TELEMETRY_ANSWER).'&utm_source=whatsapp&ref=sms';
}

it('keeps answers in a public form url out of a stored url', function (string $url, string $expected) {
    expect(RequestContext::redactUrl($url))->toBe($expected);
})->with([
    'form page' => [
        telemetryFormPage(),
        'https://formy.test/forms/customer-intake?'.TELEMETRY_FIELD.'=%5Bredacted%5D&utm_source=whatsapp&ref=sms',
    ],
    'trailing slash' => [
        telemetryFormPage('https://formy.test/forms/customer-intake/'),
        'https://formy.test/forms/customer-intake/?'.TELEMETRY_FIELD.'=%5Bredacted%5D&utm_source=whatsapp&ref=sms',
    ],
    'api spelling' => [
        telemetryFormPage('https://formy.test/api/forms/customer-intake'),
        'https://formy.test/api/forms/customer-intake?'.TELEMETRY_FIELD.'=%5Bredacted%5D&utm_source=whatsapp&ref=sms',
    ],
    'routing keys kept' => [
        'https://formy.test/forms/customer-intake?embed=true&iframe=1&template=intake&UTM_Campaign=spring',
        'https://formy.test/forms/customer-intake?embed=true&iframe=1&template=intake&UTM_Campaign=spring',
    ],
]);

it('leaves the query of other pages alone', function (string $url) {
    expect(RequestContext::redactUrl($url))->toBe($url);
})->with([
    'https://formy.test/pricing?q=hello',
    'https://formy.test/forms/customer-intake/show/submissions?page=2',
    'https://formy.test/templates/customer-intake?utm_source=x&page=2',
]);

it('records a submission without the answers its page url carried', function () {
    Queue::fake();
    // phpunit.xml switches the submission category off.
    config(['audit.categories.submission' => true]);

    $user = $this->createUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    app('request')->headers->set('referer', telemetryFormPage());

    (new StoreFormSubmissionJob($form, $this->generateFormSubmissionData($form, [])))->handle();

    $row = AdminAuditLog::where('action', 'submission.created')->latest('id')->first();

    expect($row)->not->toBeNull()
        ->and($row->referrer)->toStartWith('https://formy.test/forms/customer-intake?')
        ->and($row->referrer)->toContain('utm_source=whatsapp')
        ->and($row->referrer)->not->toContain('Dana')
        ->and($row->referrer)->not->toContain('0501234567');
});

describe('API Sentry', function () {
    beforeEach(function () {
        $this->originalHub = SentrySdk::getCurrentHub();
        // Global processors are static; restore them so this file's
        // request integration cannot leak into later tests.
        $this->globalProcessors = new ReflectionProperty(Scope::class, 'globalEventProcessors');
        $this->originalProcessors = $this->globalProcessors->getValue();

        $body = json_encode([TELEMETRY_FIELD => TELEMETRY_ANSWER], JSON_THROW_ON_ERROR);
        $request = Request::create('https://api.formy.test/forms/customer-intake/answer', 'POST', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'CONTENT_LENGTH' => (string) strlen($body),
            'HTTP_REFERER' => telemetryFormPage(),
        ], $body);
        app()->instance('request', $request);
        // What sentry-laravel's SetRequestMiddleware binds on a real request.
        app()->instance(LaravelRequestFetcher::CONTAINER_PSR7_INSTANCE_KEY, app(ServerRequestInterface::class));

        $this->transport = new class () implements TransportInterface {
            /** @var list<Event> */
            public array $events = [];

            public function send(Event $event): Result
            {
                $this->events[] = $event;

                return new Result(ResultStatus::success());
            }

            public function close(?int $timeout = null): Result
            {
                return new Result(ResultStatus::success());
            }
        };

        // The production client, built from config/sentry.php by sentry-laravel.
        config(['sentry.dsn' => 'https://public@example.test/1']);
        $client = app(ClientBuilder::class)->setTransport($this->transport)->getClient();
        expect($client->getIntegration(RequestIntegration::class))->not->toBeNull();
        SentrySdk::setCurrentHub($this->hub = new Hub($client));
        // The integration registers its processor once per process; make sure
        // this file's events pass through it even if an earlier test reset them.
        (new RequestIntegration(new LaravelRequestFetcher()))->setupOnce();
    });

    afterEach(function () {
        SentrySdk::setCurrentHub($this->originalHub);
        $this->globalProcessors->setValue(null, $this->originalProcessors);
        app()->forgetInstance(LaravelRequestFetcher::CONTAINER_PSR7_INSTANCE_KEY);
    });

    it('keeps the answers out of an error and a sampled transaction', function () {
        $this->hub->captureException(new RuntimeException('submission failed'));
        $transaction = $this->hub->startTransaction((new TransactionContext())
            ->setName('POST /forms/{slug}/answer')->setOp('http.server')->setSampled(true));
        $transaction->finish();

        expect($this->transport->events)->toHaveCount(2);

        foreach ($this->transport->events as $event) {
            $request = $event->getRequest();
            $referer = collect($request['headers'] ?? [])
                ->first(fn ($values, $name) => strtolower((string) $name) === 'referer');

            expect($request['url'] ?? null)->toBe('https://api.formy.test/forms/customer-intake/answer')
                ->and($request['method'] ?? null)->toBe('POST')
                ->and($referer)->toBe(['https://formy.test/forms/customer-intake'])
                ->and($request)->not->toHaveKey('data')
                ->and(json_encode($request))->not->toContain('Dana')
                ->and(json_encode($request))->not->toContain('0501234567');
        }
    });

    it('keeps a credential path in the referer redacted', function () {
        app('request')->headers->set('referer', 'https://formy.test/signing/LIVE-TOKEN.inert-mac?step=2');
        app()->instance(LaravelRequestFetcher::CONTAINER_PSR7_INSTANCE_KEY, app(ServerRequestInterface::class));

        $this->hub->captureMessage('signing page failed');

        $headers = $this->transport->events[0]->getRequest()['headers'] ?? [];

        expect(json_encode($headers))->not->toContain('LIVE-TOKEN')
            ->and(json_encode($headers))->toContain('signing\/[redacted]');
    });
});
