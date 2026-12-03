<?php

use App\Jobs\Form\GenerateAiFormChat;
use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\FormChat\FormChatEditor;
use App\Service\AI\Prompts\Form\FormChatEditPrompt;
use App\Service\OpenAi\GptCompleter;
use App\Service\OpenAi\InvalidStructuredResponseException;
use App\Service\Plans\PlanPolicy;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\Log;

/*
 * A chat turn that runs out of room before it finishes its answer.
 *
 * Written from completion 578 (FORMY-PHP-3J): a mid-sized form, a 34k-token
 * prompt, and a reply that spent all 11,248 tokens of its ceiling reasoning at
 * `medium` and wrote nothing. The owner waited 73 seconds for "try again in a
 * moment", tried again, and the same request went through on 57 reasoning
 * tokens. The turn now does that second try itself, once, and a request that
 * still does not fit is told to split rather than to wait.
 */

/**
 * @param  list<array|InvalidStructuredResponseException>  $replies  one per model call, in order
 * @param  array<int, array{limit: ?int, effort: ?string}>  $calls  filled with what each call was given
 */
function outOfRoomPrompt(array $replies, array &$calls, array $blocksByRef = []): FormChatEditPrompt
{
    $prompt = new FormChatEditPrompt(
        'סדרו מחדש את כל השאלות לפי נושאים ושפרו את הניסוח בכל הטופס',
        'טופס',
        $blocksByRef ?: ['b1' => ['type' => 'text', 'name' => 'שם מלא']],
    );

    $effort = null;
    $current = null;
    $completer = Mockery::mock(GptCompleter::class);
    $completer->shouldReceive('setPurpose', 'setJsonSchema', 'setSystemMessage', 'useStreaming')->andReturnSelf();
    $completer->shouldReceive('setReasoningEffort')->andReturnUsing(function (?string $value) use (&$effort, $completer) {
        $effort = $value;

        return $completer;
    });
    $completer->shouldReceive('completeChat')->andReturnUsing(function (array $messages, ?int $limit) use (&$calls, &$replies, &$effort, &$current, $completer) {
        $calls[] = ['limit' => $limit, 'effort' => $effort];
        $reply = array_shift($replies);
        if ($reply instanceof Throwable) {
            throw $reply;
        }
        $current = $reply;

        return $completer;
    });
    $completer->shouldReceive('getArray')->andReturnUsing(function () use (&$current) {
        return $current;
    });

    $property = new ReflectionProperty($prompt, 'completer');
    $property->setAccessible(true);
    $property->setValue($prompt, $completer);

    return $prompt;
}

/** The ceiling spent on reasoning, with no answer begun - what completion 578 returned. */
function reasonedToTheCeiling(int $limit): InvalidStructuredResponseException
{
    return InvalidStructuredResponseException::incomplete('length', $limit, $limit, '', $limit, 33_790);
}

function outOfRoomAnswer(): array
{
    return [
        'intent' => 'edit',
        'summary' => 'סידרתי את השאלות מחדש.',
        'answer' => null,
        'limitations' => [],
        'needs_conditional_logic' => false,
        'operations' => [],
        'form_title' => null,
        'form_operations' => [],
        'settings_operations' => [],
        'follow_ups' => [],
    ];
}

function errorLines(): ArrayObject
{
    $lines = new ArrayObject();
    Log::listen(function (MessageLogged $event) use ($lines) {
        if ($event->level === 'error') {
            $lines->append($event);
        }
    });

    return $lines;
}

it('tries a turn that reasoned to its ceiling once more, at low effort and with more room to answer', function () {
    $calls = [];
    $prompt = outOfRoomPrompt([reasonedToTheCeiling(11_248), outOfRoomAnswer()], $calls);
    $errors = errorLines();

    $answer = $prompt->execute();

    expect($answer['summary'])->toBe('סידרתי את השאלות מחדש.')
        ->and($calls)->toHaveCount(2)
        ->and($calls[0]['effort'])->toBe('medium')
        ->and($calls[1]['effort'])->toBe('low')
        ->and($calls[1]['limit'])->toBeGreaterThan($calls[0]['limit'])
        ->and($prompt->recoveredFrom()?->exhaustedByReasoning())->toBeTrue()
        ->and($prompt->diagnostics())->toMatchArray([
            'retried' => true,
            'reasoning_effort' => 'low',
            'completion_limit' => $calls[1]['limit'],
            'form_blocks' => 1,
            'form_fields' => 1,
        ])
        ->and($prompt->diagnostics()['first_attempt'])->toMatchArray([
            'finish_reason' => 'length',
            'completion_limit' => 11_248,
            'reasoning_used' => 11_248,
            'answer_chars' => 0,
        ])
        // A recovered turn is not a failure, so nothing reaches Sentry.
        ->and($errors)->toHaveCount(0);
});

