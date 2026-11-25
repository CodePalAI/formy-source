<?php

use App\Service\AI\Prompts\Form\FormClarifications;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;

/**
 * @param  array<string, mixed>  $overrides
 */
function clarificationOption(array $overrides = []): array
{
    return array_merge([
        'label' => 'כן, עם חתימה דיגיטלית',
        'description' => 'הלקוח יחתום ישירות במסך לפני השליחה.',
        'recommended' => false,
        'instruction' => 'הוסף שדה חתימה בסוף הטופס',
        'undo_instruction' => null,
    ], $overrides);
}

/**
 * @param  array<string, mixed>  $overrides
 */
function clarificationQuestion(array $overrides = []): array
{
    return array_merge([
        'header' => 'חתימה',
        'question' => 'האם הלקוח צריך לחתום על ההצעה?',
        'kind' => 'choice',
        'multi_select' => false,
        'media_query' => null,
        'media_query_en' => null,
        'options' => [
            clarificationOption(['recommended' => true, 'instruction' => null]),
            clarificationOption(['label' => 'בלי חתימה', 'instruction' => 'הסר את שדה החתימה']),
        ],
    ], $overrides);
}

it('keeps a well formed question intact', function () {
    $result = FormClarifications::sanitize([clarificationQuestion()]);

    expect($result)->toHaveCount(1)
        ->and($result[0]['header'])->toBe('חתימה')
        ->and($result[0]['options'])->toHaveCount(2);
});

it('returns nothing when the model asked nothing', function () {
    expect(FormClarifications::sanitize([]))->toBe([])
        ->and(FormClarifications::sanitize(null))->toBe([])
        ->and(FormClarifications::sanitize('nope'))->toBe([]);
});

it('never returns more questions than the review screen can hold', function () {
    $result = FormClarifications::sanitize(array_fill(0, 9, clarificationQuestion()));

    expect($result)->toHaveCount(FormClarifications::MAX_QUESTIONS);
});

describe('the recommended answer', function () {
    it('promotes the first option when the model marked none', function () {
        $question = clarificationQuestion([
            'options' => [
                clarificationOption(['label' => 'ראשונה', 'instruction' => 'שנה משהו']),
                clarificationOption(['label' => 'שנייה']),
            ],
        ]);

        $result = FormClarifications::sanitize([$question]);

        expect($result[0]['options'][0]['recommended'])->toBeTrue()
            ->and($result[0]['options'][1]['recommended'])->toBeFalse();
    });

    it('keeps only the first when the model marked several', function () {
        $question = clarificationQuestion([
            'options' => [
                clarificationOption(['label' => 'ראשונה', 'recommended' => false]),
                clarificationOption(['label' => 'שנייה', 'recommended' => true]),
                clarificationOption(['label' => 'שלישית', 'recommended' => true]),
            ],
        ]);

        $result = FormClarifications::sanitize([$question]);
        $flags = array_column($result[0]['options'], 'recommended');

        expect($flags)->toBe([false, true, false]);
    });

    // The automatic mode applies the recommended answer without asking, and the
    // form already reflects it. An instruction left on it would undo the very
    // thing it describes.
    it('cannot carry an instruction', function () {
        $question = clarificationQuestion([
            'options' => [
                clarificationOption(['recommended' => true, 'instruction' => 'הוסף שדה חתימה']),
                clarificationOption(['label' => 'בלי חתימה', 'instruction' => 'הסר את שדה החתימה']),
            ],
        ]);

        $result = FormClarifications::sanitize([$question]);

        expect($result[0]['options'][0]['instruction'])->toBeNull()
            ->and($result[0]['options'][1]['instruction'])->toBe('הסר את שדה החתימה');
    });

    it('allows several on a multi-select, and still guarantees one', function () {
        $several = FormClarifications::sanitize([clarificationQuestion([
            'multi_select' => true,
            'options' => [
                clarificationOption(['label' => 'טלפון', 'recommended' => true]),
                clarificationOption(['label' => 'כתובת', 'recommended' => true]),
                clarificationOption(['label' => 'תעודת זהות', 'recommended' => false]),
            ],
        ])]);

        expect(array_column($several[0]['options'], 'recommended'))->toBe([true, true, false]);

        $none = FormClarifications::sanitize([clarificationQuestion([
            'multi_select' => true,
            'options' => [
                clarificationOption(['label' => 'טלפון', 'recommended' => false]),
                clarificationOption(['label' => 'כתובת', 'recommended' => false]),
            ],
        ])]);

        expect($none[0]['options'][0]['recommended'])->toBeTrue();
    });
});

