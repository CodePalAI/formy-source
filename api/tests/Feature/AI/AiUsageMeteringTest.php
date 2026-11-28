<?php

use App\Jobs\Form\GenerateAiForm;
use App\Jobs\Form\GenerateAiFormChat;
use App\Jobs\Form\GenerateAiFormFields;
use App\Jobs\Form\GenerateAiFormula;
use App\Jobs\Form\ReadAiFormDocument;
use App\Jobs\Middleware\AttributesAiUsage;
use App\Models\AI\AiUsageEvent;
use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\Prompts\Form\GenerateFormFieldsPrompt;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use App\Service\AI\Prompts\Form\ReadFormDocumentPrompt;
use App\Service\AI\Usage\AiUsageAttribution;
use App\Service\AI\Usage\AiUsageMeter;
use App\Service\OpenAi\ConcurrentRequests;
use App\Service\OpenAi\GptCompleter;
use App\Service\OpenAi\InvalidStructuredResponseException;
use App\Service\Plans\PlanPolicy;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Request;
use GuzzleHttp\Psr7\Response;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Pipeline\Pipeline;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use OpenAI\Exceptions\TransporterException;
use Tests\Helpers\DocumentFixtures;

/*
 * Every request sent to the AI provider leaves one row of what it used and
 * what it cost - and nothing of what it said. These drive the real completer
 * against a scripted HTTP transport, so what is recorded is what the wire
 * carried.
 */

const USAGE_SCHEMA = [
    'type' => 'object',
    'properties' => ['operations' => ['type' => 'array', 'items' => ['type' => 'object']]],
    'required' => ['operations'],
    'additionalProperties' => false,
];

function usageTransport(array $responses, ?array &$history = null, string $model = 'gpt-6.1-sol'): GptCompleter
{
    $history ??= [];
    $handler = HandlerStack::create(new MockHandler($responses));
    $handler->push(Middleware::history($history));

    return new class ($handler, $model) extends GptCompleter {
        public function __construct(private HandlerStack $handler, string $model)
        {
            parent::__construct($model, 'test-key', 3);
        }

        protected function createHttpHandler(): HandlerStack
        {
            return $this->handler;
        }

        protected function pauseBeforeRetry(\Throwable $exception, int $attempt): void
        {
        }
    };
}

function usageBody(array $overrides = []): array
{
    return array_replace_recursive([
        'id' => 'chatcmpl-usage',
        'object' => 'chat.completion',
        'created' => 1,
        'model' => 'gpt-6.1-sol-2026-09-15',
        'service_tier' => 'default',
        'choices' => [[
            'index' => 0,
            'message' => ['role' => 'assistant', 'content' => '{"operations":[]}', 'refusal' => null],
            'finish_reason' => 'stop',
        ]],
        'usage' => [
            'prompt_tokens' => 12_000,
            'completion_tokens' => 3_000,
            'total_tokens' => 15_000,
            'prompt_tokens_details' => ['cached_tokens' => 2_000],
            'completion_tokens_details' => ['reasoning_tokens' => 1_200],
        ],
    ], $overrides);
}

function usageResponse(array $body): Response
{
    return new Response(200, ['Content-Type' => 'application/json', 'x-request-id' => 'req_usage_1'], json_encode($body, JSON_THROW_ON_ERROR));
}

function usageMessages(string $text = 'מה השעה?'): array
{
    return [['role' => 'user', 'content' => $text]];
}

function meteredAs(string $operation, callable $callback, ?int $completionId = null, ?int $userId = null): mixed
{
    return app(AiUsageMeter::class)->within(
        new AiUsageAttribution($operation, completionId: $completionId, userId: $userId, planTier: 'pro'),
        $callback,
    );
}

