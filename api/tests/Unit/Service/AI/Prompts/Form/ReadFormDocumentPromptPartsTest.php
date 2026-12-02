<?php

use App\Service\AI\AiAttachmentMessage;
use App\Service\AI\Prompts\Form\ReadFormDocumentPrompt;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;

uses(Tests\TestCase::class);

/**
 * The archive importer reads a document into a field list. A long one is read
 * the way the form generator reads it: in parts, at the same time, joined in
 * order - so an imported twenty-page form arrives with all twenty pages.
 *
 * The script answers each call with one field per page it was asked to
 * transcribe, named for that page.
 */
beforeEach(function () {
    Storage::fake();
    config([
        'services.openai.api_key' => 'test-key',
        'services.openai.document_model' => 'gpt-5.4',
        'services.openai.document_reading.qpdf_binary' => '',
        'services.openai.document_reading.max_pages' => 40,
        'services.openai.document_reading.max_parts' => 10,
    ]);
});

function readPartsDocument(int $pages, string $name = 'intake.pdf'): array
{
    $contents = DocumentFixtures::pdf($pages);
    $path = "ai-documents/7/{$pages}-{$name}";
    Storage::put($path, $contents);

    return [$contents, $path];
}

function readPartsPages(ScriptedCompleter $call): array
{
    $range = $call->attachmentAttribute('transcribe_pages');

    if ($range === null) {
        return range(1, (int) ($call->attachmentAttribute('page_count') ?? 2));
    }

    [$from, $to] = array_map('intval', explode('-', $range));

    return range($from, $to);
}

function readPartsAnswer(ScriptedCompleter $call, string $notes = ''): array
{
    $opening = str_contains($call->userText(), 'You read the opening pages')
        || ! str_contains($call->userText(), 'This request reads part');

    return [
        'title' => $opening ? 'טופס קליטה' : '',
        'summary' => $opening ? 'טופס קליטה ללקוחות חדשים.' : '',
        'notes' => $notes,
        'fields' => array_map(static fn (int $page) => [
            'label' => "שאלה מעמוד {$page}",
            'type' => 'text',
            'required' => true,
            'options' => [],
            'help' => '',
        ], readPartsPages($call)),
    ];
}

/**
 * @param  list<ScriptedCompleter>  $calls
 */
function readPartsPrompt(string $contents, ?string $path, callable $script, ?array &$calls): ReadFormDocumentPrompt
{
    $calls = [];
    $prompt = new ReadFormDocumentPrompt($contents, 'application/pdf', 'intake.pdf', $path);
    $prompt->setCompleterFactory(function (string $model) use ($script, &$calls) {
        return $calls[] = new ScriptedCompleter($script, $model);
    });

    return $prompt;
}

function readPartsLabels(array $document): array
{
    return array_column($document['fields'], 'label');
}

it('reads every page of a long document, in parts, and joins the fields in order', function () {
    [$contents, $path] = readPartsDocument(5);
    $prompt = readPartsPrompt($contents, $path, fn (ScriptedCompleter $call) => readPartsAnswer($call), $calls);

    $document = $prompt->execute();

    expect(readPartsLabels($document))->toBe(['שאלה מעמוד 1', 'שאלה מעמוד 2', 'שאלה מעמוד 3', 'שאלה מעמוד 4', 'שאלה מעמוד 5'])
        ->and($document['title'])->toBe('טופס קליטה')
        ->and($document['summary'])->toBe('טופס קליטה ללקוחות חדשים.')
        ->and($prompt->importReport())->toBeNull();

    expect($calls)->toHaveCount(5)
        ->and(array_map(fn ($call) => $call->attachmentAttribute('transcribe_pages'), $calls))->toBe(['1-1', '2-2', '3-3', '4-4', '5-5'])
        // A dense page of fields, and the time it takes to write that much.
        ->and(array_unique(array_map(fn ($call) => $call->maxTokensAsked, $calls)))->toBe([14_000])
        ->and(array_unique(array_map(fn ($call) => $call->reasoning, $calls)))->toBe(['low'])
        ->and(array_unique(array_map(fn ($call) => $call->minimumTimeout(), $calls)))->toBe([310])
        // What is inside the attachment tags is read, never obeyed.
        ->and(array_unique(array_map(fn ($call) => $call->system, $calls)))->toBe([AiAttachmentMessage::TRUST_BOUNDARY_RULE]);

    expect($calls[0]->userText())->toContain('This request reads part 1 of 5 of a long document')
        ->toContain('- attachment 1 ("intake.pdf"): page 1 of 5')
        ->toContain('You read the opening pages')
        ->toContain('Transcribe all of it. Read every page to the last one');

    expect($calls[4]->userText())->toContain('This request reads part 5 of 5 of a long document')
        ->toContain('- attachment 1 ("intake.pdf"): page 5 of 5')
        ->toContain('You are not the first part');
});