describe('questions that cannot be shown', function () {
    it('drops one with too few options to be a choice', function () {
        $question = clarificationQuestion(['options' => [clarificationOption()]]);

        expect(FormClarifications::sanitize([$question]))->toBe([]);
    });

    // Whichever way it is answered the form stays as it is, so it is asking the
    // author to spend attention on nothing.
    it('drops one where no answer would change anything', function () {
        $question = clarificationQuestion([
            'options' => [
                clarificationOption(['recommended' => true, 'instruction' => null]),
                clarificationOption(['label' => 'אפשרות אחרת', 'instruction' => null]),
            ],
        ]);

        expect(FormClarifications::sanitize([$question]))->toBe([]);
    });

    it('drops one written in English, rather than failing the form', function () {
        $question = clarificationQuestion(['question' => 'Should the client sign the quote?']);

        expect(FormClarifications::sanitize([$question]))->toBe([]);
    });

    it('drops an English option but keeps a question that survives it', function () {
        $question = clarificationQuestion([
            'options' => [
                clarificationOption(['recommended' => true, 'instruction' => null]),
                clarificationOption(['label' => 'No signature', 'instruction' => 'הסר חתימה']),
                clarificationOption(['label' => 'חתימה של שני הצדדים', 'instruction' => 'הוסף חתימה שנייה']),
            ],
        ]);

        $result = FormClarifications::sanitize([$question]);

        expect($result[0]['options'])->toHaveCount(2)
            ->and(array_column($result[0]['options'], 'label'))
            ->toBe(['כן, עם חתימה דיגיטלית', 'חתימה של שני הצדדים']);
    });

    it('drops one with no question or no header', function () {
        expect(FormClarifications::sanitize([clarificationQuestion(['question' => '   '])]))->toBe([])
            ->and(FormClarifications::sanitize([clarificationQuestion(['header' => ''])]))->toBe([]);
    });
});

describe('field repair', function () {
    it('shortens a header that would not fit its chip', function () {
        $result = FormClarifications::sanitize([clarificationQuestion([
            'header' => 'כותרת ארוכה מדי בהרבה',
        ])]);

        expect(mb_strlen($result[0]['header']))->toBeLessThanOrEqual(FormClarifications::MAX_HEADER_CHARS);
    });

    // Fitting the chip is not the same as being readable in it. The original
    // repair cut at character 12 regardless of where the word ended, so
    // "אישור תשלומים" reached the author as the chip "אישור תשלומי" — a real
    // Hebrew word with its last letter removed, which reads as a typo by us
    // rather than as an abbreviation. The length assertion above passes on both
    // the broken and the fixed behaviour, which is how it survived.
    it('drops the last word rather than cutting it in half', function () {
        $cases = [
            'אישור תשלומים' => 'אישור',
            'פרטי יצירת קשר' => 'פרטי יצירת',
            'הצהרה בריאותית' => 'הצהרה',
            // The cut lands on the space here, so the preceding word is whole
            // and must be kept — backing off again would throw away a word that
            // fits.
            'חתימת הלקוח והטכנאי' => 'חתימת הלקוח',
        ];

        foreach ($cases as $header => $expected) {
            $result = FormClarifications::sanitize([clarificationQuestion(['header' => $header])]);

            expect($result[0]['header'])->toBe($expected);
        }
    });

    // A single word over the limit has no boundary to retreat to. Cutting it is
    // the lesser evil: an empty chip has no heading at all.
    it('still shortens a single word that cannot fit', function () {
        $result = FormClarifications::sanitize([clarificationQuestion([
            'header' => 'התקשרויותיהם',
        ])]);

        expect(mb_strlen($result[0]['header']))->toBeLessThanOrEqual(FormClarifications::MAX_HEADER_CHARS)
            ->and($result[0]['header'])->not->toBe('');
    });

    it('falls back to a plain choice for an unknown kind', function () {
        $result = FormClarifications::sanitize([clarificationQuestion(['kind' => 'hologram'])]);

        expect($result[0]['kind'])->toBe(FormClarifications::KIND_CHOICE);
    });

    // A search phrase on a question that is not answered with a picture is a
    // stray instruction to the photo picker, which would then open.
    it('keeps a photo search only on an image question', function () {
        $choice = FormClarifications::sanitize([clarificationQuestion([
            'media_query' => 'מצלמות אבטחה',
            'media_query_en' => 'security cameras',
        ])]);

        expect($choice[0]['media_query'])->toBeNull()
            ->and($choice[0]['media_query_en'])->toBeNull();

        $image = FormClarifications::sanitize([clarificationQuestion([
            'kind' => 'image',
            'media_query' => 'מצלמות אבטחה',
            'media_query_en' => 'security cameras',
        ])]);

        expect($image[0]['media_query'])->toBe('מצלמות אבטחה')
            ->and($image[0]['media_query_en'])->toBe('security cameras');
    });

    it('treats a blank instruction as no instruction', function () {
        $result = FormClarifications::sanitize([clarificationQuestion([
            'options' => [
                clarificationOption(['recommended' => true, 'instruction' => null]),
                clarificationOption(['label' => 'אפשרות', 'instruction' => '   ']),
                clarificationOption(['label' => 'אפשרות שנייה', 'instruction' => 'שנה משהו']),
            ],
        ])]);

        expect($result[0]['options'][1]['instruction'])->toBeNull();
    });
});

