<?php

use App\Exceptions\AiUnavailableException;
use App\Jobs\Form\GenerateAiForm;
use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\AiAttachmentStore;
use App\Service\AI\AiCompletionAcceptance;
use App\Service\AI\AiFailure;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use App\Service\Plans\PlanPolicy;
use GuzzleHttp\Psr7\Response;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
use OpenAI\Exceptions\RateLimitException;
use OpenAI\Exceptions\ServerException;

/*
 * A generation that fails says why in a way the author can act on, and gives
 * their files back. Found in production: the OpenAI account ran out of credit,
 * every request answered 429 `insufficient_quota`, and the author saw
 * "something went wrong, try again" and "attach your files again" - neither
 * of which could help.
 */

function quotaExhausted(): RateLimitException
{
    return new RateLimitException(new Response(429, [], json_encode(['error' => [
        'message' => 'You have no credits remaining.',
        'type' => 'insufficient_quota',
        'code' => 'credit_balance_exhausted',
    ]])));
}

function generationWithFile(\App\Models\User $user): AiFormCompletion
{
    $attachment = app(AiAttachmentStore::class)->store(
        UploadedFile::fake()->createWithContent('טופס.pdf', "%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF"),
        $user,
    );

    return AiFormCompletion::create([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM,
        'status' => AiFormCompletion::STATUS_PENDING,
        'form_prompt' => '',
        'ip' => '127.0.0.1',
        'context' => ['attachments' => [$attachment->toArray()]],
    ]);
}

function failingGeneration(AiFormCompletion $completion, \Throwable $error): GenerateAiForm
{
    return new class ($completion, $error) extends GenerateAiForm {
        public function __construct(AiFormCompletion $completion, private \Throwable $error)
        {
            parent::__construct($completion);
        }

        protected function generationPrompt(array $params, array $attachments): GenerateFormPrompt
        {
            $prompt = Mockery::mock(GenerateFormPrompt::class);
            $prompt->shouldReceive('execute')->andThrow($this->error);

            return $prompt;
        }
    };
}

beforeEach(function () {
    Storage::fake();
    Cache::flush();
});

it('names an out-of-credit provider, refunds, keeps the files and answers the next request at once', function () {
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);
    PlanPolicy::assertCanGenerateAi($user);
    $completion = generationWithFile($user);

    failingGeneration($completion, quotaExhausted())->handle();
    $completion->refresh();

    $staged = $completion->context['attachments'][0];
    expect($completion->status)->toBe(AiFormCompletion::STATUS_FAILED)
        ->and($completion->error_code)->toBe(AiFailure::UNAVAILABLE)
        ->and($completion->error)->toBe(trans('messages.ai_form.ai_unavailable'))
        ->and(PlanPolicy::aiGenerationsUsed($user))->toBe(0)
        ->and($completion->context['attachments_returned'])->toBeTrue()
        ->and(Storage::exists($staged['path']))->toBeTrue()
        ->and(app(AiAttachmentStore::class)->find($staged['id'], $user))->not->toBeNull()
        ->and(AiFailure::providerUnavailable())->toBeTrue();

    expect(fn () => app(AiCompletionAcceptance::class)->accept($user, [
        'form_prompt' => 'טופס יצירת קשר',
        'type' => AiFormCompletion::TYPE_FORM,
        'ip' => '127.0.0.1',
        'user_id' => $user->id,
    ]))->toThrow(AiUnavailableException::class);

    $this->postJson(route('forms.ai.generate'), ['form_prompt' => 'טופס יצירת קשר'])
        ->assertStatus(424)
        ->assertJsonPath('code', AiFailure::UNAVAILABLE);
});

it('names the unavailable provider for each file of an archive import', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    AiFailure::note(quotaExhausted(), AiFailure::UNAVAILABLE);

    $this->post(route('open.forms.bulk-import', $workspace->id), [
        'files' => [UploadedFile::fake()->create('a.pdf', 12, 'application/pdf')],
    ], ['Accept' => 'application/json'])
        ->assertOk()
        ->assertJsonCount(0, 'accepted')
        ->assertJsonPath('rejected.0.message', trans('messages.ai_form.ai_unavailable'));

    expect(PlanPolicy::aiGenerationsUsed($user))->toBe(0);
});

it('tells a busy provider apart from an unavailable one, and does not stop new requests', function () {
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);
    $completion = generationWithFile($user);

    failingGeneration($completion, new ServerException(new Response(503, [], '{"error":{"message":"overloaded","type":"server_error"}}')))->handle();

    expect($completion->fresh()->error_code)->toBe(AiFailure::BUSY)
        ->and($completion->fresh()->context['attachments_returned'])->toBeTrue()
        ->and(AiFailure::providerUnavailable())->toBeFalse();
});

it('classifies the failures an author can act on', function () {
    $rateLimited = new RateLimitException(new Response(429, [], '{"error":{"type":"requests","code":"rate_limit_exceeded"}}'));

    expect(AiFailure::code(quotaExhausted()))->toBe(AiFailure::UNAVAILABLE)
        ->and(AiFailure::code(new \RuntimeException('wrapped', 0, quotaExhausted())))->toBe(AiFailure::UNAVAILABLE)
        ->and(AiFailure::code($rateLimited))->toBe(AiFailure::BUSY)
        ->and(AiFailure::code(new \RuntimeException('schema')))->toBe(AiFailure::FAILED);
});