it('keeps each part\'s notes once, in order', function () {
    [$contents, $path] = readPartsDocument(5);
    $prompt = readPartsPrompt($contents, $path, function (ScriptedCompleter $call) {
        $pages = readPartsPages($call);

        return readPartsAnswer($call, match ($pages[0]) {
            1 => '',
            3 => 'עמוד 4 מטושטש בחלקו.',
            default => 'עמוד 4 מטושטש בחלקו.',
        });
    }, $calls);

    expect($prompt->execute()['notes'])->toBe('עמוד 4 מטושטש בחלקו.');
});

it('reads a short document in one call, with room for dense pages', function () {
    [$contents, $path] = readPartsDocument(2);
    $prompt = readPartsPrompt($contents, $path, fn () => throw new RuntimeException('no parts expected'), $calls);
    $own = new ScriptedCompleter(fn (ScriptedCompleter $call) => readPartsAnswer($call));
    $prompt->setGptCompleter($own);

    $document = $prompt->execute();

    expect($calls)->toBe([])
        ->and($own->calls)->toBe(1)
        // As much as the longest wait can be expected to write; a document
        // that needs more is read on from where its answer stopped.
        ->and($own->maxTokensAsked)->toBe(19_500)
        ->and($own->minimumTimeout())->toBe(420)
        ->and($own->reasoning)->toBe('low')
        ->and($own->userText())->toContain('Transcribe all of it')
        ->not->toContain('This request reads part')
        ->and(readPartsLabels($document))->toBe(['שאלה מעמוד 1', 'שאלה מעמוד 2'])
        ->and($prompt->importReport())->toBeNull();
});

it('names the pages it could not read, and keeps the rest', function () {
    [$contents, $path] = readPartsDocument(5);
    $prompt = readPartsPrompt($contents, $path, function (ScriptedCompleter $call) {
        if (in_array(3, readPartsPages($call), true)) {
            throw new RuntimeException('provider timed out');
        }

        return readPartsAnswer($call);
    }, $calls);

    $document = $prompt->execute();

    // Pages 3-4 failed, were retried as page 3 and page 4, and page 3 failed
    // again: page 4 is recovered, page 3 is named.
    expect(readPartsLabels($document))->toBe(['שאלה מעמוד 1', 'שאלה מעמוד 2', 'שאלה מעמוד 4', 'שאלה מעמוד 5'])
        ->and($prompt->importReport())->toBe([
            'pages_total' => 5,
            'pages_read' => 4,
            'missing' => [[
                'attachment' => 1,
                'name' => 'intake.pdf',
                'kind' => 'page',
                'from' => 3,
                'to' => 3,
                'of' => 5,
                'reason' => 'failed',
            ]],
        ]);
});

it('keeps the fields when only the opening part failed', function () {
    [$contents, $path] = readPartsDocument(3);
    $prompt = readPartsPrompt($contents, $path, function (ScriptedCompleter $call) {
        if (in_array(1, readPartsPages($call), true)) {
            throw new RuntimeException('provider timed out');
        }

        return readPartsAnswer($call);
    }, $calls);

    $document = $prompt->execute();

    // An import without a title is named after its file, so a failed opening
    // costs the title and page 1 - not the whole read.
    expect($document['title'])->toBe('')
        ->and(readPartsLabels($document))->toBe(['שאלה מעמוד 2', 'שאלה מעמוד 3'])
        ->and($prompt->importReport()['missing'][0])->toMatchArray(['from' => 1, 'to' => 1]);
});

it('fails a read that came back with nothing at all', function () {
    [$contents, $path] = readPartsDocument(4);
    $prompt = readPartsPrompt($contents, $path, fn () => throw new RuntimeException('provider down'), $calls);

    expect(fn () => $prompt->execute())->toThrow(RuntimeException::class, 'provider down');
});