it('gives a large form the room it was sized for, doubled on the second try and never past the ceiling', function () {
    // Three hundred blocks is the most a chat turn accepts
    // (AiRequestLimits::MAX_FORM_BLOCKS). Its listing still fits, and its
    // answer budget is the largest a turn can have.
    $blocks = [];
    for ($i = 1; $i <= 300; $i++) {
        $blocks["b{$i}"] = [
            'type' => $i % 10 === 0 ? 'nf-text' : 'text',
            'name' => "שאלה מספר {$i}",
            'help' => str_repeat('הסבר מפורט לשאלה. ', 8),
        ];
    }

    $calls = [];
    $prompt = outOfRoomPrompt([reasonedToTheCeiling(20_000), outOfRoomAnswer()], $calls, $blocks);
    $prompt->execute();

    expect($calls)->toHaveCount(2)
        ->and($calls[1]['limit'])->toBe(32_000 + 6_000)
        ->and($prompt->diagnostics())->toMatchArray(['form_blocks' => 300, 'form_fields' => 270, 'answer_budget' => 32_000])
        ->and($prompt->diagnostics()['prompt_chars'])->toBeLessThan(
            FormChatEditPrompt::MAX_LISTING_LENGTH + 120_000,
        );
});

it('tries only once more, and lets a second cut-off through to be reported', function () {
    $calls = [];
    $prompt = outOfRoomPrompt([reasonedToTheCeiling(11_248), reasonedToTheCeiling(16_496), outOfRoomAnswer()], $calls);

    expect(fn () => $prompt->execute())->toThrow(InvalidStructuredResponseException::class)
        ->and($calls)->toHaveCount(2);
});

it('does not retry a failure that would happen the same way again', function (InvalidStructuredResponseException $failure) {
    $calls = [];
    $prompt = outOfRoomPrompt([$failure, outOfRoomAnswer()], $calls);

    expect(fn () => $prompt->execute())->toThrow(InvalidStructuredResponseException::class)
        ->and($calls)->toHaveCount(1)
        ->and($prompt->recoveredFrom())->toBeNull();
})->with([
    'content filter' => [InvalidStructuredResponseException::incomplete('content_filter', 50, 10_000, '{"x"', 0)],
    'refusal' => [new InvalidStructuredResponseException('OpenAI refused the structured response.')],
]);

it('does not retry an answer that already filled the largest room a turn can have', function () {
    // Barely deliberated and still ran out: a second attempt at lower effort
    // gets the same room and is cut off at the same place, at the owner's wait
    // and our cost.
    $blocks = [];
    for ($i = 1; $i <= 300; $i++) {
        $blocks["b{$i}"] = ['type' => 'text', 'name' => "שאלה {$i}", 'help' => str_repeat('טקסט ארוך. ', 50)];
    }

    $calls = [];
    $prompt = outOfRoomPrompt([
        InvalidStructuredResponseException::incomplete('length', 38_000, 38_000, '{"operations":[{"action":"update"', 900),
        outOfRoomAnswer(),
    ], $calls, $blocks);

    expect(fn () => $prompt->execute())->toThrow(InvalidStructuredResponseException::class)
        ->and($calls)->toHaveCount(1);
});

it('reports a failed turn once, from the job, with the numbers that explain it and a message that says what to do', function () {
    $user = $this->actingAsTierUser('lite');
    PlanPolicy::assertCanGenerateAi($user);
    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM_CHAT,
        'form_prompt' => 'סדרו מחדש את כל השאלות',
        'ip' => '127.0.0.1',
        'status' => AiFormCompletion::STATUS_PENDING,
        'context' => ['form' => ['title' => 'טופס', 'properties' => [
            ['id' => 'f1', 'type' => 'text', 'name' => 'שם מלא'],
            ['id' => 'f2', 'type' => 'nf-text', 'name' => 'הסבר', 'content' => '<p>הסבר</p>'],
        ]]],
    ]);
    $errors = errorLines();

    (new class ($completion) extends GenerateAiFormChat {
        protected function generateEdit(array $structure, array $properties, array $context, array $params): array
        {
            $calls = [];
            $this->editPrompt = outOfRoomPrompt(
                [reasonedToTheCeiling(11_248), reasonedToTheCeiling(16_496)],
                $calls,
                FormChatEditor::mapRefs($properties),
            );

            return $this->editPrompt->execute();
        }
    })->handle();

    $completion->refresh();
    $failures = collect($errors->getArrayCopy());

    expect($completion->status)->toBe(AiFormCompletion::STATUS_FAILED)
        ->and($completion->error)->toBe(trans('messages.ai_form_chat.too_large'))
        ->and($completion->error_code)->toBe('generation_failed')
        // One line, so one Sentry issue: no second "Error while executing prompt".
        ->and($failures->pluck('message')->all())->toBe(['AI form chat edit failed'])
        ->and($failures->first()->context)->toMatchArray([
            'completion_id' => $completion->id,
            'reason' => 'too_large_for_one_turn',
            'finish_reason' => 'length',
            'completion_limit' => 16_496,
            'completion_used' => 16_496,
            'reasoning_used' => 16_496,
            'answer_chars' => 0,
            'prompt_used' => 33_790,
            'retried' => true,
            'reasoning_effort' => 'low',
            'form_blocks' => 2,
            'form_fields' => 1,
        ])
        // Sentry filters any field named like a credential, and "token" is one.
        ->and(array_filter(array_keys($failures->first()->context), fn (string $key) => str_contains($key, 'token')))->toBe([])
        ->and(PlanPolicy::aiGenerationsUsed($user->fresh()))->toBe(0);
});
