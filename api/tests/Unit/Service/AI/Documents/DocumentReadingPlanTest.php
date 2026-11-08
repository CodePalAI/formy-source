<?php

use App\Service\AI\AiAttachment;
use App\Service\AI\AiAttachmentMessage;
use App\Service\AI\Documents\DocumentConversionLimits;
use App\Service\AI\Documents\DocumentReadingPlan;
use App\Service\AI\Documents\DocumentUnit;
use App\Service\AI\Documents\ImageTiler;
use App\Service\AI\Documents\PdfPageTool;
use App\Service\AI\DocxTextExtractor;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;

uses(Tests\TestCase::class);

beforeEach(function () {
    Storage::fake();
});

function planAttachment(string $name, string $mimeType, string $contents): AiAttachment
{
    $path = 'ai-attachments/staging/7/' . md5($name . $contents) . '-' . $name;
    Storage::put($path, $contents);

    return new AiAttachment(md5($path), $name, $mimeType, strlen($contents), $path);
}

function planQpdf(): PdfPageTool
{
    $tool = new PdfPageTool('qpdf');

    if (! $tool->available()) {
        test()->markTestSkipped('qpdf is not installed');
    }

    return $tool;
}

/**
 * The opening tags of the attachments in a message, e.g.
 * `<attachment index="1" filename="a.pdf" type="application/pdf" page_count="5">`.
 *
 * @return list<string>
 */
function planOpeningTags(array $message): array
{
    return array_values(array_map(
        static fn (array $part) => $part['text'],
        array_filter($message, static fn (array $part) => ($part['type'] ?? '') === 'text' && str_starts_with($part['text'], '<attachment ')),
    ));
}

/** @return list<array<string, mixed>> the file parts of a message */
function planFiles(array $message): array
{
    return array_values(array_filter($message, static fn (array $part) => ($part['type'] ?? '') === 'file'));
}

function planFilePages(array $filePart, PdfPageTool $tool): ?int
{
    $bytes = base64_decode(substr($filePart['file']['file_data'], strlen('data:application/pdf;base64,')));
    $path = tempnam(sys_get_temp_dir(), 'formy-plan-test-');
    file_put_contents($path, $bytes);

    try {
        return $tool->pageCount($path);
    } finally {
        @unlink($path);
    }
}

it('reads a short document in one call, exactly as before', function () {
    $attachments = [
        planAttachment('form.pdf', 'application/pdf', DocumentFixtures::pdf(2)),
    ];

    $plan = DocumentReadingPlan::for($attachments, pdf: new PdfPageTool(''));

    expect($plan->isSplit())->toBeFalse()
        ->and($plan->weight())->toBe(2)
        ->and($plan->messageFor($plan->parts()[0], 'Build it'))->toBe(AiAttachmentMessage::build($attachments, 'Build it'));
});

it('keeps two photos in one call, exactly as before', function () {
    $attachments = [
        planAttachment('page-1.jpg', 'image/jpeg', 'jpeg bytes one'),
        planAttachment('IMG_2.HEIC', 'image/heic', 'heic bytes'),
        planAttachment('page-2.jpg', 'image/jpeg', 'jpeg bytes two'),
    ];

    $plan = DocumentReadingPlan::for($attachments, pdf: new PdfPageTool(''));

    expect($plan->isSplit())->toBeFalse()
        ->and($plan->messageFor($plan->parts()[0], 'Build it'))->toBe(AiAttachmentMessage::build($attachments, 'Build it'));
});

it('reads a long document a page a part, up to the number of parts it may use', function () {
    $plan = DocumentReadingPlan::for(
        [planAttachment('agreement.pdf', 'application/pdf', DocumentFixtures::pdf(14))],
        pdf: new PdfPageTool(''),
    );
    $longer = DocumentReadingPlan::for(
        [planAttachment('handbook.pdf', 'application/pdf', DocumentFixtures::pdf(40))],
        pdf: new PdfPageTool(''),
    );

    expect(DocumentReadingPlan::DEFAULT_MAX_PARTS)->toBe(20)
        ->and(array_map(fn ($part) => $part->weight(), $plan->parts()))->toBe(array_fill(0, 14, 1))
        ->and($plan->describe($plan->parts()[10]->spans()))->toBe(['attachment 1 ("agreement.pdf"): page 11 of 14'])
        ->and(array_map(fn ($part) => $part->weight(), $longer->parts()))->toBe(array_fill(0, 20, 2));
});

