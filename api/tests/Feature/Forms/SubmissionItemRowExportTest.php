<?php

use App\Service\Forms\SubmissionExportWorkDirectory;
use App\Service\Forms\SubmissionExportWriter;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Storage;
use PhpOffice\PhpSpreadsheet\IOFactory;

/**
 * Exporting one row per line item.
 *
 * The case behind it: an invoice split across three budget lines has to be
 * filterable and summable one line at a time. A single cell reading
 * "סעיף: א, סכום: 100 | סעיף: ב, סכום: 200" cannot be pivoted, and a pivot is
 * what the report is for.
 *
 * The rule underneath every test here is that nobody gets this by accident.
 * An export that does not ask for it produces exactly the file it always has,
 * down to the column count — owners have scripts and pivot tables pointed at
 * that file, and quietly changing its shape would break them without a word.
 */
beforeEach(function () {
    $this->exportWorkRoot = Storage::fake('item-export-tests')->path('generation');
    File::ensureDirectoryExists($this->exportWorkRoot);
    app()->instance(SubmissionExportWorkDirectory::class, new SubmissionExportWorkDirectory($this->exportWorkRoot));

    $this->itemUser = $this->actingAsProUser();
    $this->itemWorkspace = $this->createUserWorkspace($this->itemUser);
    $this->itemForm = $this->createForm($this->itemUser, $this->itemWorkspace, [
        'properties' => [
            ['id' => 'supplier', 'name' => 'ספק', 'type' => 'text'],
            [
                'id' => 'lines',
                'name' => 'סעיפים תקציביים',
                'type' => 'repeater',
                'repeater' => ['fields' => [
                    ['id' => 'budget', 'name' => 'סעיף תקציבי', 'type' => 'text'],
                    ['id' => 'amount', 'name' => 'סכום', 'type' => 'number'],
                ]],
            ],
            ['id' => 'note', 'name' => 'הערה', 'type' => 'text'],
        ],
    ]);
});

function itemExportColumns(): array
{
    return ['supplier' => true, 'lines' => true, 'note' => true];
}

function itemExportCsv($test, ?string $groupId, array $columns = null): array
{
    $artifact = app(SubmissionExportWriter::class)->write(
        $test->itemForm,
        $columns ?? itemExportColumns(),
        [],
        'csv',
        null,
        'all',
        null,
        null,
        $groupId,
    );

    $rows = array_map('str_getcsv', array_filter(explode("\n", trim(file_get_contents($artifact['path'])))));
    File::deleteDirectory($artifact['directory']);

    // Strip the UTF-8 BOM the reader would otherwise see on the first header.
    $rows[0][0] = ltrim($rows[0][0], "\xEF\xBB\xBF");

    return $rows;
}

function itemNumberHeader(): string
{
    return trans('messages.form_submission.export_item_number_header');
}

function itemExportSubmission($test, array $data): void
{
    $test->itemForm->submissions()->create(['data' => $data, 'status' => 'completed']);
}

it('splits one invoice into a row per budget line', function () {
    itemExportSubmission($this, [
        'supplier' => 'מרכז החינוך',
        'note' => 'חשבונית 4471',
        'lines' => [
            ['budget' => 'א', 'amount' => 100],
            ['budget' => 'ב', 'amount' => 100],
            ['budget' => 'ג', 'amount' => 100],
        ],
    ]);

    $rows = itemExportCsv($this, 'lines');

    // One header plus three lines.
    expect($rows)->toHaveCount(4);

    $header = $rows[0];
    expect($header)->toContain('סעיפים תקציביים - סעיף תקציבי');
    expect($header)->toContain('סעיפים תקציביים - סכום');

    // The group's own summary column is gone: it has been replaced by the
    // questions inside it, in the place it held.
    expect($header)->not->toContain('סעיפים תקציביים');

    $budget = array_search('סעיפים תקציביים - סעיף תקציבי', $header, true);
    expect(array_column(array_slice($rows, 1), $budget))->toBe(['א', 'ב', 'ג']);

    // Every row carries the shared answers, because a row holding only an
    // amount cannot be read on its own.
    $supplier = array_search('ספק', $header, true);
    expect(array_column(array_slice($rows, 1), $supplier))->toBe(['מרכז החינוך', 'מרכז החינוך', 'מרכז החינוך']);
});

