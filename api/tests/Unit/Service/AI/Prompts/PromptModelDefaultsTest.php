<?php

use App\Jobs\Form\GenerateAiForm;
use App\Jobs\Form\GenerateAiFormChat;
use App\Jobs\Form\GenerateAiFormFields;
use App\Jobs\Form\GenerateAiFormula;
use App\Service\AI\AiAttachment;
use App\Service\AI\Prompts\Form\CheckSpamFormPrompt;
use App\Service\AI\Prompts\Form\FormChatEditPrompt;
use App\Service\AI\Prompts\Form\GenerateFormFieldsPrompt;
use App\Service\AI\Prompts\Form\GenerateFormLogicPrompt;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use App\Service\AI\Prompts\Form\GenerateFormulaPrompt;
use App\Service\AI\Prompts\Form\ReadFormDocumentPrompt;
use App\Service\AI\Prompts\Integration\CheckSpamEmailIntegrationPrompt;
use App\Service\AI\Prompts\Prompt;
use App\Service\AI\Prompts\Template\GenerateTemplateMetadataPrompt;
use App\Service\OpenAi\GptCompleter;

uses(Tests\TestCase::class);

beforeEach(function () {
    config(['services.openai.api_key' => 'test-key']);
});

function promptDefaults(string $promptClass): array
{
    return (new ReflectionClass($promptClass))->getDefaultProperties();
}

function chatCompletionPayload(string $model, ?int $maxTokens = 128, ?float $temperature = 0.2, ?string $effort = null): array
{
    $completer = new GptCompleter($model, 'test-key');
    $completer->setSystemMessage('Return a compact JSON response.');
    if ($effort !== null) {
        $completer->setReasoningEffort($effort);
    }

    $method = new ReflectionMethod(GptCompleter::class, 'computeChatCompletion');
    $method->setAccessible(true);
    $method->invoke($completer, [['role' => 'user', 'content' => 'Say ok.']], $maxTokens, $temperature);

    $property = new ReflectionProperty(GptCompleter::class, 'completionInput');
    $property->setAccessible(true);

    return $property->getValue($completer);
}

it('runs authoring on GPT-6.1 Sol and internal tools on the mini model', function () {
    expect(Prompt::AUTHORING_MODEL)->toBe('gpt-6.1-sol')
        ->and(Prompt::INTERNAL_MODEL)->toBe('gpt-5.4-mini')
        ->and(promptDefaults(Prompt::class)['model'])->toBe(Prompt::AUTHORING_MODEL)
        ->and(promptDefaults(Prompt::class)['reasoningEffort'])->toBeNull();
});

it('puts every customer-facing prompt on the authoring model at an effort it accepts', function (string $promptClass, string $effort) {
    $defaults = promptDefaults($promptClass);

    // GPT-6.1 Sol rejects `none` and `minimal` with a 400, and a prompt that
    // states no effort runs at its `medium` default without budgeting for it.
    expect($defaults['model'])->toBe(Prompt::AUTHORING_MODEL)
        ->and($defaults['reasoningEffort'])->toBe($effort)
        ->and($defaults['temperature'])->toBeNull();
})->with([
    'whole form' => [GenerateFormPrompt::class, 'low'],
    'paper document' => [ReadFormDocumentPrompt::class, 'low'],
    'new fields' => [GenerateFormFieldsPrompt::class, 'low'],
    'conditional logic' => [GenerateFormLogicPrompt::class, 'low'],
    'form chat' => [FormChatEditPrompt::class, 'medium'],
    'formula' => [GenerateFormulaPrompt::class, 'low'],
]);

it('keeps spam checks and template metadata off the authoring model', function (string $promptClass, string $model) {
    expect(promptDefaults($promptClass)['model'])->toBe($model);
})->with([
    'form spam' => [CheckSpamFormPrompt::class, 'gpt-5.4-nano'],
    'email integration spam' => [CheckSpamEmailIntegrationPrompt::class, 'gpt-5.4-nano'],
    'template metadata' => [GenerateTemplateMetadataPrompt::class, Prompt::INTERNAL_MODEL],
]);