it('records one row per call with every token count, the model it ran on and its cost', function () {
    $completer = usageTransport([usageResponse(usageBody())])
        ->setPurpose(GenerateFormPrompt::class)
        ->setJsonSchema(USAGE_SCHEMA)
        ->setReasoningEffort('low');

    meteredAs('form', fn () => $completer->completeChat(usageMessages(), 16_000), completionId: 41);

    $row = AiUsageEvent::sole();

    expect($row->only([
        'ai_form_completion_id', 'operation', 'step', 'plan_tier', 'is_guest', 'model', 'model_version',
        'service_tier', 'reasoning_effort', 'max_completion_tokens', 'attempt', 'outcome', 'prompt_tokens',
        'cached_tokens', 'cache_write_tokens', 'completion_tokens', 'reasoning_tokens', 'cost_micros',
        'price_version', 'provider_request_id',
    ]))->toBe([
        'ai_form_completion_id' => 41,
        'operation' => 'form',
        'step' => 'GenerateFormPrompt',
        'plan_tier' => 'pro',
        'is_guest' => false,
        'model' => 'gpt-6.1-sol',
        'model_version' => 'gpt-6.1-sol-2026-09-15',
        'service_tier' => 'default',
        'reasoning_effort' => 'low',
        'max_completion_tokens' => 16_000,
        'attempt' => 1,
        'outcome' => 'ok',
        'prompt_tokens' => 12_000,
        'cached_tokens' => 2_000,
        'cache_write_tokens' => null,
        'completion_tokens' => 3_000,
        'reasoning_tokens' => 1_200,
        // 10,000 uncached at $2, 2,000 cached at $0.10, 3,000 out at $10 per million.
        'cost_micros' => 20_000 + 200 + 30_000,
        'price_version' => '2026-10-24',
        'provider_request_id' => 'req_usage_1',
    ])->and($row->request_bytes)->toBeGreaterThan(0)
        ->and($row->duration_ms)->toBeGreaterThanOrEqual(0)
        ->and($completer->getArray())->toBe(['operations' => []]);
});

it('prices cache writes and long prompts at the rates OpenAI lists for them', function () {
    usageTransport([usageResponse(usageBody(['usage' => [
        'prompt_tokens' => 300_000,
        'completion_tokens' => 1_000,
        'prompt_tokens_details' => ['cached_tokens' => 0, 'cache_write_tokens' => 100_000],
    ]]))])->setJsonSchema(USAGE_SCHEMA)->completeChat(usageMessages());

    // Past 272K prompt tokens the long-context rates apply: 200,000 at $4,
    // 100,000 written to the cache at $5, 1,000 out at $15 per million.
    expect(AiUsageEvent::sole()->only(['cache_write_tokens', 'cost_micros']))->toBe([
        'cache_write_tokens' => 100_000,
        'cost_micros' => 800_000 + 500_000 + 15_000,
    ]);
});

it('leaves a call unpriced instead of guessing when the table has no rate for it', function (string $model, array $usage, ?string $tier) {
    $body = usageBody(['model' => $model, 'usage' => $usage]);
    $body['service_tier'] = $tier;

    usageTransport([usageResponse($body)], model: $model)->setJsonSchema(USAGE_SCHEMA)->completeChat(usageMessages());

    expect(AiUsageEvent::sole())
        ->prompt_tokens->toBe($usage['prompt_tokens'])
        ->cost_micros->toBeNull()
        ->price_version->toBeNull();
})->with([
    'a model the page does not list' => ['gpt-9-imaginary', ['prompt_tokens' => 1_000, 'completion_tokens' => 10], 'default'],
    'a context length the model is not priced for' => ['gpt-5.4-mini', ['prompt_tokens' => 300_000, 'completion_tokens' => 10], 'default'],
    'a service tier with no column' => ['gpt-6.1-sol', ['prompt_tokens' => 1_000, 'completion_tokens' => 10], 'scale'],
]);