it('says which response a row belongs to and where it sits in it', function () {
    itemExportSubmission($this, [
        'supplier' => 'ספק',
        'lines' => [['budget' => 'א'], ['budget' => 'ב']],
    ]);

    $rows = itemExportCsv($this, 'lines');
    $header = $rows[0];

    // The response id already repeats on every row, so it is the reference —
    // adding a second column meaning the same thing would only be one more
    // thing to explain.
    $id = array_search('id', $header, true);
    expect($id)->toBe(0);
    expect($rows[1][$id])->toBe($rows[2][$id]);

    // The item number is what tells a genuine duplicate from line two of two.
    $number = array_search(itemNumberHeader(), $header, true);
    expect($number)->toBe(1);
    expect(array_column(array_slice($rows, 1), $number))->toBe(['1', '2']);
});

it('still exports a response whose group is empty', function () {
    itemExportSubmission($this, ['supplier' => 'ספק בלי סעיפים', 'lines' => []]);
    itemExportSubmission($this, ['supplier' => 'ספק עם סעיף', 'lines' => [['budget' => 'א']]]);

    $rows = itemExportCsv($this, 'lines');
    $header = $rows[0];
    $supplier = array_search('ספק', $header, true);
    $number = array_search(itemNumberHeader(), $header, true);

    // Dropping it would delete a real response from the report, and the owner
    // would find out from a total that came up short.
    expect(array_column(array_slice($rows, 1), $supplier))->toContain('ספק בלי סעיפים');

    // Blank rather than 1, so "no line items" reads differently from "line one
    // of one".
    $empty = collect(array_slice($rows, 1))->firstWhere($supplier, 'ספק בלי סעיפים');
    expect($empty[$number])->toBe('');
});

it('leaves an export that did not ask for it exactly as it was', function () {
    itemExportSubmission($this, [
        'supplier' => 'ספק',
        'lines' => [['budget' => 'א', 'amount' => 100], ['budget' => 'ב', 'amount' => 200]],
    ]);

    $rows = itemExportCsv($this, null);

    // One row, and the group still one summary cell holding its flattened
    // text. Owners have scripts pointed at this shape.
    expect($rows)->toHaveCount(2);
    expect($rows[0])->toContain('סעיפים תקציביים');
    expect($rows[0])->not->toContain(itemNumberHeader());

    $group = array_search('סעיפים תקציביים', $rows[0], true);
    expect($rows[1][$group])->toContain('סעיף תקציבי: א');
    expect($rows[1][$group])->toContain('סעיף תקציבי: ב');
});

it('exports only the fields the owner selected, plus the group they split by', function () {
    itemExportSubmission($this, [
        'supplier' => 'ספק',
        'note' => 'לא נבחר',
        'lines' => [['budget' => 'א']],
    ]);

    $rows = itemExportCsv($this, 'lines', ['supplier' => true, 'lines' => true, 'note' => false]);

    expect($rows[0])->not->toContain('הערה');
    expect($rows[0])->toContain('ספק');
    expect($rows[0])->toContain('סעיפים תקציביים - סעיף תקציבי');
});

it('refuses to silently drop an answer the header cannot hold', function () {
    itemExportSubmission($this, ['lines' => [['budget' => 'א']]]);

    // An answer under a question id the export's frozen header has no column
    // for. A file that looks complete without it is worse than one that
    // failed, so the export stops and says so.
    itemExportSubmission($this, ['lines' => [['budget' => 'ב', 'newcomer' => 'ערך שאין לו עמודה']]]);

    expect(fn () => itemExportCsv($this, 'lines'))->toThrow(RuntimeException::class);
});

it('keeps a renamed question in its own column', function () {
    itemExportSubmission($this, ['lines' => [['budget' => 'א', 'amount' => 100]]]);

    $this->itemForm->update([
        'properties' => collect($this->itemForm->properties)->map(function ($property) {
            if ($property['id'] === 'lines') {
                $property['repeater']['fields'][1]['name'] = 'סכום בשקלים';
            }

            return $property;
        })->all(),
    ]);

    $this->itemForm->refresh();
    $rows = itemExportCsv($this, 'lines');

    // Values are matched by id, so a new label is just a new header — not a
    // reason to make the owner start the export again.
    expect($rows[0])->toContain('סעיפים תקציביים - סכום בשקלים');
    $amount = array_search('סעיפים תקציביים - סכום בשקלים', $rows[0], true);
    expect($rows[1][$amount])->toBe('100');
});