it('stops refusing new requests once a request has succeeded again', function () {
    AiFailure::note(quotaExhausted(), AiFailure::UNAVAILABLE);
    expect(AiFailure::providerUnavailable())->toBeTrue();

    AiFailure::recovered();

    expect(AiFailure::providerUnavailable())->toBeFalse();
});

function providerError(int $status, array $error): \OpenAI\Exceptions\ErrorException
{
    return new \OpenAI\Exceptions\ErrorException($error, new Response($status, ['Content-Type' => 'application/json'], json_encode(['error' => $error])));
}

it('names every account-level refusal the provider documents as unavailable', function (\Throwable $error) {
    expect(AiFailure::code($error))->toBe(AiFailure::UNAVAILABLE);
})->with([
    'organization spend limit' => fn () => providerError(429, ['message' => 'limit', 'type' => 'insufficient_quota', 'code' => 'organization_spend_limit_exceeded']),
    'project spend limit (429 body)' => fn () => new RateLimitException(new Response(429, [], '{"error":{"type":"billing","code":"project_spend_limit_exceeded"}}')),
    'usage limit' => fn () => providerError(429, ['message' => 'limit', 'type' => 'billing', 'code' => 'organization_usage_limit_exceeded']),
    'revoked key without a code' => fn () => providerError(401, ['message' => 'Invalid Authentication', 'type' => 'invalid_request_error', 'code' => null]),
    'unsupported region' => fn () => providerError(403, ['message' => 'Country, region, or territory not supported', 'type' => 'request_forbidden', 'code' => 'unsupported_country_region_territory']),
    'disallowed service tier' => fn () => providerError(400, ['message' => 'Invalid service_tier argument: The requested service tier is not allowed for this project.', 'type' => 'invalid_request_error', 'code' => null]),
]);

it('keeps a request-level refusal a failed generation, not an outage', function () {
    expect(AiFailure::code(providerError(400, ['message' => 'Invalid schema for response_format', 'type' => 'invalid_request_error', 'code' => null])))
        ->toBe(AiFailure::FAILED);

    // A missing model fails only the requests naming it: a mistyped document
    // model must not turn every other AI feature away.
    $missing = providerError(404, ['message' => 'The model does not exist', 'type' => 'invalid_request_error', 'code' => 'model_not_found']);
    expect(AiFailure::code($missing))->toBe(AiFailure::FAILED)
        ->and(AiFailure::modelMissing($missing))->toBeTrue();
});

it('alerts once, through the log line the alarm counts, without the key the provider quotes back', function () {
    $logged = [];
    \Illuminate\Support\Facades\Log::listen(function ($event) use (&$logged) {
        $logged[] = $event;
    });

    $revoked = providerError(401, ['message' => 'Incorrect API key provided: sk-proj-abc*****wxyz.', 'type' => 'invalid_request_error', 'code' => 'invalid_api_key']);
    AiFailure::note($revoked, AiFailure::UNAVAILABLE);
    AiFailure::note($revoked, AiFailure::UNAVAILABLE);

    $alerts = collect($logged)->filter(fn ($event) => str_starts_with($event->message, 'AiProviderUnavailable'));

    expect($alerts)->toHaveCount(1)
        ->and($alerts->first()->level)->toBe('critical')
        ->and($alerts->first()->context['detail'])->toContain('sk-[redacted]')
        ->and($alerts->first()->context['detail'])->not->toContain('wxyz');
});

/**
 * A probe whose provider answers with the given responses, in order.
 *
 * @param  list<Response>  $responses
 */
function probeAnswering(array $responses, array &$history = []): void
{
    $handler = \GuzzleHttp\HandlerStack::create(new \GuzzleHttp\Handler\MockHandler($responses));
    $handler->push(\GuzzleHttp\Middleware::history($history));

    app()->instance(\App\Service\AI\AiProviderProbe::class, new class ($handler) extends \App\Service\AI\AiProviderProbe {
        public function __construct(private \GuzzleHttp\HandlerStack $handler)
        {
        }

        protected function completer(): \App\Service\OpenAi\GptCompleter
        {
            return new class ($this->handler) extends \App\Service\OpenAi\GptCompleter {
                public function __construct(private \GuzzleHttp\HandlerStack $handler)
                {
                    parent::__construct(\App\Service\AI\Prompts\Prompt::AUTHORING_MODEL, 'test-key', 1);
                }

                protected function createHttpHandler(): \GuzzleHttp\HandlerStack
                {
                    return $this->handler;
                }
            };
        }
    });
}

function probeOk(): Response
{
    return new Response(200, ['Content-Type' => 'application/json'], json_encode([
        'id' => 'chatcmpl-probe', 'object' => 'chat.completion', 'created' => 1, 'model' => 'gpt-6.1-sol',
        'choices' => [['index' => 0, 'message' => ['role' => 'assistant', 'content' => 'ok', 'refusal' => null], 'finish_reason' => 'stop']],
        'usage' => ['prompt_tokens' => 12, 'completion_tokens' => 1, 'total_tokens' => 13],
    ]));
}