it('hard caps every routed AI prompt output, with room to reason on top of the answer', function (string $promptClass, int $expectedTokens) {
    expect(promptDefaults($promptClass)['maxTokens'])->toBe($expectedTokens);
})->with([
    'whole form' => [GenerateFormPrompt::class, 12_000 + Prompt::LOW_EFFORT_REASONING_TOKENS],
    'paper document' => [ReadFormDocumentPrompt::class, 32_000 + Prompt::LOW_EFFORT_REASONING_TOKENS],
    'new fields' => [GenerateFormFieldsPrompt::class, 8_000 + Prompt::LOW_EFFORT_REASONING_TOKENS],
    'conditional logic' => [GenerateFormLogicPrompt::class, 4_000 + Prompt::LOW_EFFORT_REASONING_TOKENS],
    'form chat' => [FormChatEditPrompt::class, 4_000],
    'formula' => [GenerateFormulaPrompt::class, 2_000 + Prompt::LOW_EFFORT_REASONING_TOKENS],
]);

it('grows the logic budget with the form and keeps the room to reason past the cap', function (int $blocks, int $expected) {
    $prompt = new GenerateFormLogicPrompt('טופס', array_fill(0, $blocks, ['ref' => 'q', 'type' => 'text', 'name' => 'שאלה']));

    expect(promptDefaults(GenerateFormLogicPrompt::class)['maxTokens'])->toBe(8_000)
        ->and((new ReflectionProperty(Prompt::class, 'maxTokens'))->getValue($prompt))->toBe($expected);
})->with([
    'empty' => [0, 8_000],
    'a dozen questions' => [12, 8_480],
    'a long document' => [500, 16_000],
]);

it('gives the logic call a fixed wait that fits what its jobs leave for it', function () {
    $prompt = new GenerateFormLogicPrompt('טופס', [['ref' => 'q', 'type' => 'text', 'name' => 'שאלה']]);
    $initialize = new ReflectionMethod(GenerateFormLogicPrompt::class, 'initialize');
    $initialize->setAccessible(true);
    $initialize->invoke($prompt);

    $minimum = new ReflectionProperty(GptCompleter::class, 'minimumRequestTimeout');
    $minimum->setAccessible(true);

    expect($minimum->getValue($prompt->getCompleter()))->toBe(GenerateFormLogicPrompt::REQUEST_TIMEOUT_SECONDS)
        ->and(GenerateFormLogicPrompt::REQUEST_TIMEOUT_SECONDS)->toBe(180);
});

it('moves a prompt to another model with a completer for that model', function () {
    $prompt = (new GenerateFormFieldsPrompt('שדה טלפון', 'טופס', [], []))->useModel(Prompt::INTERNAL_MODEL);
    $model = new ReflectionProperty(GptCompleter::class, 'model');
    $model->setAccessible(true);

    expect($model->getValue($prompt->getCompleter()))->toBe(Prompt::INTERNAL_MODEL)
        ->and((new ReflectionProperty(Prompt::class, 'model'))->getValue($prompt))->toBe(Prompt::INTERNAL_MODEL);
});

it('reads attachments on the authoring model unless a document model is configured', function (?string $configured, string $expected) {
    config(['services.openai.document_model' => $configured]);
    $attachment = new AiAttachment('a1', 'טופס.pdf', 'application/pdf', 10, 'ai-attachments/1/form.pdf');
    $model = new ReflectionProperty(GptCompleter::class, 'model');
    $model->setAccessible(true);

    $prompts = [
        new ReadFormDocumentPrompt('%PDF-1.4', 'application/pdf', 'טופס.pdf'),
        new GenerateFormPrompt('טופס', [], [$attachment]),
        new FormChatEditPrompt('הוסיפו את השאלות מהקובץ', attachments: [$attachment]),
    ];

    expect(array_map(fn (Prompt $prompt) => $model->getValue($prompt->getCompleter()), $prompts))
        ->toBe([$expected, $expected, $expected])
        ->and($model->getValue((new GenerateFormPrompt('טופס'))->getCompleter()))->toBe(Prompt::AUTHORING_MODEL);
})->with([
    'unset' => [null, Prompt::AUTHORING_MODEL],
    'empty' => ['', Prompt::AUTHORING_MODEL],
    'overridden' => ['gpt-5.4', 'gpt-5.4'],
]);

