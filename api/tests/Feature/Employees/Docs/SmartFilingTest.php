<?php

use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeFile;
use App\Models\Employees\EmployeeFilePage;
use App\Service\Employees\Files\AiPageReader;
use Illuminate\Http\UploadedFile;
use Tests\Feature\Employees\Docs\DocsFakes;
use Tests\Feature\Employees\EmployeesFixtures as F;

/*
 * Smart filing: a combined scan is split into pages and each page proposed
 * into the hire's file, first by Hebrew text rules and then (when there is a
 * key) by a vision model. Unsure pages stay unfiled; AI being off or down is
 * never an error. Accepting the proposal hands in the items it fills.
 */

beforeEach(function () {
    config(['employees.portal.misses_per_minute' => 1000]);
    DocsFakes::storage();

    [$this->owner, $this->workspace] = F::workspace($this);
    $this->case = F::sent(F::case($this->workspace, $this->owner, ['full_name' => 'נועה לוי', 'id_number' => '123456782']));
    $this->token = F::token($this->case);
});

/** A bundle of `count($texts)` pages; a null text is a page the browser could not read. */
function docsBundle($test, array $texts, bool $portal = true): EmployeeFile
{
    $pages = [];
    foreach ($texts as $i => $text) {
        $pages[] = array_filter([
            'image' => UploadedFile::fake()->createWithContent("p{$i}.jpg", DocsFakes::jpeg(400, 560)),
            'text' => $text,
        ], fn ($v) => $v !== null);
    }
    $data = ['file' => UploadedFile::fake()->createWithContent('הכול.pdf', DocsFakes::pdfBytes(count($texts))), 'pages' => $pages];

    $response = $portal
        ? $test->post(route('employee-portal.bundle.store', ['token' => $test->token]), $data, ['Accept' => 'application/json'])
        : $test->post(route('employees.cases.files.store', ['workspace' => $test->workspace->id, 'case' => $test->case->id]), $data + ['intent' => 'bundle'], ['Accept' => 'application/json']);
    $response->assertCreated();

    return EmployeeFile::query()->findOrFail($response->json('file.id'));
}

function docsPages(EmployeeFile $file)
{
    return EmployeeFilePage::query()->where('file_id', $file->id)->orderBy('page_number')->get();
}

it('files pages by their Hebrew text when there is no AI', function () {
    DocsFakes::ai(available: false);
    $other = F::validId(7654321);

    $file = docsBundle($this, [
        'בנק לאומי אישור ניהול חשבון בעל החשבון נועה לוי סניף 812 מספר חשבון 123456',
        'משטרת ישראל אישור לפי החוק למניעת העסקה של עברייני מין במוסדות מסוימים',
        "מדינת ישראל תעודת זהות מספר זהות {$other} תאריך הנפקה",
        'קבלה על רכישת מקרר',
    ]);

    $pages = docsPages($file);
    expect($file->refresh()->status)->toBe(EmployeeFile::STATUS_FILED)
        ->and($pages[0]->item_id)->toBe(F::item($this->case, 'bank')->id)
        ->and($pages[0]->classification['source'])->toBe(EmployeeFilePage::SOURCE_TEXT)
        ->and($pages[0]->extracted)->toMatchArray(['bank_name' => 'בנק לאומי', 'branch' => '812', 'account' => '123456'])
        ->and($pages[1]->item_id)->toBe(F::item($this->case, 'police')->id)
        ->and($pages[2]->item_id)->toBe(F::item($this->case, 'id_card')->id)
        ->and($pages[2]->part_key)->toBe('front')
        // The card is someone else's: flagged for HR, never blocked.
        ->and($pages[2]->warnings)->toContain('id_mismatch')
        ->and($pages[3]->item_id)->toBeNull()
        ->and($pages[3]->confirmed_at)->toBeNull();

    // Nothing is handed in until someone accepts the proposal.
    expect(F::item($this->case, 'bank')->state)->toBe(EmployeeCaseItem::STATE_MISSING);

    $this->getJson(route('employee-portal.files.show', ['token' => $this->token, 'file' => $file->id]))
        ->assertOk()
        ->assertJsonPath('file.status', 'filed')
        ->assertJsonPath('pages.0.classification.key', 'bank')
        ->assertJsonPath('pages.3.item_id', null)
        ->assertJsonMissingPath('pages.0.extracted');
});

it('reads pages the text cannot with the vision model, and extracts what they state', function () {
    $reader = DocsFakes::ai([
        ['document_key' => 'id_card', 'confidence' => 0.92, 'part' => 'appendix', 'extracted' => ['full_name' => 'נועה לוי', 'id_number' => '12345678-2']],
        ['document_key' => 'pension', 'confidence' => 0.4],
        ['document_key' => 'bank', 'confidence' => 0.9, 'extracted' => ['id_number' => F::validId(7654321)]],
    ]);

    $file = docsBundle($this, [null, null, null]);
    $pages = docsPages($file);

    expect($reader->calls)->toBe(1)
        ->and($pages[0]->item_id)->toBe(F::item($this->case, 'id_card')->id)
        ->and($pages[0]->part_key)->toBe('appendix')
        ->and($pages[0]->classification)->toMatchArray(['key' => 'id_card', 'source' => EmployeeFilePage::SOURCE_AI])
        ->and($pages[0]->extracted['id_number'])->toBe('123456782')
        ->and($pages[0]->warnings)->toBe([])
        // Too unsure to propose.
        ->and($pages[1]->item_id)->toBeNull()
        ->and($pages[1]->classification)->toBeNull()
        ->and($pages[2]->item_id)->toBe(F::item($this->case, 'bank')->id)
        ->and($pages[2]->warnings)->toContain('id_mismatch');
});