it('writes amounts as numbers in Excel so the column can be summed', function () {
    itemExportSubmission($this, [
        'supplier' => 'ספק',
        'lines' => [['budget' => 'א', 'amount' => 100], ['budget' => 'ב', 'amount' => 250]],
    ]);

    $artifact = app(SubmissionExportWriter::class)->write(
        $this->itemForm,
        itemExportColumns(),
        [],
        'xlsx',
        null,
        'all',
        null,
        null,
        'lines',
    );

    $sheet = IOFactory::load($artifact['path'])->getActiveSheet();
    $header = [];
    foreach ($sheet->getRowIterator(1, 1) as $row) {
        foreach ($row->getCellIterator() as $cell) {
            $header[] = $cell->getValue();
        }
    }

    $amount = array_search('סעיפים תקציביים - סכום', $header, true) + 1;

    expect($sheet->getCell([$amount, 2])->getValue())->toBe(100);
    expect($sheet->getCell([$amount, 3])->getValue())->toBe(250);

    // Three rows: one header, two line items.
    expect($sheet->getHighestRow())->toBe(3);

    File::deleteDirectory($artifact['directory']);
});

it('keeps an identifier typed into an amount column as text in Excel', function () {
    // The counterpart to summing: `0044718` is an invoice number someone has to
    // match by eye, and a spreadsheet that helpfully makes it `44718` has
    // destroyed it. The rule is shared with the Google Sheets integration, so
    // the two reports an owner can produce from one response agree.
    itemExportSubmission($this, [
        'supplier' => 'ספק',
        'lines' => [['budget' => 'א', 'amount' => '0044718'], ['budget' => 'ב', 'amount' => '250']],
    ]);

    $artifact = app(SubmissionExportWriter::class)->write(
        $this->itemForm,
        itemExportColumns(),
        [],
        'xlsx',
        null,
        'all',
        null,
        null,
        'lines',
    );

    $sheet = IOFactory::load($artifact['path'])->getActiveSheet();
    $header = [];
    foreach ($sheet->getRowIterator(1, 1) as $row) {
        foreach ($row->getCellIterator() as $cell) {
            $header[] = $cell->getValue();
        }
    }

    $amount = array_search('סעיפים תקציביים - סכום', $header, true) + 1;

    expect($sheet->getCell([$amount, 2])->getValue())->toBe('0044718');
    expect($sheet->getCell([$amount, 3])->getValue())->toBe(250);

    File::deleteDirectory($artifact['directory']);
});

it('ignores an item-row request for a group the form no longer has', function () {
    itemExportSubmission($this, ['supplier' => 'ספק', 'lines' => [['budget' => 'א']]]);

    // The owner gets their responses in the ordinary shape rather than an
    // error: the responses are the part they cannot recreate.
    $rows = itemExportCsv($this, 'a-group-that-was-deleted');

    expect($rows)->toHaveCount(2);
    expect($rows[0])->not->toContain(itemNumberHeader());
});

it('splits the download the owner actually asked for', function () {
    itemExportSubmission($this, [
        'supplier' => 'מרכז החינוך',
        'lines' => [['budget' => 'א', 'amount' => 100], ['budget' => 'ב', 'amount' => 200]],
    ]);

    $response = $this->postJson(route('open.forms.submissions.export', [
        'form' => $this->itemForm,
        'columns' => itemExportColumns(),
        'row_mode' => 'items',
        'repeater_field_id' => 'lines',
    ]));

    $response->assertSuccessful();

    ob_start();
    $response->sendContent();
    $body = ob_get_clean();

    $rows = array_filter(explode("\n", trim($body)));
    expect($rows)->toHaveCount(3);
});

it('refuses one row per item for formats that cannot hold a table', function () {
    itemExportSubmission($this, ['lines' => [['budget' => 'א']]]);

    foreach (['json', 'pdf_zip', 'attachments_zip'] as $format) {
        $this->postJson(route('open.forms.submissions.export', [
            'form' => $this->itemForm,
            'columns' => itemExportColumns(),
            'format' => $format,
            'row_mode' => 'items',
            'repeater_field_id' => 'lines',
        ]))->assertStatus(422)->assertJsonValidationErrors('row_mode');
    }
});

it('will not split by a field that is not a repeatable group', function () {
    itemExportSubmission($this, ['supplier' => 'ספק']);

    $this->postJson(route('open.forms.submissions.export', [
        'form' => $this->itemForm,
        'columns' => itemExportColumns(),
        'row_mode' => 'items',
        'repeater_field_id' => 'supplier',
    ]))->assertStatus(422)->assertJsonValidationErrors('repeater_field_id');
});

it('asks which group to split by rather than guessing', function () {
    itemExportSubmission($this, ['lines' => [['budget' => 'א']]]);

    // A form can hold more than one group; picking one for the owner would
    // silently produce a different report than the one they wanted.
    $this->postJson(route('open.forms.submissions.export', [
        'form' => $this->itemForm,
        'columns' => itemExportColumns(),
        'row_mode' => 'items',
    ]))->assertStatus(422)->assertJsonValidationErrors('repeater_field_id');
});