it('counts a refused answer, which OpenAI bills', function () {
    $body = usageBody();
    $body['choices'][0]['message']['refusal'] = 'I cannot help with that.';

    expect(fn () => usageTransport([usageResponse($body)])->setJsonSchema(USAGE_SCHEMA)->completeChat(usageMessages()))
        ->toThrow(InvalidStructuredResponseException::class, 'OpenAI refused the structured response.');

    expect(AiUsageEvent::sole())
        ->outcome->toBe('refused')
        ->prompt_tokens->toBe(12_000)
        ->completion_tokens->toBe(3_000)
        ->cost_micros->toBe(50_200);
});

it('counts an answer cut off at its ceiling as incomplete', function () {
    $body = usageBody();
    $body['choices'][0]['finish_reason'] = 'length';

    expect(fn () => usageTransport([usageResponse($body)])->setJsonSchema(USAGE_SCHEMA)->completeChat(usageMessages(), 4_000))
        ->toThrow(InvalidStructuredResponseException::class);

    expect(AiUsageEvent::sole())
        ->outcome->toBe('incomplete')
        ->completion_tokens->toBe(3_000)
        ->max_completion_tokens->toBe(4_000);
});

it('records a rate-limited attempt without tokens and the retry that answered', function () {
    $limited = new Response(429, ['Content-Type' => 'application/json', 'retry-after-ms' => '0'], json_encode(['error' => [
        'message' => 'Rate limit reached for requests',
        'type' => 'requests',
        'code' => 'rate_limit_exceeded',
    ]]));

    usageTransport([$limited, usageResponse(usageBody())])->setJsonSchema(USAGE_SCHEMA)->completeChat(usageMessages());

    expect(AiUsageEvent::orderBy('id')->get(['attempt', 'outcome', 'prompt_tokens', 'cost_micros'])->toArray())->toBe([
        ['attempt' => 1, 'outcome' => 'rate_limited', 'prompt_tokens' => null, 'cost_micros' => null],
        ['attempt' => 2, 'outcome' => 'ok', 'prompt_tokens' => 12_000, 'cost_micros' => 50_200],
    ]);
});

it('records a call that timed out as one whose usage is unknown', function () {
    $timeout = new ConnectException('cURL error 28: Operation timed out', new Request('POST', 'https://api.openai.com/v1/chat/completions'), null, ['errno' => 28]);

    expect(fn () => usageTransport([$timeout])->setJsonSchema(USAGE_SCHEMA)->completeChat(usageMessages()))
        ->toThrow(TransporterException::class);

    expect(AiUsageEvent::sole())
        ->outcome->toBe('transport_error')
        ->prompt_tokens->toBeNull()
        ->cost_micros->toBeNull();
});

it('records a streamed call from the usage its last chunk carries', function () {
    $chunks = [
        ['choices' => [['index' => 0, 'delta' => ['role' => 'assistant', 'content' => '{"operations":[]}'], 'finish_reason' => 'stop']]],
        ['choices' => [], 'usage' => [
            'prompt_tokens' => 900,
            'completion_tokens' => 100,
            'total_tokens' => 1_000,
            'prompt_tokens_details' => ['cached_tokens' => 0],
            'completion_tokens_details' => ['reasoning_tokens' => 40],
        ]],
    ];
    $body = '';
    foreach ($chunks as $chunk) {
        $body .= 'data: ' . json_encode(['id' => 'chatcmpl-stream', 'object' => 'chat.completion.chunk', 'created' => 1, 'model' => 'gpt-6.1-sol-2026-09-15'] + $chunk) . "\n\n";
    }
    $history = [];

    usageTransport([new Response(200, ['Content-Type' => 'text/event-stream'], $body . "data: [DONE]\n\n")], $history)
        ->setJsonSchema(USAGE_SCHEMA)->useStreaming()->completeChat(usageMessages());

    $sent = json_decode((string) $history[0]['request']->getBody(), true, flags: JSON_THROW_ON_ERROR);

    expect($sent['stream_options'])->toBe(['include_usage' => true])
        ->and(AiUsageEvent::sole()->only(['outcome', 'prompt_tokens', 'completion_tokens', 'reasoning_tokens', 'model_version', 'cost_micros']))
        ->toBe([
            'outcome' => 'ok',
            'prompt_tokens' => 900,
            'completion_tokens' => 100,
            'reasoning_tokens' => 40,
            'model_version' => 'gpt-6.1-sol-2026-09-15',
            'cost_micros' => 900 * 2 + 100 * 10,
        ]);
});

