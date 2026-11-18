<?php

use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Route;
use Sentry\ClientBuilder;
use Sentry\Event;
use Sentry\State\Hub;
use Sentry\State\Scope;
use Sentry\Transport\Result;
use Sentry\Transport\ResultStatus;
use Sentry\Transport\TransportInterface;

uses()->group('observability');

/**
 * A 422 has two very different meanings and only one of them is noise.
 *
 * When a person leaves a field blank that is user error, and Laravel is right
 * to keep ValidationException out of Sentry. When our own JavaScript omits a
 * field the API requires, that is a bug we shipped — and it used to be silent
 * everywhere: unreported by the API, swallowed into a toast by the browser, and
 * dropped by the client SDK's 422 filter. The OAuth `intent` regression lived
 * in that gap for four weeks.
 *
 * These pin the discriminator: a *missing key* is a broken client, a *blank
 * value* is a person.
 */
describe('client contract violations', function () {
    beforeEach(function () {
        Log::spy();
    });

    it('reports a required field the client never sent', function () {
        $this->actingAs(User::factory()->create());

        // Precisely the request the broken build sent for four weeks.
        $this->postJson('/oauth/connect/google', [])
            ->assertStatus(422);

        Log::shouldHaveReceived('warning')
            ->withArgs(function (string $message, array $context = []) {
                return str_contains($message, 'intent')
                    && ($context['missing_fields'] ?? []) === ['intent'];
            })
            ->once();
    });

    it('stays quiet when the field was sent but left blank', function () {
        $this->actingAs(User::factory()->create());

        // A human clearing an input still submits the key. That is user error,
        // it is already surfaced inline, and it must never page anyone.
        $this->postJson('/oauth/connect/google', ['intent' => ''])
            ->assertStatus(422);

        Log::shouldNotHaveReceived('warning');
    });

    it('stays quiet when the field was sent with an unsupported value', function () {
        $this->actingAs(User::factory()->create());

        $this->postJson('/oauth/connect/google', ['intent' => 'not_a_real_intent'])
            ->assertStatus(422);

        Log::shouldNotHaveReceived('warning');
    });

    it('ignores unauthenticated callers, who may be anyone', function () {
        // An anonymous script posting garbage says nothing about our client.
        $this->postJson('/oauth/connect/google', [])
            ->assertStatus(422);

        Log::shouldNotHaveReceived('warning');
    });

    it('collapses wildcard indices instead of reporting one field per array element', function () {
        // `Validator::failed()` keys wildcard rules by *expanded* attribute, so
        // a bulk send missing an address arrives as recipients.0.email,
        // recipients.1.email, ... recipients.4999.email. Reported verbatim they
        // would vary the Sentry fingerprint by array length — a brand new issue
        // per request size, which is precisely the grouping this is supposed to
        // prevent — and produce a six-figure log line.
        Route::post('/_test/contract-wildcard', function (Request $request) {
            $request->validate(['recipients.*.email' => 'required']);
        });

        $this->actingAs(User::factory()->create());

        $this->postJson('/_test/contract-wildcard', [
            'recipients' => [['name' => 'a'], ['name' => 'b'], ['name' => 'c']],
        ])->assertStatus(422);

        Log::shouldHaveReceived('warning')
            ->withArgs(function (string $message, array $context = []) {
                return ($context['missing_fields'] ?? []) === ['recipients.*.email'];
            })
            ->once();
    });

    it('caps the number of reported fields', function () {
        Route::post('/_test/contract-many', function (Request $request) {
            $request->validate(array_reduce(
                range(1, 25),
                fn (array $rules, int $i) => $rules + ["field_$i" => 'required'],
                []
            ));
        });

        $this->actingAs(User::factory()->create());

        $this->postJson('/_test/contract-many', [])->assertStatus(422);

        Log::shouldHaveReceived('warning')
            ->withArgs(function (string $message, array $context = []) {
                return \count($context['missing_fields'] ?? []) === 10;
            })
            ->once();
    });

    /**
     * sentry-laravel's RequestIntegration attaches the decoded request body to
     * every event, gated only by `max_request_body_size` (default 10 KB) — NOT
     * by `send_default_pii`, which this app sets to false. Reporting these 422s
     * without stripping it would have shipped plaintext passwords from
     * PATCH /settings/password and recipient PII from bulk sends to Sentry.
     *
     * Global processors run before scope-local ones, so this seeds a body the
     * way the integration does and asserts ours removes it.
     */
    it('never lets the request body reach Sentry', function () {
        $captured = null;

        // `Scope::$globalEventProcessors` is static, so it would otherwise leak
        // into every later test in the process.
        $globalProcessors = new ReflectionProperty(Scope::class, 'globalEventProcessors');
        $originalProcessors = $globalProcessors->getValue();

        Scope::addGlobalEventProcessor(function (Event $event) {
            $event->setRequest([
                'url' => 'https://api.test/settings/password',
                'method' => 'PATCH',
                'data' => ['current_password' => 'hunter2', 'password' => 'hunter3'],
                'cookies' => ['session' => 'secret'],
            ]);

            return $event;
        });

        try {
            $hub = new Hub(ClientBuilder::create([
                'dsn' => 'https://public@sentry.test/1',
            ])->setTransport(new class () implements TransportInterface {
                public array $events = [];

                public function send(Event $event): Result
                {
                    $this->events[] = $event;

                    return new Result(ResultStatus::success(), $event);
                }

                public function close(?int $timeout = null): Result
                {
                    return new Result(ResultStatus::success());
                }
            })->getClient());

            app()->instance('sentry', $hub);

            $this->actingAs(User::factory()->create());
            $this->postJson('/oauth/connect/google', [])->assertStatus(422);

            $transport = (fn () => $this->transport)->call($hub->getClient());
            $captured = $transport->events[0] ?? null;
        } finally {
            $globalProcessors->setValue(null, $originalProcessors);
        }

        expect($captured)->not->toBeNull();

        $request = $captured->getRequest();

        expect($request)->not->toHaveKey('data')
            ->and($request)->not->toHaveKey('cookies')
            ->and($request['method'] ?? null)->toBe('PATCH');

        // The diagnosis still survives the stripping.
        expect($captured->getTags()['contract.fields'] ?? null)->toBe('intent');
    });
});
