<?php

use App\Service\AI\AiAttachment;
use App\Service\AI\AiAttachmentMessage;
use App\Service\AI\FormChat\FormChatDocumentImport;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use App\Service\OpenAi\ConcurrentRequests;
use App\Service\OpenAi\GptCompleter;
use App\Service\OpenAi\InvalidStructuredResponseException;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;

uses(Tests\TestCase::class);

/**
 * A long document is read in parts, at the same time, and joined in order.
 *
 * These drive the whole reading - plan, parts, retries, join, report - with a
 * scripted model standing in for the provider. The fixture PDF carries "page
 * N" on each page; the script answers each call with one question per page
 * it was asked to transcribe, named for that page, so the joined form shows
 * exactly which pages made it and in what order.
 */
beforeEach(function () {
    Storage::fake();
    config([
        'services.openai.api_key' => 'test-key',
        'services.openai.document_model' => 'gpt-5.4',
        // No page tool: the plan counts pages from the bytes and sends each
        // part the whole file with its pages named, which is all these need.
        'services.openai.document_reading.qpdf_binary' => '',
        'services.openai.document_reading.max_pages' => 40,
        'services.openai.document_reading.max_parts' => 10,
    ]);
});

function partsAttachment(int $pages, string $name = 'intake.pdf'): AiAttachment
{
    $contents = DocumentFixtures::pdf($pages);
    $path = "ai-attachments/staging/7/{$pages}-{$name}";
    Storage::put($path, $contents);

    return new AiAttachment(md5($path), $name, 'application/pdf', strlen($contents), $path);
}

/** The pages a call was asked to transcribe, e.g. [3, 4]. */
function partsPagesOf(ScriptedCompleter $call): array
{
    $range = $call->attachmentAttribute('transcribe_pages');

    if ($range === null) {
        return range(1, (int) ($call->attachmentAttribute('page_count') ?? 2));
    }

    [$from, $to] = array_map('intval', explode('-', $range));

    return range($from, $to);
}

function partsQuestion(int $page): array
{
    return [
        'type' => 'text',
        'core' => ['ref' => "question_{$page}", 'name' => "שאלה מעמוד {$page}", 'required' => true],
    ];
}

/** One question per page, and a title when the call opens the document. */
function partsAnswer(ScriptedCompleter $call, array $extra = []): array
{
    $answer = [
        'properties' => array_map('partsQuestion', partsPagesOf($call)),
        'clarifications' => [],
    ];

    return $call->isContinuation() ? $answer + $extra : ['title' => 'טופס קליטה'] + $answer + $extra;
}

/**
 * @param  list<ScriptedCompleter>  $calls  filled with every part's completer, in the order they were made
 */
function partsPrompt(array $attachments, callable $script, ?array &$calls, array $params = [], string $formPrompt = ''): GenerateFormPrompt
{
    $calls = [];
    $prompt = new GenerateFormPrompt(formPrompt: $formPrompt, params: $params, attachments: $attachments);
    $prompt->setCompleterFactory(function (string $model) use ($script, &$calls) {
        return $calls[] = new ScriptedCompleter($script, $model);
    });

    return $prompt;
}

function partsNames(array $form): array
{
    return array_column($form['properties'], 'name');
}

