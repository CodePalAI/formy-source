<?php

use App\Service\AI\Prompts\Studio\CompileStudioPlanPrompt;
use App\Service\AI\Prompts\Studio\DisambiguateOccurrencesPrompt;
use App\Service\AI\Prompts\Studio\EditStudioFormSpecPrompt;
use App\Service\AI\Prompts\Studio\GenerateStudioFormSpecPrompt;
use App\Service\AI\Prompts\Studio\StudioCompileChangePrompt;
use App\Service\AI\Prompts\Studio\StudioDocumentAnswerPrompt;
use App\Service\AI\Prompts\Studio\StudioUnderstandPrompt;
use Tests\Helpers\OpenAiStream;
use Tests\Helpers\ScriptedCompleter;
use Tests\Helpers\StudioFakes;

/*
 * The usage log asks OpenAI for the usage of every streamed call
 * (stream_options.include_usage), and OpenAI then ends the stream with a
 * chunk that has no choices. Studio's calls are not streamed today. Even so,
 * each Studio prompt is answered here by such a stream, through the real
 * completer, and must come back exactly as answered.
 *
 * ScriptedCompleter answers every Studio scenario test the same way, so the
 * services that run these prompts read these streams in every one of their
 * tests too: the chat in StudioChatTest and StudioDocumentQuestionTest, the
 * plan compiler and the occurrences in StudioPlanTest, StudioGenericPlanTest
 * and StudioRunTest, the form generator in StudioGenerateTest.
 */

beforeEach(function () {
    StudioFakes::configure();
});

it('reads each Studio prompt\'s answer from a stream whose last chunk has no choices', function (Closure $prompt, array $answer) {
    $completer = new ScriptedCompleter(fn () => $answer);
    $built = $prompt();
    $built->setGptCompleter($completer);

    expect($built->execute())->toBe($answer);

    $chunks = OpenAiStream::chunks($completer->streams[0]);
    expect($completer->calls)->toBe(1)
        ->and($completer->requests)->toHaveCount(1)
        ->and($completer->requests[0]['stream'])->toBeTrue()
        ->and($completer->requests[0]['stream_options'])->toBe(['include_usage' => true])
        ->and($completer->requests[0]['response_format']['type'])->toBe('json_schema')
        ->and(end($chunks))->toMatchArray(['choices' => [], 'usage' => OpenAiStream::USAGE])
        ->and($completer->getInputTokens())->toBe(OpenAiStream::USAGE['prompt_tokens'])
        ->and($completer->getOutputTokens())->toBe(OpenAiStream::USAGE['completion_tokens']);
})->with([
    'chat: understanding a request' => [
        fn () => new StudioUnderstandPrompt('אילו טפסים מבקשים לשלוח בפקס?', [], null, []),
        StudioFakes::understood('question', ['search' => [StudioFakes::phrase('פקס')]]),
    ],
    'chat: compiling a change' => [
        fn () => new StudioCompileChangePrompt('החליפו את הפקס בוואטסאפ', [['op' => 'replace', 'find' => 'פקס', 'replace' => 'וואטסאפ']], '(none)'),
        StudioFakes::compiled([['id' => 'r1', 'type' => 'replace_text', 'find' => 'פקס', 'replace' => 'וואטסאפ']]),
    ],
    'chat: answering about a form' => [
        fn () => new StudioDocumentAnswerPrompt('מה צריך לצרף לבקשה?', [[
            'id' => 'd1', 'label' => 'טופס 972', 'title' => 'בקשה לקבלת מענק', 'truncated' => false,
            'text' => "בקשה לקבלת מענק\nיש לצרף צילום תעודת זהות ואישור מהבנק.",
        ]]),
        ['answer_he' => 'יש לצרף צילום תעודת זהות ואישור מהבנק [1].', 'quotes' => [['form' => 'd1', 'text' => 'יש לצרף צילום תעודת זהות ואישור מהבנק']]],
    ],
    'plan compiler' => [
        fn () => new CompileStudioPlanPrompt('החליפו את שם הארגון ואת הלוגו', ['document_ids' => [1, 2]], ['source' => 'index', 'terms' => []], 2),
        StudioFakes::planAnswer(),
    ],
    'occurrences' => [
        fn () => new DisambiguateOccurrencesPrompt('המוסד', 'הביטוח הלאומי', [
            ['id' => 'o1', 'pattern' => 'המוסד', 'before' => 'יש לפנות אל', 'match' => 'המוסד', 'after' => 'בכתב'],
            ['id' => 'o2', 'pattern' => 'המוסד', 'before' => 'לפי חוות דעת', 'match' => 'המוסד', 'after' => 'הרפואי'],
        ]),
        ['decisions' => [
            ['id' => 'o1', 'decision' => 'replace', 'class' => 'organisation', 'confidence' => 0.92],
            ['id' => 'o2', 'decision' => 'keep', 'class' => 'other', 'confidence' => 0.85],
        ]],
    ],
    'form generator: a new form' => [
        fn () => new GenerateStudioFormSpecPrompt(['language' => 'he'], [['role' => 'user', 'content' => 'טופס בקשה לאישור עבודה נוספת']]),
        ['spec' => ['title' => 'בקשה לאישור עבודה נוספת', 'sections' => [['title' => 'פרטי העובד', 'fields' => [
            ['type' => 'text', 'label' => 'שם משפחה', 'options' => [], 'check_digit' => null, 'width' => null],
            ['type' => 'id_number', 'label' => 'מספר זהות', 'options' => [], 'check_digit' => true, 'width' => null],
        ]]]], 'reply_he' => 'הכנתי טופס עם פרטי העובד.'],
    ],
    'form generator: an edit' => [
        fn () => new EditStudioFormSpecPrompt(['language' => 'he'], [['role' => 'user', 'content' => 'הוסיפו שדה טלפון']], 'בקשה לאישור עבודה נוספת: שם משפחה, מספר זהות'),
        ['ops' => [['op' => 'add_field', 'section' => 0, 'field' => ['type' => 'phone', 'label' => 'טלפון', 'options' => [], 'check_digit' => null, 'width' => 'half']]], 'reply_he' => 'הוספתי שדה טלפון.'],
    ],
]);