it('records every part of a document read at the same time against one completion', function () {
    $tasks = [];
    foreach ([1, 2, 3] as $part) {
        $tasks[$part] = fn () => usageTransport([usageResponse(usageBody())])
            ->setPurpose(GenerateFormPrompt::class)
            ->setJsonSchema(USAGE_SCHEMA)
            ->completeChat(usageMessages())
            ->getArray();
    }

    $results = meteredAs('form', fn () => ConcurrentRequests::run($tasks), completionId: 77);

    expect(array_column($results, 'error'))->toBe([null, null, null])
        ->and(AiUsageEvent::where('ai_form_completion_id', 77)->where('operation', 'form')->count())->toBe(3);
});

it('names the operation of a call no job claimed from what made it', function (?string $purpose, string $operation, ?string $step) {
    usageTransport([usageResponse(usageBody())])->setPurpose($purpose)->setJsonSchema(USAGE_SCHEMA)->completeChat(usageMessages());

    expect(AiUsageEvent::sole()->only(['operation', 'step', 'ai_form_completion_id']))
        ->toBe(['operation' => $operation, 'step' => $step, 'ai_form_completion_id' => null]);
})->with([
    'the provider probe' => ['provider_probe', 'provider_probe', 'provider_probe'],
    'a form spam check' => [\App\Service\AI\Prompts\Form\CheckSpamFormPrompt::class, 'spam_check_form', 'CheckSpamFormPrompt'],
    'an email spam check' => [\App\Service\AI\Prompts\Integration\CheckSpamEmailIntegrationPrompt::class, 'spam_check_email', 'CheckSpamEmailIntegrationPrompt'],
    'template metadata' => [\App\Service\AI\Prompts\Template\GenerateTemplateMetadataPrompt::class, 'template_metadata', 'GenerateTemplateMetadataPrompt'],
    'a studio prompt' => [\App\Service\AI\Prompts\Studio\StudioUnderstandPrompt::class, 'studio', 'StudioUnderstandPrompt'],
    'the studio completer' => ['studio', 'studio', 'studio'],
    'a stage of the proposal review' => ['proposal_review.verify', 'proposal_review', 'proposal_review.verify'],
    'anything else' => [null, 'unattributed', null],
]);

it('labels the probe and Studio completers for the usage log', function () {
    $probe = new class () extends \App\Service\AI\AiProviderProbe {
        public function exposed(): GptCompleter
        {
            return $this->completer();
        }
    };
    config(['services.openai.api_key' => 'test-key']);

    expect($probe->exposed()->purpose())->toBe('provider_probe')
        ->and(app(\App\Service\Studio\StudioCompleterFactory::class)->make('gpt-6.1-sol')->purpose())->toBe('studio');
});