it('reads every page of a long document, a page a part, and joins them in order', function () {
    $prompt = partsPrompt([partsAttachment(5)], fn (ScriptedCompleter $call) => partsAnswer($call), $calls);

    $form = $prompt->execute();

    expect(partsNames($form))->toBe(['שאלה מעמוד 1', 'שאלה מעמוד 2', 'שאלה מעמוד 3', 'שאלה מעמוד 4', 'שאלה מעמוד 5'])
        ->and($form['title'])->toBe('טופס קליטה')
        ->and($prompt->importReport())->toBeNull();

    expect($calls)->toHaveCount(5)
        ->and(array_map(fn ($call) => $call->attachmentAttribute('transcribe_pages'), $calls))->toBe(['1-1', '2-2', '3-3', '4-4', '5-5'])
        // Only the opening part is asked for the form's title and settings.
        ->and(array_map(fn ($call) => $call->isContinuation(), $calls))->toBe([false, true, true, true, true])
        ->and(array_keys($calls[1]->schema['properties']))->toBe(['properties', 'clarifications'])
        // Room to write a dense page of questions, and the time it takes to
        // write that much at the assumed pace - not less.
        ->and(array_unique(array_map(fn ($call) => $call->maxTokensAsked, $calls)))->toBe([14_000])
        ->and(array_unique(array_map(fn ($call) => $call->minimumTimeout(), $calls)))->toBe([310])
        ->and(GptCompleter::answerTokensWithin(310))->toBe(14_000)
        ->and(array_unique(array_map(fn ($call) => $call->reasoning, $calls)))->toBe(['low'])
        ->and(array_unique(array_map(fn ($call) => $call->model(), $calls)))->toBe(['gpt-5.4']);
});

it('tells each part what it is responsible for', function () {
    config(['services.openai.document_reading.max_parts' => 3]);
    $prompt = partsPrompt([partsAttachment(5)], fn (ScriptedCompleter $call) => partsAnswer($call), $calls, ['field_limit' => 30]);

    $prompt->execute();

    expect($calls[0]->userText())->toContain('This request reads part 1 of 3 of a long document')
        ->toContain('- attachment 1 ("intake.pdf"): pages 1-2 of 5')
        ->toContain('You read the opening pages')
        ->toContain('Transcribe all of it. Read every page to the last one')
        ->toContain('transcribe all of it, however many')
        ->not->toContain('drop the least useful ones');

    expect($calls[1]->userText())->toContain('This request reads part 2 of 3 of a long document')
        ->toContain('- attachment 1 ("intake.pdf"): pages 3-4 of 5')
        ->toContain('You are not the first part')
        ->toContain('page_count="5" pages_in_file="1-5" transcribe_pages="3-4"');
});

it('reads a short document in one call, with the prompt\'s own completer', function () {
    $attachments = [partsAttachment(2)];
    $prompt = partsPrompt($attachments, fn () => throw new RuntimeException('no parts expected'), $calls);
    $own = new ScriptedCompleter(fn (ScriptedCompleter $call) => partsAnswer($call));
    $prompt->setGptCompleter($own);

    $form = $prompt->execute();
    $content = $own->messages[0]['content'];
    $request = substr(end($content)['text'], strlen("<request>\n"), -strlen("\n</request>"));

    expect($calls)->toBe([])
        ->and($own->calls)->toBe(1)
        // As much as the longest wait can be expected to write; an answer
        // that needs more is read on from where it stopped.
        ->and($own->maxTokensAsked)->toBe(19_500)
        ->and($own->minimumTimeout())->toBe(420)
        ->and($own->isContinuation())->toBeFalse()
        // The same message a short document has always been sent.
        ->and($content)->toBe(AiAttachmentMessage::build($attachments, $request))
        ->and($own->userText())->not->toContain('This request reads part')
        ->and(partsNames($form))->toBe(['שאלה מעמוד 1', 'שאלה מעמוד 2']);
});

