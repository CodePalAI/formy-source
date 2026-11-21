<?php

use App\Service\AI\Prompts\Prompt;
use App\Service\OpenAi\GptCompleter;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\Log;

final class ThrowingAiCompleterForLoggingTest extends GptCompleter
{
    public function __construct()
    {
    }

    public function completeChat(
        array $messages,
        ?int $maxTokens = 4096,
        ?float $temperature = 0.81,
        ?bool $exceptJson = null
    ): self {
        throw new RuntimeException('provider failed with private-canary');
    }
}

final class SensitivePromptForLoggingTest extends Prompt
{
    protected ?array $jsonSchema;

    public function __construct(public string $secret)
    {
        $this->completer = new ThrowingAiCompleterForLoggingTest();
        $this->jsonSchema = [
            'type' => 'object',
            'description' => $secret,
        ];
    }

    protected function getPromptTemplate(): string
    {
        return '<private>{secret}</private>';
    }
}

/**
 * Collects every log line the prompt emits, so a canary that escapes into some
 * other line is caught too.
 *
 * Deliberately not Log::spy() plus shouldHaveReceived()->once(): that verifies
 * the count across every error the request emits, and withArgs() narrows which
 * call is compared, not which calls are counted. One unrelated error anywhere
 * in the stack then fails this test for a reason that has nothing to do with
 * redaction. Worse, when the canary does leak, the argument filter simply stops
 * matching and Mockery reports "called 0 times" -- the one failure this test
 * exists to describe is the one it described worst.
 *
 * Log::listen cannot be combined with Log::spy(): the spy replaces the log
 * manager, so the listener never fires.
 */
function aiPromptLogLines(): ArrayObject
{
    $lines = new ArrayObject();

    Log::listen(function (MessageLogged $event) use ($lines) {
        $lines->append($event);
    });

    return $lines;
}

it('logs prompt failures without user content, schema content, or exception messages', function () {
    $lines = aiPromptLogLines();
    $secret = 'private-canary';

    expect(fn () => (new SensitivePromptForLoggingTest($secret))->execute())
        ->toThrow(RuntimeException::class);

    // No line at any level may carry the canary, not merely the one we assert on.
    foreach ($lines as $line) {
        expect($line->message)->not->toContain($secret);
        expect(json_encode($line->context, JSON_PARTIAL_OUTPUT_ON_ERROR))->not->toContain($secret);
    }

    $failures = collect($lines->getArrayCopy())
        ->filter(fn (MessageLogged $line) => $line->level === 'error'
            && str_starts_with($line->message, 'Error while executing prompt'));

    expect($failures)->toHaveCount(1);

    $failure = $failures->first();

    // Exact, so an appended detail is reported as the leak it is.
    expect($failure->message)->toBe('Error while executing prompt');
    expect($failure->context['exception_class'])->toBe(RuntimeException::class);
    expect($failure->context['structured_output'])->toBeTrue();
    expect($failure->context['prompt_chars'])->toBeGreaterThan(0);
});