it('logs the proposal review’s calls under one operation, each named by its stage, in the log and the report', function () {
    $this->travelTo(\Carbon\CarbonImmutable::parse('2026-10-20T12:00:00Z'));
    // The review's own model, on a scripted transport: the stage it is asked for, and the
    // tier - the stages on its critical path run Fast.
    $review = new class () extends \App\Service\Review\Model\OpenAiReviewModel {
        protected function completer(string $model): GptCompleter
        {
            return usageTransport([usageResponse(usageBody(['service_tier' => 'priority']))]);
        }
    };

    $review->complete('read', usageMessages(), USAGE_SCHEMA, ['tier' => 'priority']);
    $review->complete('reason', usageMessages(), USAGE_SCHEMA, ['tier' => 'priority']);
    $review->complete('reason', usageMessages(), USAGE_SCHEMA, ['tier' => 'priority']);

    $byOperation = app(\App\Service\AI\Usage\AiUsageReport::class)->report(now()->subHour(), now()->addHour());
    $byStep = app(\App\Service\AI\Usage\AiUsageReport::class)->report(now()->subHour(), now()->addHour(), 'step');

    expect(AiUsageEvent::query()->orderBy('id')->get()->map->only(['operation', 'step', 'service_tier', 'cost_micros'])->all())->toBe([
        // Fast rates: 10,000 uncached input at $4, 2,000 cached at $0.20, 3,000 output at $20 per 1M.
        ['operation' => 'proposal_review', 'step' => 'proposal_review.read', 'service_tier' => 'priority', 'cost_micros' => 100_400],
        ['operation' => 'proposal_review', 'step' => 'proposal_review.reason', 'service_tier' => 'priority', 'cost_micros' => 100_400],
        ['operation' => 'proposal_review', 'step' => 'proposal_review.reason', 'service_tier' => 'priority', 'cost_micros' => 100_400],
    ])
        ->and(collect($byOperation['groups'])->map(fn (array $group) => \Illuminate\Support\Arr::only($group, ['key', 'calls', 'cost_usd']))->all())
        ->toBe([['key' => 'proposal_review', 'calls' => 3, 'cost_usd' => 0.3012]])
        ->and(collect($byStep['groups'])->pluck('calls', 'key')->all())
        ->toBe(['proposal_review.reason' => 2, 'proposal_review.read' => 1]);
});

it('stores nothing a prompt, an answer or a file said', function () {
    $canary = 'CANARY-7f3a91-ת.ז.-039337423';
    $lines = new ArrayObject();
    Log::listen(fn (MessageLogged $event) => $lines->append($event));

    $body = usageBody();
    $body['choices'][0]['message']['content'] = json_encode(['operations' => [['note' => $canary]]], JSON_UNESCAPED_UNICODE);
    $completer = usageTransport([usageResponse($body), usageResponse(usageBody())])
        ->setPurpose(GenerateFormPrompt::class)
        ->setSystemMessage("System {$canary}")
        ->setJsonSchema(USAGE_SCHEMA);

    meteredAs('form', function () use ($completer, $canary) {
        $completer->completeChat([['role' => 'user', 'content' => [
            ['type' => 'text', 'text' => "Build the form {$canary}"],
            ['type' => 'file', 'file' => ['filename' => "{$canary}.pdf", 'file_data' => 'data:application/pdf;base64,' . base64_encode("%PDF {$canary}")]],
        ]]]);
        $completer->getArray();
    }, completionId: 5);

    $rows = DB::table('ai_usage_events')->get();

    expect($rows)->toHaveCount(1)
        ->and(json_encode($rows, JSON_UNESCAPED_UNICODE))->not->toContain($canary)
        ->and(json_encode($rows, JSON_UNESCAPED_UNICODE))->not->toContain('CANARY');

    foreach ($lines as $line) {
        expect($line->message . json_encode($line->context, JSON_PARTIAL_OUTPUT_ON_ERROR | JSON_UNESCAPED_UNICODE))->not->toContain('CANARY');
    }

    // Every column is a count, an id, a timestamp or a short name the code
    // chose; a new free-text column would have to be added here on purpose.
    expect(Schema::getColumnListing('ai_usage_events'))->toEqualCanonicalizing([
        'id', 'ai_form_completion_id', 'operation', 'step', 'user_id', 'workspace_id', 'plan_tier', 'is_guest',
        'document_units', 'model', 'model_version', 'service_tier', 'reasoning_effort', 'max_completion_tokens',
        'attempt', 'outcome', 'prompt_tokens', 'cached_tokens', 'cache_write_tokens', 'completion_tokens',
        'reasoning_tokens', 'cost_micros', 'price_version', 'request_bytes', 'duration_ms', 'provider_request_id',
        'created_at',
    ]);
});

it('never lets a usage log that cannot be written change the answer', function () {
    Schema::drop('ai_usage_events');

    $completer = usageTransport([usageResponse(usageBody())])->setJsonSchema(USAGE_SCHEMA)->completeChat(usageMessages());

    expect($completer->getArray())->toBe(['operations' => []]);
});