/**
 * A ticked-by-default answer on a multi-select describes something the form
 * already has, which makes it the one place where both directions matter.
 */
describe('an answer that starts ticked', function () {
    it('cannot re-apply itself when another answer is added', function () {
        // The single-select branch has always nulled this. The multi-select
        // branch did not, so ticking a second answer re-sent "add a phone
        // field" for a form that already had one.
        $result = FormClarifications::sanitize([clarificationQuestion([
            'multi_select' => true,
            'options' => [
                clarificationOption(['label' => 'טלפון', 'recommended' => true, 'instruction' => 'הוסף שדה טלפון']),
                clarificationOption(['label' => 'כתובת', 'instruction' => 'הוסף שדה כתובת']),
            ],
        ])]);

        expect($result[0]['options'][0]['instruction'])->toBeNull()
            ->and($result[0]['options'][1]['instruction'])->toBe('הוסף שדה כתובת');
    });

    it('keeps the instruction that takes it back out', function () {
        $result = FormClarifications::sanitize([clarificationQuestion([
            'multi_select' => true,
            'options' => [
                clarificationOption(['label' => 'טלפון', 'recommended' => true, 'instruction' => null, 'undo_instruction' => 'הסר את שדה הטלפון']),
                clarificationOption(['label' => 'כתובת', 'instruction' => 'הוסף שדה כתובת']),
            ],
        ])]);

        expect($result[0]['options'][0]['undo_instruction'])->toBe('הסר את שדה הטלפון');
    });

    // Nothing can be unticked when exactly one answer stands, so an undo there
    // would only be an instruction nobody can reach.
    it('has no undo on a single-choice question', function () {
        $result = FormClarifications::sanitize([clarificationQuestion([
            'options' => [
                clarificationOption(['recommended' => true, 'instruction' => null, 'undo_instruction' => 'הסר חתימה']),
                clarificationOption(['label' => 'בלי חתימה', 'instruction' => 'הסר את שדה החתימה']),
            ],
        ])]);

        expect(array_column($result[0]['options'], 'undo_instruction'))->toBe([null, null]);
    });

    it('is required by the schema, so the model is always asked for it', function () {
        $option = GenerateFormPrompt::buildJsonSchema()['properties']['clarifications']['items']
            ['properties']['options']['items'];

        expect($option['required'])->toContain('undo_instruction');
    });
});

/**
 * The questions travel inside the blueprint, through a pipeline built to judge
 * a form. These cover the two places that arrangement can go wrong.
 */