it('finds an account out of credit before any author does, turns authors away at once, and lets them back in when it answers', function () {
    config(['services.openai.api_key' => 'test-key', 'services.openai.provider_probe' => true]);
    $history = [];
    probeAnswering([
        new Response(429, ['Content-Type' => 'application/json'], (string) quotaExhausted()->response->getBody()),
    ], $history);
    $logged = [];
    \Illuminate\Support\Facades\Log::listen(function ($event) use (&$logged) {
        $logged[] = $event;
    });

    $this->artisan('ai:probe-provider')->assertExitCode(0);

    // One request, no retries: waiting does not refill a balance.
    expect($history)->toHaveCount(1)
        ->and(json_decode((string) $history[0]['request']->getBody(), true))
        ->toMatchArray(['model' => \App\Service\AI\Prompts\Prompt::AUTHORING_MODEL, 'reasoning_effort' => 'low'])
        ->and(AiFailure::providerUnavailable())->toBeTrue()
        ->and(AiFailure::status()['probe']['outcome'])->toBe(AiFailure::UNAVAILABLE)
        ->and(collect($logged)->filter(fn ($event) => $event->level === 'critical' && str_starts_with($event->message, 'AiProviderUnavailable')))->toHaveCount(1);

    // The graceful path: an author asking now is told at once, uncharged.
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);
    $this->postJson(route('forms.ai.generate'), ['form_prompt' => 'טופס הצהרת בריאות'])
        ->assertStatus(424)
        ->assertJsonPath('code', AiFailure::UNAVAILABLE)
        ->assertJsonPath('message', trans('messages.ai_form.ai_unavailable'));
    expect(PlanPolicy::aiGenerationsUsed($user))->toBe(0)
        ->and(AiFormCompletion::count())->toBe(0);

    probeAnswering([probeOk()]);
    $this->artisan('ai:probe-provider')->assertExitCode(0);

    expect(AiFailure::providerUnavailable())->toBeFalse()
        ->and(AiFailure::status())->toMatchArray(['unavailable' => false, 'unavailable_since' => null])
        ->and(AiFailure::status()['probe']['outcome'])->toBe('ok');
});

it('calls an outage when the authoring model itself is gone', function () {
    config(['services.openai.api_key' => 'test-key', 'services.openai.provider_probe' => true]);
    probeAnswering([
        new Response(404, ['Content-Type' => 'application/json'], '{"error":{"message":"The model does not exist","type":"invalid_request_error","code":"model_not_found"}}'),
        probeOk(),
    ]);

    $this->artisan('ai:probe-provider')->assertExitCode(0);

    expect(AiFailure::providerUnavailable())->toBeTrue()
        ->and(AiFailure::status()['probe']['outcome'])->toBe(AiFailure::UNAVAILABLE);
});

it('does not call an outage on a provider that is only busy', function () {
    config(['services.openai.api_key' => 'test-key', 'services.openai.provider_probe' => true]);
    probeAnswering([
        new Response(503, ['Content-Type' => 'application/json'], '{"error":{"message":"overloaded","type":"server_error"}}'),
    ]);

    $this->artisan('ai:probe-provider')->assertExitCode(0);

    expect(AiFailure::providerUnavailable())->toBeFalse()
        ->and(AiFailure::status()['probe']['outcome'])->toBe(AiFailure::BUSY);
});

it('sends nothing without a key or when switched off', function (?string $key, bool $enabled) {
    config(['services.openai.api_key' => $key, 'services.openai.provider_probe' => $enabled]);
    $history = [];
    probeAnswering([], $history);

    $this->artisan('ai:probe-provider')->assertExitCode(0);

    expect($history)->toBeEmpty()
        ->and(AiFailure::status()['probe'])->toBeNull();
})->with([
    'no key' => [null, true],
    'switched off' => ['test-key', false],
]);

it('runs the probe on the schedule, inside the window an outage keeps requests refused', function () {
    $event = collect(app(\Illuminate\Console\Scheduling\Schedule::class)->events())
        ->first(fn ($event) => str_contains((string) $event->command, 'ai:probe-provider'));

    expect($event)->not->toBeNull()
        ->and($event->expression)->toBe('*/5 * * * *');
});

it('shows a live outage on the admin overview', function () {
    config(['opnform.admin_emails' => ['ai-health-admin@example.com']]);
    $admin = \App\Models\User::factory()->create(['email' => 'ai-health-admin@example.com']);

    $this->actingAs($admin)->getJson('/admin/overview')
        ->assertSuccessful()
        ->assertJsonPath('ai_provider.unavailable', false);

    AiFailure::note(quotaExhausted(), AiFailure::UNAVAILABLE);

    // Read past the overview's own minute of cache.
    $this->actingAs($admin)->getJson('/admin/overview')
        ->assertSuccessful()
        ->assertJsonPath('ai_provider.unavailable', true)
        ->assertJsonPath('ai_provider.unavailable_since', fn ($since) => is_string($since));
});
