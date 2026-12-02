<?php

use App\Service\AI\Prompts\Form\FormChatEditPrompt;
use App\Service\OpenAi\GptCompleter;

/*
 * What the turn hands back.
 *
 * `FormChatOperationSchemas` originally required six keys. For a long time `execute()` returned
 * three of them and rebuilt the array by hand, so `form_title`,
 * `form_operations` and `follow_ups` were dropped in between — the model sent
 * them, the job asked for them, and nothing connected the two.
 *
 * Nothing failed loudly. The job reads each with `?? null`, so a rename became
 * "no rename was requested", a presentation switch became an empty proposal
 * list, and the follow-up chips were simply never there. All three are
 * features the prompt actively instructs the model to use, and the summary is
 * written by the same model that believes it used them: it says the form was
 * renamed, and the form is not renamed. That is the exact failure this
 * assistant is otherwise built to avoid.
 *
 * The prompt file cannot catch this and neither can the job's own tests, since
 * each is correct alone. It is only visible at the seam, which is why it is
 * pinned here.
 */

/**
 * Run one turn against a canned answer instead of a billed model call.
 *
 * The completer is replaced rather than mocked at the HTTP layer so the test
 * exercises the real `execute()` — the guard pass, the operation rewriting, and
 * the array it finally returns.
 *
 * @param  array<string, mixed>  $answer  what the model "returned"
 * @return array<string, mixed>
 */
function chatTurnReturning(array $answer): array
{
    $prompt = new FormChatEditPrompt(
        'שנה את שם הטופס ל"הצעת מחיר"',
        'טופס ישן',
        ['b1' => ['type' => 'text', 'name' => 'שם מלא']],
        [],
        [],
        []
    );

    $completer = Mockery::mock(GptCompleter::class);
    $completer->shouldReceive('setPurpose', 'setJsonSchema', 'setSystemMessage', 'useStreaming', 'setReasoningEffort', 'completeChat')
        ->andReturnSelf();
    $completer->shouldReceive('getArray')->andReturn($answer);

    $property = new ReflectionProperty($prompt, 'completer');
    $property->setAccessible(true);
    $property->setValue($prompt, $completer);

    return $prompt->execute();
}

/** The complete response contract, so each case can vary one part. */
function canned(array $overrides = []): array
{
    return array_merge([
        'intent' => 'edit',
        'summary' => 'שיניתי את שם הטופס.',
        'answer' => null,
        'limitations' => [],
        'needs_conditional_logic' => false,
        'operations' => [],
        'form_title' => null,
        'form_operations' => [],
        'settings_operations' => [],
        'follow_ups' => [],
    ], $overrides);
}

it('hands back the settings the turn changed, so a settings-only edit is not lost', function () {
    // Same seam, same failure mode as the three keys above: the job reads
    // `settings_operations` to build the patch the editor merges. Dropped here,
    // a request to recolour the form returns a summary saying it was recoloured
    // and a form that is the colour it always was.
    $answer = chatTurnReturning(canned([
        'settings_operations' => [['action' => 'set_branding', 'color' => '#1D4ED8']],
    ]));

    expect($answer['settings_operations'] ?? [])->toHaveCount(1)
        ->and($answer['settings_operations'][0]['color'] ?? null)->toBe('#1D4ED8');
});

it('hands back the new form name so a rename can actually happen', function () {
    // `GenerateAiFormChat` passes this to `renameOutcome`, which reads a null
    // as "no rename was asked for" and stays silent. So a dropped title is not
    // an error anywhere — it is a rename that quietly does not occur, under a
    // summary announcing that it did.
    $answer = chatTurnReturning(canned(['form_title' => 'הצעת מחיר']));

    expect($answer['form_title'] ?? null)->toBe('הצעת מחיר');
});

it('hands back a form operation so the owner is asked to confirm it', function () {
    // Switching the filling experience can delete blocks and the answers
    // already submitted to them, so it is proposed rather than applied. The
    // proposal is built from this key. Dropped, `proposals()` receives an empty
    // list, the owner is shown no confirmation, and the summary tells them it
    // is waiting for one — a wait that never ends.
    $answer = chatTurnReturning(canned([
        'form_operations' => [['action' => 'set_presentation_style', 'style' => 'focused']],
    ]));

    expect($answer['form_operations'] ?? [])->toHaveCount(1)
        ->and($answer['form_operations'][0]['action'] ?? null)->toBe('set_presentation_style');
});

it('hands back the follow-up offers the reply is supposed to carry', function () {
    $answer = chatTurnReturning(canned([
        'follow_ups' => [['label' => 'הוספת טלפון', 'prompt' => 'הוסף שדה טלפון']],
    ]));

    expect($answer['follow_ups'] ?? [])->toHaveCount(1)
        ->and($answer['follow_ups'][0]['label'] ?? null)->toBe('הוספת טלפון');
});

it('still repairs the summary and the blocks on the way through', function () {
    // The passthrough must not cost the guard pass that was the reason
    // `execute()` was rewriting the array by hand in the first place.
    $answer = chatTurnReturning(canned([
        'summary' => 'הוספתי שדה.',
        'operations' => [[
            'action' => 'add',
            'after_ref' => 'b1',
            'block' => ['type' => 'text', 'name' => 'טלפון'],
        ]],
    ]));

    expect($answer['summary'])->toBe('הוספתי שדה.')
        ->and($answer['operations'])->toHaveCount(1)
        ->and($answer['operations'][0]['block']['name'] ?? null)->toBe('טלפון');
});

it('keeps every key the job reads, so a new one cannot be dropped in silence', function () {
    // The regression was structural rather than about any single field: the
    // return was assembled by hand, so adding a key to the schema left it
    // behind. This asserts the shape rather than the values.
    $answer = chatTurnReturning(canned());

    expect(array_keys($answer))->toEqualCanonicalizing([
        'intent',
        'summary',
        'answer',
        'limitations',
        'needs_conditional_logic',
        'operations',
        'form_title',
        'form_operations',
        'settings_operations',
        'notification_operations',
        'follow_ups',
        'document_import',
    ]);
});

it('rejects missing contract fields instead of treating an incomplete response as an answer', function () {
    $answer = canned();
    unset($answer['operations']);

    expect(fn () => chatTurnReturning($answer))->toThrow(UnexpectedValueException::class);
});

it('preserves an informational answer separately from the edit receipt', function () {
    $answer = chatTurnReturning(canned(['answer' => 'אפשר לשנות את כותרת השדה בהגדרות שלו.']));

    expect($answer['answer'])->toBe('אפשר לשנות את כותרת השדה בהגדרות שלו.');
});