it('keeps a question a later part names the same way, and the formula that points at it', function () {
    config(['services.openai.document_reading.max_parts' => 2]);
    $prompt = partsPrompt([partsAttachment(4)], function (ScriptedCompleter $call) {
        $opening = ! $call->isContinuation();
        $blocks = [
            ['type' => 'number', 'core' => ['ref' => 'quantity', 'name' => $opening ? 'כמות מבוגרים' : 'כמות ילדים']],
            ['type' => 'computed', 'core' => ['ref' => 'total', 'name' => $opening ? 'סך מבוגרים' : 'סך ילדים'], 'formula' => '{quantity} * 2'],
        ];

        return ($opening ? ['title' => 'טופס הזמנה'] : []) + ['properties' => $blocks, 'clarifications' => []];
    }, $calls);

    $form = $prompt->execute();
    $byName = collect($form['properties'])->keyBy('name');

    expect(partsNames($form))->toBe(['כמות מבוגרים', 'סך מבוגרים', 'כמות ילדים', 'סך ילדים'])
        ->and($byName['סך מבוגרים']['formula'])->toBe('{' . $byName['כמות מבוגרים']['id'] . '} * 2')
        ->and($byName['סך ילדים']['formula'])->toBe('{' . $byName['כמות ילדים']['id'] . '} * 2');
});

it('does not leave an empty page where two parts meet', function () {
    config(['services.openai.document_reading.max_parts' => 2]);
    $prompt = partsPrompt([partsAttachment(4)], function (ScriptedCompleter $call) {
        $answer = partsAnswer($call);
        $break = ['type' => 'nf-page-break', 'core' => ['name' => 'המשך']];
        $answer['properties'] = $call->isContinuation()
            ? [$break, ...$answer['properties'], $break]
            : [...$answer['properties'], $break];

        return $answer;
    }, $calls, formPrompt: 'טופס רב-שלבי');

    $types = array_column($prompt->execute()['properties'], 'type');

    expect($types)->toBe(['text', 'text', 'nf-page-break', 'text', 'text']);
});

it('reads a failed part again in halves, and names the page that still failed', function () {
    config(['services.openai.document_reading.max_parts' => 3]);
    $prompt = partsPrompt([partsAttachment(5)], function (ScriptedCompleter $call) {
        $pages = $call->attachmentAttribute('transcribe_pages');

        if ($pages === '3-4' || $pages === '4-4') {
            throw new RuntimeException("part {$pages} timed out");
        }

        return partsAnswer($call);
    }, $calls);

    $form = $prompt->execute();

    expect(array_map(fn ($call) => $call->attachmentAttribute('transcribe_pages'), $calls))->toBe(['1-2', '3-4', '5-5', '3-3', '4-4'])
        ->and(partsNames($form))->toBe(['שאלה מעמוד 1', 'שאלה מעמוד 2', 'שאלה מעמוד 3', 'שאלה מעמוד 5'])
        ->and($prompt->importReport())->toBe([
            'pages_total' => 5,
            'pages_read' => 4,
            'missing' => [
                ['attachment' => 1, 'name' => 'intake.pdf', 'kind' => 'page', 'from' => 4, 'to' => 4, 'of' => 5, 'reason' => 'failed'],
            ],
        ]);
});

it('gives a single page that failed more room rather than fewer pages', function () {
    config(['services.openai.document_reading.max_parts' => 2]);
    $prompt = partsPrompt([partsAttachment(3)], function (ScriptedCompleter $call) {
        if ($call->attachmentAttribute('transcribe_pages') === '3-3' && $call->maxTokensAsked < 19_500) {
            throw new RuntimeException('ran out of answer');
        }

        return partsAnswer($call);
    }, $calls);

    $form = $prompt->execute();

    // Twice the room: two pages get no more than the longest first wait has
    // room for, and the page's last try may wait past it, as long as the
    // reading has left (FORMY-PHP-2X).
    expect(array_map(fn ($call) => [$call->attachmentAttribute('transcribe_pages'), $call->maxTokensAsked, $call->minimumTimeout()], $calls))
        ->toBe([['1-2', 19_500, 420], ['3-3', 14_000, 310], ['3-3', 28_000, 590]])
        ->and(partsNames($form))->toHaveCount(3)
        ->and($prompt->importReport())->toBeNull();
});

it('fails the request, so it is refunded, when the opening pages cannot be read', function () {
    $prompt = partsPrompt([partsAttachment(5)], function (ScriptedCompleter $call) {
        if (! $call->isContinuation()) {
            throw new RuntimeException('provider unavailable');
        }

        return partsAnswer($call);
    }, $calls);

    expect(fn () => $prompt->execute())->toThrow(RuntimeException::class, 'provider unavailable');
});