it('records nothing when usage logging is switched off', function () {
    config(['ai_usage.enabled' => false]);

    usageTransport([usageResponse(usageBody())])->setJsonSchema(USAGE_SCHEMA)->completeChat(usageMessages());

    expect(AiUsageEvent::count())->toBe(0);
});

it('wraps every AI job in the usage attribution', function (string $job) {
    $completion = new AiFormCompletion();

    expect((new $job($completion))->middleware())->toHaveCount(1)
        ->and((new $job($completion))->middleware()[0])->toBeInstanceOf(AttributesAiUsage::class);
})->with([GenerateAiForm::class, GenerateAiFormFields::class, GenerateAiFormula::class, GenerateAiFormChat::class, ReadAiFormDocument::class]);

it('attributes a job’s calls to its completion, account, workspace and plan', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $completion = AiFormCompletion::create([
        'type' => AiFormCompletion::TYPE_FIELDS,
        'form_id' => $form->id,
        'user_id' => $user->id,
        'form_prompt' => 'add a phone field',
        'ip' => '127.0.0.1',
    ]);

    $job = new class ($completion) {
        use \App\Jobs\Form\Concerns\MetersAiUsage;

        public function __construct(public AiFormCompletion $completion)
        {
        }

        public function handle(): void
        {
            usageTransport([usageResponse(usageBody())])->setPurpose(GenerateFormFieldsPrompt::class)
                ->setJsonSchema(USAGE_SCHEMA)->completeChat(usageMessages());
        }
    };

    app(Pipeline::class)->send($job)->through($job->middleware())->then(fn ($job) => $job->handle());

    expect(AiUsageEvent::sole()->only(['ai_form_completion_id', 'operation', 'step', 'user_id', 'workspace_id', 'plan_tier']))->toBe([
        'ai_form_completion_id' => $completion->id,
        'operation' => 'fields',
        'step' => 'GenerateFormFieldsPrompt',
        'user_id' => $user->id,
        'workspace_id' => $workspace->id,
        'plan_tier' => PlanPolicy::tierForUser($user),
    ])->and(app(AiUsageMeter::class)->current())->toBeNull();
});

it('records a document read part by part, with the pages it sent and when it ran', function () {
    Storage::fake();
    config([
        'services.openai.api_key' => 'test-key',
        'services.openai.document_model' => null,
        'services.openai.document_reading.qpdf_binary' => '',
        'services.openai.attachment_retention_days' => 0,
    ]);
    $user = $this->actingAsUser();
    $path = "ai-documents/{$user->id}/intake.pdf";
    Storage::put($path, DocumentFixtures::pdf(5));
    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM_DOCUMENT,
        'form_prompt' => 'intake.pdf',
        'ip' => '127.0.0.1',
        'context' => ['file_path' => $path, 'mime_type' => 'application/pdf', 'file_name' => 'intake.pdf'],
    ]);
    $answer = json_encode(['title' => 'טופס קליטה', 'summary' => '', 'notes' => '', 'fields' => [[
        'label' => 'שם מלא', 'type' => 'text', 'required' => true, 'options' => [], 'help' => '',
    ]]], JSON_UNESCAPED_UNICODE);

    $job = new class ($completion, $answer) extends ReadAiFormDocument {
        public function __construct(AiFormCompletion $completion, private string $answer)
        {
            parent::__construct($completion);
        }

        protected function readerPrompt(string $path, array $context): ReadFormDocumentPrompt
        {
            $completer = function () {
                $body = usageBody(['model' => 'gpt-6.1-sol']);
                $body['choices'][0]['message']['content'] = $this->answer;

                return usageTransport([usageResponse($body)]);
            };

            return parent::readerPrompt($path, $context)
                ->setCompleterFactory(fn (string $model) => $completer())
                ->setGptCompleter($completer());
        }
    };

    app(Pipeline::class)->send($job)->through($job->middleware())->then(fn ($job) => $job->handle());

    $completion->refresh();
    $rows = AiUsageEvent::where('ai_form_completion_id', $completion->id)->get();

    expect($completion->status)->toBe(AiFormCompletion::STATUS_COMPLETED)
        ->and($rows->count())->toBeGreaterThan(1)
        ->and($rows->pluck('operation')->unique()->all())->toBe(['form_document'])
        ->and($rows->pluck('step')->unique()->all())->toBe(['ReadFormDocumentPrompt'])
        ->and($rows->pluck('document_units')->unique()->all())->toBe([5])
        ->and($rows->sum('cost_micros'))->toBe(50_200 * $rows->count())
        ->and($completion->started_at)->not->toBeNull()
        ->and($completion->finished_at)->not->toBeNull()
        ->and($completion->finished_at->greaterThanOrEqualTo($completion->started_at))->toBeTrue();
});