it('lets every authoring job outlast the waits its calls are given', function () {
    $job = fn (string $class) => (new ReflectionClass($class))->getDefaultProperties();
    $wait = fn (string $promptClass) => max(90, GptCompleter::answerTimeout(promptDefaults($promptClass)['maxTokens']));
    $logic = GenerateFormLogicPrompt::REQUEST_TIMEOUT_SECONDS;

    expect($job(GenerateAiFormFields::class)['timeout'])->toBeGreaterThan($wait(GenerateFormFieldsPrompt::class))
        ->and($job(GenerateAiFormFields::class)['tries'])->toBe(1)
        ->and($job(GenerateAiFormula::class)['timeout'])->toBeGreaterThan($wait(GenerateFormulaPrompt::class))
        ->and($job(GenerateAiForm::class)['timeout'])->toBeGreaterThan(2 * $wait(GenerateFormPrompt::class) + $logic)
        ->and($job(GenerateAiForm::class)['timeout'])->toBeGreaterThan(GenerateFormPrompt::READING_BUDGET_SECONDS + $logic)
        ->and($job(GenerateAiFormChat::class)['timeout'])->toBeGreaterThan(2 * GptCompleter::ANSWER_MAX_TIMEOUT + $logic);

    $reserve = new ReflectionClassConstant(GenerateAiFormChat::class, 'IMPORT_RESERVE_SECONDS');
    expect($reserve->getValue())->toBeGreaterThan($logic);
});

it('does not contain raw prompt or provider payload logging', function () {
    $apiPath = dirname(__DIR__, 5);
    $promptSource = file_get_contents($apiPath . '/app/Service/AI/Prompts/Prompt.php');
    $completerSource = file_get_contents($apiPath . '/app/Service/OpenAi/GptCompleter.php');

    expect($promptSource)
        ->not->toContain("'prompt' => \$prompt")
        ->not->toContain("'json_schema' => \$this->jsonSchema")
        ->and($completerSource)
        ->not->toContain('Log::warning($payload)')
        ->not->toContain('json_encode($this->completionInput)');
});

it('does not keep legacy OpenAI model ids in active app code', function () {
    $apiPath = dirname(__DIR__, 5);
    $roots = [
        $apiPath . '/app',
        $apiPath . '/config',
    ];
    $legacyModels = [
        'gpt-4.1',
        'gpt-4o',
        'o4-mini',
    ];
    $offenders = [];

    foreach ($roots as $root) {
        $files = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS)
        );

        foreach ($files as $file) {
            if ($file->getExtension() !== 'php') {
                continue;
            }

            $content = file_get_contents($file->getPathname());

            foreach ($legacyModels as $legacyModel) {
                if (str_contains($content, $legacyModel)) {
                    $offenders[] = str_replace($apiPath . '/', '', $file->getPathname()) . " contains {$legacyModel}";
                }
            }
        }
    }

    expect($offenders)->toBe([]);
});

it('builds a chat completions payload for the mini model with existing parameters', function () {
    $completer = new GptCompleter('gpt-5.4-mini', 'test-key');
    $completer
        ->setSystemMessage('Return a compact JSON response.')
        ->setJsonSchema([
            'type' => 'object',
            'required' => ['ok'],
            'additionalProperties' => false,
            'properties' => [
                'ok' => ['type' => 'boolean'],
            ],
        ]);

    $method = new ReflectionMethod(GptCompleter::class, 'computeChatCompletion');
    $method->setAccessible(true);
    $method->invoke(
        $completer,
        [['role' => 'user', 'content' => 'Say ok.']],
        128,
        0.2
    );

    $property = new ReflectionProperty(GptCompleter::class, 'completionInput');
    $property->setAccessible(true);
    $payload = $property->getValue($completer);

    // gpt-5.4 defaults to no reasoning, which is the one state in which a
    // reasoning model still takes a temperature.
    expect($payload['model'])->toBe('gpt-5.4-mini')
        ->and($payload['max_completion_tokens'])->toBe(128)
        ->and($payload)->not->toHaveKey('max_tokens')
        ->and($payload['temperature'])->toBe(0.2)
        ->and($payload['service_tier'])->toBe('default')
        ->and($payload)->not->toHaveKey('prompt_cache_options')
        ->and($payload)->not->toHaveKey('reasoning_effort')
        ->and($payload['messages'][0])->toBe([
            'role' => 'system',
            'content' => 'Return a compact JSON response.',
        ])
        ->and($payload['messages'][1])->toBe([
            'role' => 'user',
            'content' => 'Say ok.',
        ])
        ->and($payload['response_format']['type'])->toBe('json_schema')
        ->and($payload['response_format']['json_schema']['strict'])->toBeTrue();
});