it('names the pages past the ceiling instead of stopping silently', function () {
    config(['services.openai.document_reading.max_pages' => 3]);
    $prompt = partsPrompt([partsAttachment(5)], fn (ScriptedCompleter $call) => partsAnswer($call), $calls);

    $form = $prompt->execute();

    expect(partsNames($form))->toHaveCount(3)
        ->and($prompt->importReport())->toBe([
            'pages_total' => 5,
            'pages_read' => 3,
            'missing' => [
                ['attachment' => 1, 'name' => 'intake.pdf', 'kind' => 'page', 'from' => 4, 'to' => 5, 'of' => 5, 'reason' => 'page_limit'],
            ],
        ]);
});

it('builds past the plan\'s question limit rather than cutting the document short', function () {
    $prompt = partsPrompt([partsAttachment(6)], function (ScriptedCompleter $call) {
        $answer = partsAnswer($call);
        $answer['properties'] = collect(partsPagesOf($call))->flatMap(fn (int $page) => array_map(
            fn (int $question) => ['type' => 'text', 'core' => ['ref' => "q_{$page}_{$question}", 'name' => "שאלה {$question} בעמוד {$page}"]],
            range(1, 8),
        ))->all();

        return $answer;
    }, $calls, ['field_limit' => 30]);

    expect($prompt->execute()['properties'])->toHaveCount(48);
});

/*
 * B-H12. A fourteen-page treatment agreement and health declaration was
 * imported twice on 19.10, and twice came back without pages 11-14: their
 * yes/no questions made each page a longer answer than its 14,000 tokens, and
 * a longer wait than its 155-210 seconds. The answer that ran out of tokens
 * was thrown away, and the page asked for again from the top with no more room.
 */

/** The page a one-page part transcribes. */
function cutOffPage(ScriptedCompleter $call): int
{
    return partsPagesOf($call)[0];
}

/** A health declaration's page: `$count` yes/no questions. */
function denseQuestions(int $page, int $count): array
{
    return array_map(static fn (int $number) => [
        'type' => 'select',
        'core' => ['ref' => "page_{$page}_question_{$number}", 'name' => "שאלה {$number} בעמוד {$page}", 'required' => true],
        'select' => ['options' => [['name' => 'כן', 'id' => 'כן'], ['name' => 'לא', 'id' => 'לא']]],
    ], range(1, $count));
}

/** How many blocks a call was told an earlier, cut-off answer had transcribed. */
function alreadyTranscribed(ScriptedCompleter $call): int
{
    return preg_match('/It had already transcribed\s+(\d+) blocks/', $call->userText(), $match) === 1 ? (int) $match[1] : 0;
}

/**
 * An answer holding `$questions`, cut off by its token ceiling part-way into
 * question `$cutInside` of them (counted from one) when that is given.
 */