it('deals a long PDF out into parts of about equal size, in order', function () {
    $plan = DocumentReadingPlan::for(
        [planAttachment('application.pdf', 'application/pdf', DocumentFixtures::pdf(5))],
        maxParts: 3,
        pdf: new PdfPageTool(''),
    );

    $parts = $plan->parts();

    expect($plan->isSplit())->toBeTrue()
        ->and(array_map(fn ($part) => $part->weight(), $parts))->toBe([2, 2, 1])
        ->and(array_map(fn ($part) => $part->first, $parts))->toBe([true, false, false])
        ->and(array_map(fn ($part) => $part->position, $parts))->toBe([0, 2, 4])
        ->and($plan->describe($parts[1]->spans()))->toBe(['attachment 1 ("application.pdf"): pages 3-4 of 5']);
});

it('never lets a long document become more than the configured number of calls', function () {
    $plan = DocumentReadingPlan::for(
        [planAttachment('handbook.pdf', 'application/pdf', DocumentFixtures::pdf(40))],
        maxParts: 10,
        pdf: new PdfPageTool(''),
    );

    expect(count($plan->parts()))->toBe(10)
        ->and(array_unique(array_map(fn ($part) => $part->weight(), $plan->parts())))->toBe([4])
        ->and($plan->omitted())->toBe([]);
});

it('sends each part only its own pages, with the page before for context', function () {
    $qpdf = planQpdf();
    $plan = DocumentReadingPlan::for(
        [planAttachment('application.pdf', 'application/pdf', DocumentFixtures::pdf(5))],
        maxParts: 3,
        pdf: $qpdf,
    );

    $first = $plan->messageFor($plan->parts()[0], 'Build it');
    $second = $plan->messageFor($plan->parts()[1], 'Build it');

    expect(planOpeningTags($first))->toBe([
        '<attachment index="1" filename="application.pdf" type="application/pdf" page_count="5" pages_in_file="1-2" transcribe_pages="1-2">',
    ])->and(planFilePages(planFiles($first)[0], $qpdf))->toBe(2);

    expect(planOpeningTags($second))->toBe([
        '<attachment index="1" filename="application.pdf" type="application/pdf" page_count="5" pages_in_file="2-4" transcribe_pages="3-4">',
    ])->and(planFilePages(planFiles($second)[0], $qpdf))->toBe(3)
        ->and(planFiles($second)[0]['file']['filename'])->toBe('application.pdf')
        ->and(end($second)['text'])->toBe("<request>\nBuild it\n</request>");

    $plan->dispose();
});

it('sends the whole file with the part named when there is no tool to cut it', function () {
    $plan = DocumentReadingPlan::for(
        [planAttachment('application.pdf', 'application/pdf', DocumentFixtures::pdf(5))],
        maxParts: 3,
        pdf: new PdfPageTool(''),
    );

    $message = $plan->messageFor($plan->parts()[2], 'Build it');

    expect(planOpeningTags($message))->toBe([
        '<attachment index="1" filename="application.pdf" type="application/pdf" page_count="5" pages_in_file="1-5" transcribe_pages="5-5">',
    ])->and(planFiles($message)[0]['file']['file_data'])->toBe('data:application/pdf;base64,' . base64_encode(DocumentFixtures::pdf(5)));
});

it('names the pages past the ceiling instead of dropping them silently', function () {
    $plan = DocumentReadingPlan::for(
        [
            planAttachment('part-a.pdf', 'application/pdf', DocumentFixtures::pdf(3)),
            planAttachment('part-b.pdf', 'application/pdf', DocumentFixtures::pdf(4)),
        ],
        maxPages: 5,
        pdf: new PdfPageTool(''),
    );

    expect($plan->weight())->toBe(5)
        ->and($plan->omitted())->toBe([
            ['attachment' => 1, 'kind' => DocumentUnit::PAGE, 'from' => 3, 'to' => 4, 'of' => 4, 'reason' => null],
        ])
        ->and($plan->describe($plan->omitted()))->toBe(['attachment 2 ("part-b.pdf"): pages 3-4 of 4']);
});

it('uses the same configured reading ceiling that the conversion UI receives', function () {
    config(['services.openai.document_reading.max_pages' => 3]);
    $plan = DocumentReadingPlan::configured([
        planAttachment('five-pages.pdf', 'application/pdf', DocumentFixtures::pdf(5)),
    ]);

    expect($plan->weight())->toBe(DocumentConversionLimits::toArray()['max_reading_units'])
        ->toBe(3)
        ->and($plan->omitted()[0])->toMatchArray(['kind' => DocumentUnit::PAGE, 'from' => 4, 'to' => 5]);
});

it('carries a file nobody can open along with the pages that can be read', function () {
    $plan = DocumentReadingPlan::for(
        [
            planAttachment('IMG_1.HEIC', 'image/heic', 'heic bytes'),
            planAttachment('form.pdf', 'application/pdf', DocumentFixtures::pdf(4)),
        ],
        maxParts: 2,
        pdf: new PdfPageTool(''),
    );

    expect($plan->weight())->toBe(4)
        ->and(count($plan->parts()))->toBe(2);

    $message = $plan->messageFor($plan->parts()[0], 'Build it');

    expect(planOpeningTags($message)[0])->toContain('index="1" filename="IMG_1.HEIC"')
        ->and(collect($message)->pluck('text')->filter()->implode(''))->toContain('unreadable="true" reason="HEIC and HEIF photos cannot be read.');
});