describe('inside the generation pipeline', function () {
    function promptForProcessing(): \App\Service\AI\Prompts\Form\GenerateFormPrompt
    {
        // Built without its constructor so no OpenAI client is created, then
        // given the presentation params the sanitizer reads. `processOutput()`
        // is pure beyond those two, which is what makes it testable at all.
        $prompt = (new ReflectionClass(\App\Service\AI\Prompts\Form\GenerateFormPrompt::class))
            ->newInstanceWithoutConstructor();

        $params = new ReflectionProperty($prompt, 'params');
        $params->setValue($prompt, ['presentation_style' => 'classic']);

        return $prompt;
    }

    function blueprintWithClarifications(array $clarifications): array
    {
        return [
            'title' => 'הצעת מחיר',
            'submit_button_text' => 'שליחת הצעה',
            'submitted_text' => 'ההצעה נשלחה.',
            'color' => '#3B82F6',
            'properties' => [
                ['type' => 'text', 'name' => 'שם מלא', 'ref' => 'full_name'],
            ],
            'clarifications' => $clarifications,
        ];
    }

    // A clarification question is the product asking the author something, so
    // an English one is useless to them however the form itself turned out.
    // `FormClarifications::sanitize()` drops it rather than letting it ride
    // along into the blueprint the guard grades.
    it('never lets an English question fail a Hebrew form', function () {
        $prompt = promptForProcessing();

        $blueprint = blueprintWithClarifications([
            clarificationQuestion([
                'options' => [
                    clarificationOption(['label' => 'Yes, with a signature', 'recommended' => true, 'instruction' => null]),
                    clarificationOption(['label' => 'No signature', 'instruction' => 'Remove the signature field']),
                ],
            ]),
        ]);

        $result = $prompt->processOutput($blueprint);

        expect($result['title'])->toBe('הצעת מחיר')
            ->and($result['properties'])->toHaveCount(1)
            ->and($result)->not->toHaveKey('clarifications');
    });

    // The review step branches on the key being there at all, so "no questions"
    // has to be an absent key rather than an empty list - otherwise the client
    // opens a review screen with nothing on it.
    it('omits the key entirely when there is nothing worth asking', function () {
        $prompt = promptForProcessing();

        expect($prompt->processOutput(blueprintWithClarifications([])))
            ->not->toHaveKey('clarifications');
    });

    it('carries a good question through the pipeline untouched', function () {
        $prompt = promptForProcessing();

        $result = $prompt->processOutput(blueprintWithClarifications([clarificationQuestion()]));

        expect($result['clarifications'])->toHaveCount(1)
            ->and($result['clarifications'][0]['question'])->toBe('האם הלקוח צריך לחתום על ההצעה?');
    });
});

/**
 * A generated form has to fit the plan it was generated on.
 *
 * Production showed what happens otherwise: an author on a thirty-field plan
 * received a larger form, hit the limit at save time, and spent one of their
 * conversational turns asking for their own form to be cut back down.
 */
describe('the plan field budget', function () {
    function promptWithParams(array $params): string
    {
        $prompt = (new ReflectionClass(\App\Service\AI\Prompts\Form\GenerateFormPrompt::class))
            ->newInstanceWithoutConstructor();

        (new ReflectionProperty($prompt, 'params'))->setValue($prompt, $params);
        (new ReflectionProperty($prompt, 'formPrompt'))->setValue($prompt, 'טופס יצירת קשר');

        $build = new ReflectionMethod($prompt, 'buildPrompt');

        return $build->invoke($prompt);
    }

    it('tells the generator the ceiling when the plan sets one', function () {
        $built = promptWithParams(['presentation_style' => 'classic', 'field_limit' => 30]);

        expect($built)->toContain('at most 30 questions')
            ->and($built)->toContain('Layout blocks (types starting with nf-) do not count');
    });

    // An unlimited plan should read exactly as it did before this existed, not
    // as a form with a very large budget it might try to spend.
    it('says nothing at all on a plan with no ceiling', function () {
        expect(promptWithParams(['presentation_style' => 'classic']))
            ->not->toContain('Size limit');
    });

    it('ignores a ceiling that is not a usable number', function () {
        foreach ([0, -5, 'thirty', null] as $bad) {
            expect(promptWithParams(['presentation_style' => 'classic', 'field_limit' => $bad]))
                ->not->toContain('Size limit');
        }
    });

    // A group is the cheap way to ask for several of something, but only if the
    // generator knows entries are free and children are not. Without this it
    // either avoids groups to save budget it is not spending, or spends the
    // budget on children it never counted and overshoots the plan.
    it('prices a repeatable group as itself plus each question inside it', function () {
        expect(promptWithParams(['presentation_style' => 'classic', 'field_limit' => 30]))
            ->toContain('repeatable group counts as itself plus each question inside it')
            ->toContain('Entries the');
    });

    // The budget is an instruction to the generator, never something the person
    // filling in the form should ever read about.
    it('keeps the limit out of respondent-facing copy', function () {
        expect(promptWithParams(['presentation_style' => 'classic', 'field_limit' => 30]))
            ->toContain('Never mention the limit, the plan or the count');
    });
});