function denseAnswer(ScriptedCompleter $call, array $questions, ?int $cutInside = null): array
{
    $answer = ['properties' => $questions, 'clarifications' => []];
    $answer = $call->isContinuation() ? $answer : ['title' => 'טופס קליטה'] + $answer;

    if ($cutInside !== null && isset($questions[$cutInside - 1])) {
        $json = json_encode($answer, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        $call->cutOffAfter(mb_strpos($json, '"' . $questions[$cutInside - 1]['core']['ref'] . '"'));
    }

    return $answer;
}

it('carries on from where a dense page\'s answer was cut off, and keeps every question once', function () {
    $prompt = partsPrompt([partsAttachment(3)], function (ScriptedCompleter $call) {
        if (cutOffPage($call) !== 2) {
            return partsAnswer($call);
        }

        $questions = denseQuestions(2, 12);

        // The first answer runs out of tokens inside question 6. The next
        // starts a step back, at question 5, and finishes the page.
        return alreadyTranscribed($call) === 0
            ? denseAnswer($call, $questions, cutInside: 6)
            : denseAnswer($call, array_slice($questions, 4));
    }, $calls);

    $form = $prompt->execute();

    expect(partsNames($form))->toBe([
        'שאלה מעמוד 1',
        ...array_map(static fn (int $number) => "שאלה {$number} בעמוד 2", range(1, 12)),
        'שאלה מעמוד 3',
    ])->and($prompt->importReport())->toBeNull();

    $resumed = $calls[3];

    expect($calls)->toHaveCount(4)
        ->and($calls[1]->cutOffs)->toBe([14_000])
        ->and($resumed->attachmentAttribute('transcribe_pages'))->toBe('2-2')
        ->and($resumed->isContinuation())->toBeTrue()
        ->and(alreadyTranscribed($resumed))->toBe(5)
        ->and($resumed->userText())->toContain('An earlier answer to this request was cut off before it finished')
        ->toContain('"select: שאלה 5 בעמוד 2"')
        ->toContain('Start with the block that comes right after the last one above');
});

it('reads a page again with more room when its answer was cut off before a single question', function () {
    $prompt = partsPrompt([partsAttachment(3)], function (ScriptedCompleter $call) {
        if (cutOffPage($call) === 2 && $call->maxTokensAsked < 19_500) {
            return denseAnswer($call, denseQuestions(2, 4), cutInside: 1);
        }

        return partsAnswer($call);
    }, $calls);

    $form = $prompt->execute();

    expect(partsNames($form))->toBe(['שאלה מעמוד 1', 'שאלה מעמוד 2', 'שאלה מעמוד 3'])
        ->and($prompt->importReport())->toBeNull()
        ->and(array_map(fn ($call) => [$call->attachmentAttribute('transcribe_pages'), $call->maxTokensAsked], $calls))
        ->toBe([['1-1', 14_000], ['2-2', 14_000], ['3-3', 14_000], ['2-2', 28_000]]);
});

it('reads a page that timed out again, and loses nothing', function () {
    $prompt = partsPrompt([partsAttachment(4)], function (ScriptedCompleter $call) {
        if (cutOffPage($call) === 3 && $call->maxTokensAsked < 19_500) {
            $call->timeOut();
        }

        return partsAnswer($call);
    }, $calls);

    $form = $prompt->execute();

    expect(partsNames($form))->toBe(['שאלה מעמוד 1', 'שאלה מעמוד 2', 'שאלה מעמוד 3', 'שאלה מעמוד 4'])
        ->and($prompt->importReport())->toBeNull()
        ->and(array_map(fn ($call) => $call->attachmentAttribute('transcribe_pages'), $calls))->toBe(['1-1', '2-2', '3-3', '4-4', '3-3'])
        // The first try waited as long as its answer could take to write.
        ->and($calls[2]->requests)->toHaveCount(1)
        ->and($calls[2]->requestTimeout())->toBe(310);
});

it('names the pages that never answered to the author, in Hebrew, as one range', function () {
    $prompt = partsPrompt([partsAttachment(5)], function (ScriptedCompleter $call) {
        if (in_array(cutOffPage($call), [3, 4], true)) {
            $call->timeOut();
        }

        return partsAnswer($call);
    }, $calls);

    $form = $prompt->execute();
    app()->setLocale('he');

    expect(partsNames($form))->toBe(['שאלה מעמוד 1', 'שאלה מעמוד 2', 'שאלה מעמוד 5'])
        ->and($prompt->importReport())->toBe([
            'pages_total' => 5,
            'pages_read' => 3,
            'missing' => [
                ['attachment' => 1, 'name' => 'intake.pdf', 'kind' => 'page', 'from' => 3, 'to' => 4, 'of' => 5, 'reason' => 'failed'],
            ],
        ])
        ->and(FormChatDocumentImport::gapLimitations($prompt->importReport()))->toBe([
            'עמודים 3–4 בקובץ "intake.pdf" לא נקראו, ולכן השאלות שבהם לא נוספו. אפשר לשלוח את הקובץ שוב ולבקש להוסיף רק את העמודים האלה.',
        ]);
});

it('names the question a page stopped at when the reading runs out before the page does', function () {
    $prompt = partsPrompt([partsAttachment(3)], function (ScriptedCompleter $call) {
        if (cutOffPage($call) !== 2) {
            return partsAnswer($call);
        }

        // Every answer runs out of tokens two questions further on.
        return denseAnswer($call, array_slice(denseQuestions(2, 40), alreadyTranscribed($call)), cutInside: 3);
    }, $calls);

    $form = $prompt->execute();
    app()->setLocale('he');

    expect(partsNames($form))->toBe([
        'שאלה מעמוד 1',
        ...array_map(static fn (int $number) => "שאלה {$number} בעמוד 2", range(1, 10)),
        'שאלה מעמוד 3',
    ])
        ->and($prompt->importReport())->toBe([
            'pages_total' => 3,
            'pages_read' => 2,
            'missing' => [
                ['attachment' => 1, 'name' => 'intake.pdf', 'kind' => 'page', 'from' => 2, 'to' => 2, 'of' => 3, 'reason' => 'partial', 'after' => 'שאלה 10 בעמוד 2'],
            ],
        ])
        ->and(FormChatDocumentImport::gapLimitations($prompt->importReport()))->toBe([
            'עמוד 2 בקובץ "intake.pdf" נקרא רק בחלקו: השאלות שאחרי "שאלה 10 בעמוד 2" לא נוספו. אפשר לשלוח את הקובץ שוב ולבקש להוסיף רק את השאלות האלה.',
        ]);
});

it('imports every page of a fourteen-page agreement whose health declaration outruns one answer a page', function () {
    config(['services.openai.document_reading.max_parts' => 20]);
    $prompt = partsPrompt([partsAttachment(14, 'הסכם טיפולים והצהרת בריאות.pdf')], function (ScriptedCompleter $call) {
        $page = cutOffPage($call);

        if ($page < 11) {
            return partsAnswer($call);
        }

        // Thirty yes/no questions a page: the first answer runs out inside
        // question 18, and the next carries on from there.
        $done = alreadyTranscribed($call);

        return denseAnswer($call, array_slice(denseQuestions($page, 30), $done), cutInside: $done === 0 ? 18 : null);
    }, $calls);

    $form = $prompt->execute();

    $expected = array_map(static fn (int $page) => "שאלה מעמוד {$page}", range(1, 10));
    foreach (range(11, 14) as $page) {
        foreach (range(1, 30) as $number) {
            $expected[] = "שאלה {$number} בעמוד {$page}";
        }
    }

    expect(partsNames($form))->toBe($expected)
        ->and($form['title'])->toBe('טופס קליטה')
        ->and($prompt->importReport())->toBeNull()
        ->and($calls)->toHaveCount(18)
        ->and(array_map(fn ($call) => $call->attachmentAttribute('transcribe_pages'), $calls))->toBe([
            ...array_map(static fn (int $page) => "{$page}-{$page}", range(1, 14)),
            '11-11', '12-12', '13-13', '14-14',
        ]);

    // No call was asked for more than its wait had room to write.
    foreach ($calls as $call) {
        expect($call->maxTokensAsked)->toBeLessThanOrEqual(GptCompleter::answerTokensWithin($call->minimumTimeout()));
    }
});

it('tries a short document again in one call, not in halves that would each read it whole', function () {
    $attachments = [partsAttachment(2)];
    $prompt = partsPrompt($attachments, fn () => throw new RuntimeException('no parts expected'), $calls);
    $own = new ScriptedCompleter(function (ScriptedCompleter $call) {
        if ($call->calls === 1) {
            $call->timeOut();
        }

        return partsAnswer($call);
    });
    $prompt->setGptCompleter($own);

    $form = $prompt->execute();

    expect($calls)->toBe([])
        ->and($own->calls)->toBe(2)
        ->and($own->attachmentAttribute('transcribe_pages'))->toBeNull()
        ->and($own->userText())->not->toContain('This request reads part')
        ->and(partsNames($form))->toBe(['שאלה מעמוד 1', 'שאלה מעמוד 2'])
        ->and($prompt->importReport())->toBeNull();
});

it('keeps at most ten calls in flight for one document, and still reads it a page a call', function (?int $configured, int $expected) {
    config(['services.openai.document_reading.max_parts' => 20]);
    if ($configured !== null) {
        config(['services.openai.document_reading.max_concurrent' => $configured]);
    }
    $inFlight = 0;
    $peak = 0;
    $prompt = partsPrompt([partsAttachment(14)], function (ScriptedCompleter $call) use (&$inFlight, &$peak) {
        $inFlight++;
        $peak = max($peak, $inFlight);
        // Every call the reading starts is under way until it yields here, so
        // the count is of the calls it lets run at once.
        ConcurrentRequests::sleep(1);
        $inFlight--;

        return partsAnswer($call);
    }, $calls);

    $form = $prompt->execute();

    expect($peak)->toBe($expected)
        ->and(array_map(fn ($call) => $call->attachmentAttribute('transcribe_pages'), $calls))
        ->toBe(array_map(static fn (int $page) => "{$page}-{$page}", range(1, 14)))
        ->and(partsNames($form))->toBe(array_map(static fn (int $page) => "שאלה מעמוד {$page}", range(1, 14)))
        ->and($prompt->importReport())->toBeNull();
})->with([
    'by default' => [null, 10],
    'as configured' => [3, 3],
]);

/*
 * FORMY-PHP-2X. On 07.11 a document read in one part spent its whole 19,500
 * token ceiling reasoning, in 101 seconds, and wrote nothing; asked again it
 * was answered in 22, and the form was built. The first try was logged as an
 * error all the same, and the second was given the same 19,500 tokens, though
 * it was meant to have twice the room: the 420-second ceiling on one call
 * held it to what the first had.
 */

/**
 * What the reading logs from here on, as [level, message] pairs - all but the
 * plan's warning that these tests run without a page tool.
 */
function partsLog(): ArrayObject
{
    $logged = new ArrayObject();
    Log::listen(static function (MessageLogged $message) use ($logged) {
        if (! str_starts_with($message->message, 'A long PDF could not be cut into pages')) {
            $logged[] = [$message->level, $message->message];
        }
    });

    return $logged;
}

/** The messages logged at `$level`. */
function partsLogged(ArrayObject $logged, string $level): array
{
    return array_values(array_map(
        static fn (array $entry) => $entry[1],
        array_filter($logged->getArrayCopy(), static fn (array $entry) => $entry[0] === $level),
    ));
}

const REASONED_ONCE_MORE = 'AI document part spent its token ceiling reasoning, asking once more';

it('asks a document read in one part once more, with more room, when its whole ceiling went on reasoning (FORMY-PHP-2X)', function () {
    $logged = partsLog();
    $prompt = partsPrompt([partsAttachment(2)], fn () => throw new RuntimeException('no parts expected'), $calls);
    $own = new ScriptedCompleter(function (ScriptedCompleter $call) {
        $answer = partsAnswer($call);
        if ($call->calls === 1) {
            $call->cutOffAfter(0);
        }

        return $answer;
    });
    $prompt->setGptCompleter($own);

    $form = $prompt->execute();

    expect($own->calls)->toBe(2)
        ->and($own->cutOffs)->toBe([19_500])
        // Twice its 24,000, as far as what is left of the reading can write.
        ->and($own->maxTokensAsked)->toBe(30_000)
        ->and($own->minimumTimeout())->toBe(630)
        // Asked again as itself, not as a continuation of nothing.
        ->and($own->userText())->not->toContain('An earlier answer to this request was cut off')
        ->and(partsNames($form))->toBe(['שאלה מעמוד 1', 'שאלה מעמוד 2'])
        ->and($prompt->importReport())->toBeNull()
        ->and(partsLogged($logged, 'error'))->toBe([])
        ->and(partsLogged($logged, 'warning'))->toBe([])
        ->and(partsLogged($logged, 'info'))->toBe([REASONED_ONCE_MORE]);
});

it('asks a part whose whole ceiling went on reasoning once more whole, not in halves', function () {
    config(['services.openai.document_reading.max_parts' => 3]);
    $logged = partsLog();
    $spent = false;
    $prompt = partsPrompt([partsAttachment(5)], function (ScriptedCompleter $call) use (&$spent) {
        $answer = partsAnswer($call);
        if ($call->attachmentAttribute('transcribe_pages') === '3-4' && ! $spent) {
            $spent = true;
            $call->cutOffAfter(0);
        }

        return $answer;
    }, $calls);

    $form = $prompt->execute();

    expect(array_map(fn ($call) => [$call->attachmentAttribute('transcribe_pages'), $call->maxTokensAsked], $calls))
        ->toBe([['1-2', 19_500], ['3-4', 19_500], ['5-5', 14_000], ['3-4', 30_000]])
        ->and(partsNames($form))->toBe(array_map(static fn (int $page) => "שאלה מעמוד {$page}", range(1, 5)))
        ->and($prompt->importReport())->toBeNull()
        ->and(partsLogged($logged, 'error'))->toBe([])
        ->and(partsLogged($logged, 'warning'))->toBe([])
        ->and(partsLogged($logged, 'info'))->toContain(REASONED_ONCE_MORE);
});

it('reports a part that reasoned its ceiling away twice once, as the page the import lost', function () {
    config(['services.openai.document_reading.max_parts' => 3]);
    $logged = partsLog();
    $prompt = partsPrompt([partsAttachment(5)], function (ScriptedCompleter $call) {
        $answer = partsAnswer($call);
        if ($call->attachmentAttribute('transcribe_pages') === '5-5') {
            $call->cutOffAfter(0);
        }

        return $answer;
    }, $calls);

    $form = $prompt->execute();

    expect(array_map(fn ($call) => $call->attachmentAttribute('transcribe_pages'), $calls))->toBe(['1-2', '3-4', '5-5', '5-5'])
        ->and(partsNames($form))->toHaveCount(4)
        ->and($prompt->importReport()['missing'])->toBe([
            ['attachment' => 1, 'name' => 'intake.pdf', 'kind' => 'page', 'from' => 5, 'to' => 5, 'of' => 5, 'reason' => 'failed'],
        ])
        ->and(partsLogged($logged, 'error'))->toBe([])
        ->and(partsLogged($logged, 'warning'))->toBe(['AI document import delivered without some parts'])
        ->and(array_count_values(partsLogged($logged, 'info'))[REASONED_ONCE_MORE])->toBe(1);
});

it('fails a document read in one part that reasoned its ceiling away twice, and leaves the report to the job', function () {
    $logged = partsLog();
    $prompt = partsPrompt([partsAttachment(2)], fn () => throw new RuntimeException('no parts expected'), $calls);
    $own = new ScriptedCompleter(function (ScriptedCompleter $call) {
        $call->cutOffAfter(0);

        return partsAnswer($call);
    });
    $prompt->setGptCompleter($own);

    // GenerateAiForm logs the failure it refunds, once, as an error.
    expect(fn () => $prompt->execute())->toThrow(InvalidStructuredResponseException::class, 'token ceiling');
    expect($own->calls)->toBe(2)
        ->and(partsLogged($logged, 'error'))->toBe([]);
});