it('leaves pages unfiled, without an error, when AI is off or fails', function () {
    DocsFakes::ai(available: false);
    $file = docsBundle($this, [null, null]);
    expect($file->refresh()->status)->toBe(EmployeeFile::STATUS_FILED)
        ->and(docsPages($file)->pluck('item_id')->filter()->all())->toBe([]);

    app()->instance(AiPageReader::class, new class () extends AiPageReader {
        public function available(): bool
        {
            return true;
        }

        public function read(array $pages, array $documents, int $workspaceId): ?array
        {
            throw new RuntimeException('provider down');
        }
    });
    $file = docsBundle($this, [null]);
    expect($file->refresh()->status)->toBe(EmployeeFile::STATUS_FILED)
        ->and(docsPages($file)->first()->item_id)->toBeNull()
        ->and(docsPages($file)->first()->warnings)->toContain('unreadable');
});

it('hands in the items a bundle fills when the hire accepts it, with their corrections', function () {
    DocsFakes::ai(available: false);
    $file = docsBundle($this, [
        'בנק לאומי אישור ניהול חשבון סניף 812 מספר חשבון 123456',
        'משטרת ישראל עבירות מין מניעת העסקה',
        'קבלה על רכישת מקרר',
    ]);
    $pages = docsPages($file);
    $pension = F::item($this->case, 'pension');

    $payload = $this->postJson(route('employee-portal.bundle.confirm', ['token' => $this->token, 'file' => $file->id]), [
        'moves' => [
            ['page_id' => $pages[1]->id, 'item_id' => null],
            ['page_id' => $pages[2]->id, 'item_id' => $pension->id],
        ],
    ])->assertOk()->assertJsonStructure(['hire', 'items', 'progress', 'bundles'])->json();

    expect(F::item($this->case, 'bank')->state)->not->toBe(EmployeeCaseItem::STATE_MISSING)
        ->and(F::item($this->case, 'police')->state)->toBe(EmployeeCaseItem::STATE_MISSING)
        ->and($pension->refresh()->state)->not->toBe(EmployeeCaseItem::STATE_MISSING)
        ->and($pension->data['mode'] ?? null)->toBe('existing')
        ->and(docsPages($file)->every(fn ($p) => $p->confirmed_at !== null))->toBeTrue()
        ->and(collect($payload['bundles'])->pluck('id'))->not->toContain($file->id);

    // A move into a fill-in item is refused.
    $this->postJson(route('employee-portal.bundle.confirm', ['token' => $this->token, 'file' => $file->id]), [
        'moves' => [['page_id' => $pages[1]->id, 'item_id' => F::item($this->case, 'relatives')->id]],
    ])->assertStatus(422);
});

it('lets HR accept a bundle, move a page by hand and set one aside', function () {
    DocsFakes::ai(available: false);
    $file = docsBundle($this, ['משטרת ישראל עבירות מין מניעת העסקה', 'קבלה'], portal: false);
    $pages = docsPages($file);
    $base = ['workspace' => $this->workspace->id, 'case' => $this->case->id];

    // The route name `employees.files.show` also names the signed-file route, which wins `route()`.
    $this->getJson(url("employees/{$this->workspace->id}/cases/{$this->case->id}/files/{$file->id}"))
        ->assertOk()->assertJsonPath('file.status', 'filed')->assertJsonPath('pages.0.classification.key', 'police');

    $this->postJson(route('employees.cases.files.confirm', $base + ['file' => $file->id]), ['moves' => []])
        ->assertOk()
        ->assertJsonPath('items_changed.0.id', F::item($this->case, 'police')->id)
        ->assertJsonStructure(['file', 'pages', 'items_changed', 'case']);

    $bank = F::item($this->case, 'bank');
    $this->patchJson(route('employees.pages.update', $base + ['page' => $pages[1]->id]), ['item_id' => $bank->id])
        ->assertOk()
        ->assertJsonPath('page.item_id', $bank->id)
        ->assertJsonPath('page.classification.source', EmployeeFilePage::SOURCE_MANUAL)
        ->assertJsonPath('item.id', $bank->id);
    expect($bank->refresh()->state)->not->toBe(EmployeeCaseItem::STATE_MISSING);

    $this->patchJson(route('employees.pages.update', $base + ['page' => $pages[1]->id]), ['ignored' => true])
        ->assertOk()->assertJsonPath('page.item_id', null)->assertJsonPath('page.ignored', true);
});