it('stamps when a completion started and finished, once', function () {
    $user = $this->actingAsUser();
    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'form_prompt' => 'contact form',
        'ip' => '127.0.0.1',
    ]);

    expect($completion->started_at)->toBeNull()->and($completion->finished_at)->toBeNull();

    $this->travelTo(now()->addSeconds(5));
    $completion->update(['status' => AiFormCompletion::STATUS_PROCESSING]);
    $started = $completion->started_at;

    $this->travelTo(now()->addSeconds(30));
    $completion->update(['status' => AiFormCompletion::STATUS_COMPLETED]);
    $finished = $completion->finished_at;

    $this->travelTo(now()->addMinutes(5));
    $completion->update(['status' => AiFormCompletion::STATUS_FAILED, 'error' => 'late']);

    expect($started)->not->toBeNull()
        ->and((int) $finished->diffInSeconds($started, true))->toBe(30)
        ->and($completion->fresh()->finished_at->equalTo($finished))->toBeTrue();
});

it('records a request a race left behind as cancelled, once, and the answer that won as ok', function () {
    // The chat's hedged call: two requests race, the first never answers, the second at once.
    $network = new class () {
        private int $sent = 0;

        public function __invoke(\Psr\Http\Message\RequestInterface $request, array $options): \GuzzleHttp\Promise\PromiseInterface
        {
            return ++$this->sent === 1
                ? new \GuzzleHttp\Promise\Promise()
                : \GuzzleHttp\Promise\Create::promiseFor(new Response(200, ['Content-Type' => 'application/json', 'x-request-id' => 'req-won'], json_encode([
                    'id' => 'chatcmpl-won', 'object' => 'chat.completion', 'created' => 1, 'model' => 'gpt-5.4-mini',
                    'choices' => [['index' => 0, 'message' => ['role' => 'assistant', 'content' => 'answered', 'refusal' => null], 'finish_reason' => 'stop']],
                    'usage' => ['prompt_tokens' => 12, 'completion_tokens' => 8, 'total_tokens' => 20],
                ])));
        }

        public function tick(): void
        {
        }
    };
    $leg = fn () => (new GptCompleter('gpt-5.4-mini', 'test-key', 0))->setPurpose(AiUsageAttribution::OPERATION_STUDIO)
        ->completeChat([['role' => 'user', 'content' => 'hi']], 100, 0.0)->getString();

    $race = ConcurrentRequests::first(['first' => $leg, 'second' => $leg], handlerFactory: fn () => $network);

    // Kept while the race ran, written as it ended.
    expect($race['key'])->toBe('second')
        ->and(AiUsageEvent::query()->orderBy('id')->pluck('outcome')->all())->toBe([AiUsageEvent::OUTCOME_OK, AiUsageEvent::OUTCOME_CANCELLED])
        ->and(AiUsageEvent::query()->where('outcome', AiUsageEvent::OUTCOME_CANCELLED)->first())->toMatchArray(['prompt_tokens' => null, 'completion_tokens' => null, 'provider_request_id' => null, 'operation' => 'studio']);
});
