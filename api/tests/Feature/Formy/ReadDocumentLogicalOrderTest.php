<?php

use App\Service\AI\Prompts\Form\ReadFormDocumentPrompt;
use App\Service\OpenAi\GptCompleter;

/**
 * A power of attorney was uploaded and came back describing itself with its
 * brackets inside out - `הנני)נו( מסכים )מים(` - and with clauses labelled
 * `.2` and `.3`. The page is not wrong: Hebrew is printed after the bidi
 * algorithm has mirrored its brackets and moved a list marker's full stop to
 * the left of its digit, and the model transcribed the shapes it saw.
 *
 * Stored, that text is mirrored a *second* time on display, so the author got
 * a contract whose parentheses genuinely faced the wrong way. `HebrewLogical
 * Order` undoes it, and this is the proof that the read is actually wired
 * through it - a repair nothing calls fixes nothing.
 */
function documentReadReturning(array $answer): mixed
{
    $prompt = new ReadFormDocumentPrompt('%PDF-1.4 not really', 'application/pdf', 'יפוי-כח.pdf');

    $completer = Mockery::mock(GptCompleter::class);
    $completer->shouldReceive('setPurpose', 'setJsonSchema', 'setSystemMessage', 'useStreaming', 'setReasoningEffort', 'completeChat')
        ->andReturnSelf();
    $completer->shouldReceive('getArray')->andReturn($answer);

    $property = new ReflectionProperty($prompt, 'completer');
    $property->setAccessible(true);
    $property->setValue($prompt, $completer);

    return $prompt->execute();
}

/** The read as the model actually returned it, straight off the page. */
function asTranscribed(): array
{
    return [
        'title' => 'יפוי-כח',
        'summary' => 'טופס למתן ייפוי כוח לעורך דין )ולפעולה בהליך משפטי(.',
        'notes' => '',
        'fields' => [
            [
                'label' => 'הנני)נו( מסכים )מים( כי כל אחד ממרשי)נו( הנ"ל יהא רשאי להרשות כל עורך דין אחר)ים(',
                'type' => 'nf-text',
                'required' => false,
                'options' => [],
                'help' => 'ולראיה באתי )נו( על החתום',
            ],
            [
                'label' => 'במקרה של קטין ]שם הקטין ות.ז.[: .1',
                'type' => 'text',
                'required' => true,
                'options' => [],
                'help' => '',
            ],
            [
                'label' => '.2',
                'type' => 'text',
                'required' => false,
                'options' => [],
                'help' => '',
            ],
        ],
    ];
}

it('reads a mirrored Hebrew scan back into the order the document is written in', function () {
    $document = documentReadReturning(asTranscribed());

    expect($document['summary'])->toBe('טופס למתן ייפוי כוח לעורך דין (ולפעולה בהליך משפטי).')
        ->and($document['fields'][0]['label'])
        ->toBe('הנני(נו) מסכים (מים) כי כל אחד ממרשי(נו) הנ"ל יהא רשאי להרשות כל עורך דין אחר(ים)')
        ->and($document['fields'][0]['help'])->toBe('ולראיה באתי (נו) על החתום')
        ->and($document['fields'][1]['label'])->toBe('במקרה של קטין [שם הקטין ות.ז.]: 1.')
        ->and($document['fields'][2]['label'])->toBe('2.');
});

it('leaves the parts of the read that are not prose alone', function () {
    $document = documentReadReturning(asTranscribed());

    // The field types are an ASCII enum the generator matches on, and the
    // required flags decide whether a clause can be skipped. Neither was ever
    // printed on a page, so neither is the repair's business.
    expect(array_column($document['fields'], 'type'))->toBe(['nf-text', 'text', 'text'])
        ->and($document['fields'][1]['required'])->toBeTrue()
        ->and($document['fields'][2]['required'])->toBeFalse()
        ->and($document['title'])->toBe('יפוי-כח');
});

it('hands the generator a prompt with nothing mirrored left in it', function () {
    // The description is what the author reviews and what the form is built
    // from, so an artefact that survives to here becomes a field label.
    $formPrompt = ReadFormDocumentPrompt::toFormPrompt(documentReadReturning(asTranscribed()));

    expect($formPrompt)->toContain('הנני(נו) מסכים (מים)')
        ->and($formPrompt)->toContain('[שם הקטין ות.ז.]: 1.')
        ->and($formPrompt)->toContain('- 2. (text)')
        ->and($formPrompt)->not->toContain(')נו(')
        ->and($formPrompt)->not->toContain(']שם')
        ->and($formPrompt)->not->toContain('- .2');
});