it('cuts a full-length screenshot into slices, each part with the slice before it', function () {
    if (! (gd_info()['PNG Support'] ?? false)) {
        $this->markTestSkipped('GD without PNG support');
    }

    $plan = DocumentReadingPlan::for(
        [planAttachment('screenshot.png', 'image/png', DocumentFixtures::screenshot(400, 4000))],
        maxParts: 3,
        pdf: new PdfPageTool(''),
        tiler: new ImageTiler(),
    );

    expect($plan->weight())->toBe(5)
        ->and(array_map(fn ($part) => $part->weight(), $plan->parts()))->toBe([2, 2, 1]);

    $second = $plan->messageFor($plan->parts()[1], 'Build it');
    $images = array_values(array_filter($second, fn ($part) => $part['type'] === 'image_url'));

    expect(planOpeningTags($second))->toBe([
        '<attachment index="1" filename="screenshot.png" type="image/png" slice_count="5" slices_attached="2-4" transcribe_slices="3-4">',
    ])->and($images)->toHaveCount(3)
        ->and($images[0]['image_url']['detail'])->toBe('high');
});

it('cuts a long Word document into stretches of text', function () {
    $paragraphs = [];
    for ($question = 1; $question <= 90; $question++) {
        $paragraphs[] = "שאלה {$question}: " . trim(str_repeat('נא לפרט את התשובה במלואה ', 4));
    }

    $plan = DocumentReadingPlan::for(
        [planAttachment('questionnaire.docx', DocxTextExtractor::MIME, DocumentFixtures::docx(...$paragraphs))],
        pdf: new PdfPageTool(''),
    );

    expect($plan->isSplit())->toBeTrue();

    $last = $plan->parts()[count($plan->parts()) - 1];
    $message = $plan->messageFor($last, 'Build it');
    $text = collect($message)->pluck('text')->filter()->implode("\n");
    $of = $last->spans()[0]['of'];

    expect(planOpeningTags($message)[0])->toContain("text_part_count=\"{$of}\"")
        ->and($text)->toContain('--- text part ' . ($last->spans()[0]['from'] - 1) . " of {$of} ---")
        ->and($text)->toContain("--- text part {$of} of {$of} ---")
        ->and($text)->toContain('שאלה 90:');
});

it('deletes its temporary copies when disposed', function () {
    $plan = DocumentReadingPlan::for(
        [planAttachment('application.pdf', 'application/pdf', DocumentFixtures::pdf(5))],
        pdf: new PdfPageTool(''),
    );

    // Parallel test processes share the temp directory, so check only this plan's own copies.
    $copies = (new ReflectionProperty(DocumentReadingPlan::class, 'temporaryFiles'))->getValue($plan);

    expect($copies)->toHaveCount(1)
        ->and(basename($copies[0]))->toStartWith('formy-ai-document-')
        ->and($copies[0])->toBeFile();

    $plan->dispose();

    expect($copies[0])->not->toBeFile();
});

it('reports missing neighbours as one range, and a page read up to a point with where it stopped', function () {
    $plan = DocumentReadingPlan::for(
        [planAttachment('agreement.pdf', 'application/pdf', DocumentFixtures::pdf(14))],
        maxPages: 13,
        pdf: new PdfPageTool(''),
    );
    $parts = $plan->parts();

    expect($plan->gapReport([$parts[10], $parts[11]], [[$parts[8], 'האם אובחנת במחלת לב?']]))->toBe([
        'pages_total' => 14,
        'pages_read' => 10,
        'missing' => [
            ['attachment' => 1, 'name' => 'agreement.pdf', 'kind' => 'page', 'from' => 9, 'to' => 9, 'of' => 14, 'reason' => 'partial', 'after' => 'האם אובחנת במחלת לב?'],
            ['attachment' => 1, 'name' => 'agreement.pdf', 'kind' => 'page', 'from' => 11, 'to' => 12, 'of' => 14, 'reason' => 'failed'],
            ['attachment' => 1, 'name' => 'agreement.pdf', 'kind' => 'page', 'from' => 14, 'to' => 14, 'of' => 14, 'reason' => 'page_limit'],
        ],
    ])->and($plan->gapReport([]))->toBe([
        'pages_total' => 14,
        'pages_read' => 13,
        'missing' => [
            ['attachment' => 1, 'name' => 'agreement.pdf', 'kind' => 'page', 'from' => 14, 'to' => 14, 'of' => 14, 'reason' => 'page_limit'],
        ],
    ]);
});