it('builds a GPT-6.1 Sol payload that its API accepts and bills at the Standard rate', function () {
    $payload = chatCompletionPayload(Prompt::AUTHORING_MODEL, 16_000, 0.7, 'low');

    expect($payload['model'])->toBe('gpt-6.1-sol')
        ->and($payload['max_completion_tokens'])->toBe(16_000)
        ->and($payload)->not->toHaveKey('max_tokens')
        ->and($payload['reasoning_effort'])->toBe('low')
        // A reasoning request that carries a temperature is a 400.
        ->and($payload)->not->toHaveKey('temperature')
        ->and($payload)->not->toHaveKey('top_p')
        // Never left to the project's default tier, which may be Fast at 2x.
        ->and($payload['service_tier'])->toBe('default')
        // Explicit mode with no breakpoint: no cache write billed at 1.25x
        // for a prompt that is never sent twice.
        ->and($payload['prompt_cache_options'])->toBe(['mode' => 'explicit']);
});

it('drops temperature wherever the model will be reasoning', function (string $model, ?string $effort, bool $sendsTemperature) {
    $payload = chatCompletionPayload($model, 128, 0.2, $effort);

    expect(array_key_exists('temperature', $payload))->toBe($sendsTemperature);
})->with([
    'sol at its default effort' => ['gpt-6.1-sol', null, false],
    'sol at low' => ['gpt-6.1-sol', 'low', false],
    'gpt-6 astra' => ['gpt-6-astra', null, false],
    'gpt-5.6 default' => ['gpt-5.6-terra', null, false],
    'original gpt-5 default' => ['gpt-5-mini', null, false],
    'gpt-5.4 mini default' => ['gpt-5.4-mini', null, true],
    'gpt-5.4 mini at none' => ['gpt-5.4-mini', 'none', true],
    'gpt-5.4 mini at low' => ['gpt-5.4-mini', 'low', false],
    'gpt-5.4 nano default' => ['gpt-5.4-nano', null, true],
    'gpt-5.2 default' => ['gpt-5.2', null, true],
    'gpt-5.1 default' => ['gpt-5.1', null, true],
    'non-reasoning gpt-4 family' => ['gpt-4.1-mini', null, true],
]);

it('names the token ceiling and the cache mode by model generation', function (string $model, string $tokens, bool $cacheOptions) {
    $payload = chatCompletionPayload($model, 128);

    expect($payload[$tokens])->toBe(128)
        ->and(array_key_exists('prompt_cache_options', $payload))->toBe($cacheOptions)
        ->and($payload['service_tier'])->toBe('default');
})->with([
    'gpt-6.1 sol' => ['gpt-6.1-sol', 'max_completion_tokens', true],
    'gpt-6 luna' => ['gpt-6-luna', 'max_completion_tokens', true],
    'gpt-5.6' => ['gpt-5.6-sol', 'max_completion_tokens', true],
    'gpt-5.5' => ['gpt-5.5', 'max_completion_tokens', false],
    'gpt-5.4 mini' => ['gpt-5.4-mini', 'max_completion_tokens', false],
    'gpt-5 mini' => ['gpt-5-mini', 'max_completion_tokens', false],
    'gpt-4.1' => ['gpt-4.1', 'max_tokens', false],
]);