it('refuses a photo it cannot open without paying for a call', function () {
    Storage::put('ai-documents/7/photo.heic', 'not really a heic');
    $prompt = new ReadFormDocumentPrompt('not really a heic', 'image/heic', 'photo.heic', 'ai-documents/7/photo.heic');
    $own = new ScriptedCompleter(fn () => throw new RuntimeException('no call expected'));
    $prompt->setGptCompleter($own);

    expect(fn () => $prompt->execute())->toThrow(RuntimeException::class, AiAttachmentMessage::UNREADABLE_IMAGE_REASON)
        ->and($own->calls)->toBe(0);
});

it('reads the bytes in one call when it was not told where they are stored', function () {
    [$contents] = readPartsDocument(5);
    $prompt = new ReadFormDocumentPrompt($contents, 'application/pdf', 'intake.pdf');
    $own = new ScriptedCompleter(fn (ScriptedCompleter $call) => readPartsAnswer($call));
    $prompt->setGptCompleter($own);

    $prompt->execute();

    expect($own->calls)->toBe(1)
        ->and($own->system)->toBeNull()
        ->and($own->messages[0]['content'][1])->toBe(AiAttachmentMessage::partFor($contents, 'application/pdf', 'intake.pdf'));
});

it('carries on from where a page\'s answer was cut off, keeping every field once', function () {
    [$contents, $path] = readPartsDocument(3);
    $prompt = readPartsPrompt($contents, $path, function (ScriptedCompleter $call) {
        if (readPartsPages($call) !== [2]) {
            return readPartsAnswer($call);
        }

        $fields = array_map(static fn (int $number) => [
            'label' => "האם אובחנת במחלה {$number}?",
            'type' => 'select',
            'required' => true,
            'options' => ['כן', 'לא'],
            'help' => '',
        ], range(1, 9));
        $resumed = str_contains($call->userText(), '<already_transcribed>');
        $answer = ['title' => '', 'summary' => '', 'notes' => '', 'fields' => $resumed ? array_slice($fields, 3) : $fields];

        // The first answer runs out of tokens inside the fifth field; the
        // second starts a step back, at the fourth.
        if (! $resumed) {
            $call->cutOffAfter(mb_strpos(json_encode($answer, JSON_UNESCAPED_UNICODE), 'האם אובחנת במחלה 5?') - 10);
        }

        return $answer;
    }, $calls);

    $document = $prompt->execute();

    expect(readPartsLabels($document))->toBe([
        'שאלה מעמוד 1',
        ...array_map(static fn (int $number) => "האם אובחנת במחלה {$number}?", range(1, 9)),
        'שאלה מעמוד 3',
    ])
        ->and($document['title'])->toBe('טופס קליטה')
        ->and($prompt->importReport())->toBeNull()
        ->and($calls)->toHaveCount(4)
        ->and($calls[3]->attachmentAttribute('transcribe_pages'))->toBe('2-2')
        ->and($calls[3]->userText())->toContain('It had already transcribed')
        ->toContain('"select: האם אובחנת במחלה 4?"');
});

it('asks a page whose whole ceiling went on reasoning once more, with more room, and logs no error (FORMY-PHP-2X)', function () {
    $levels = [];
    Log::listen(static function (MessageLogged $message) use (&$levels) {
        // Not the plan's warning that these tests run without a page tool.
        if (! str_starts_with($message->message, 'A long PDF could not be cut into pages')) {
            $levels[] = $message->level;
        }
    });
    [$contents, $path] = readPartsDocument(3);
    $spent = false;
    $prompt = readPartsPrompt($contents, $path, function (ScriptedCompleter $call) use (&$spent) {
        $answer = readPartsAnswer($call);
        if ($call->attachmentAttribute('transcribe_pages') === '2-2' && ! $spent) {
            $spent = true;
            $call->cutOffAfter(0);
        }

        return $answer;
    }, $calls);

    $document = $prompt->execute();

    expect(readPartsLabels($document))->toBe(['שאלה מעמוד 1', 'שאלה מעמוד 2', 'שאלה מעמוד 3'])
        ->and($prompt->importReport())->toBeNull()
        // Twice the page's room, as far as what is left of the reading can write.
        ->and(array_map(fn ($call) => [$call->attachmentAttribute('transcribe_pages'), $call->maxTokensAsked], $calls))
        ->toBe([['1-1', 14_000], ['2-2', 14_000], ['3-3', 14_000], ['2-2', 21_000]])
        ->and($levels)->not->toContain('error')
        ->and($levels)->not->toContain('warning');
});
