<?php

use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeEvent;
use App\Service\Employees\Files\CaseArchiveBuilder;
use App\Service\Employees\Files\PdfAssembler;
use Illuminate\Http\UploadedFile;
use Tests\Feature\Employees\Docs\DocsFakes;
use Tests\Feature\Employees\EmployeesFixtures as F;

/*
 * Downloads save under names HR can file without renaming:
 * `{index}_{document}_{full name}_{id}.pdf`, a page adds `_עמ{n}`, and the
 * whole file is a ZIP with a folder per category and the summary at its
 * root. Every download is audited, and nothing personal lands in the log.
 */

beforeEach(function () {
    config(['employees.portal.misses_per_minute' => 1000]);
    DocsFakes::storage();
    DocsFakes::ai(available: false);
    $this->driver = DocsFakes::pdf();

    [$this->owner, $this->workspace] = F::workspace($this);
    $this->case = F::sent(F::case($this->workspace, $this->owner, ['full_name' => 'נועה לוי', 'id_number' => '123456782']));
    $this->base = ['workspace' => $this->workspace->id, 'case' => $this->case->id];
});

function docsPut($test, EmployeeCaseItem $item, string $name, string $bytes, array $extra = []): string
{
    return $test->post(route('employees.cases.files.store', $test->base), [
        'file' => UploadedFile::fake()->createWithContent($name, $bytes),
        'intent' => 'item',
        'item_id' => $item->id,
        'submit' => '1',
    ] + $extra, ['Accept' => 'application/json'])->assertCreated()->json('file.id');
}

function docsDisposition(string $name): string
{
    return "filename*=UTF-8''" . rawurlencode($name);
}

it('names an item download by index, document, hire and ID number', function () {
    $bank = F::item($this->case, 'bank');
    docsPut($this, $bank, 'IMG_2231.jpg', DocsFakes::jpeg());

    $link = $this->getJson(route('employees.items.download', $this->base + ['item' => $bank->id]))
        ->assertOk()
        ->assertJsonPath('filename', '180_אישור ניהול חשבון בנק_נועה לוי_123456782.pdf');

    $response = $this->get($link->json('url'))->assertOk()->assertHeader('Content-Type', 'application/pdf');
    expect($response->headers->get('Content-Disposition'))->toStartWith('attachment;')
        ->toContain(docsDisposition('180_אישור ניהול חשבון בנק_נועה לוי_123456782.pdf'))
        ->and($response->streamedContent())->toStartWith('%PDF');

    // The ID card's two photos become one document; the quote in its name cannot break a file name.
    $id = F::item($this->case, 'id_card');
    docsPut($this, $id, 'front.jpg', DocsFakes::jpeg(), ['part_key' => 'front']);
    docsPut($this, $id, 'back.jpg', DocsFakes::jpeg(), ['part_key' => 'appendix']);
    $link = $this->getJson(route('employees.items.download', $this->base + ['item' => $id->id]))
        ->assertOk()->assertJsonPath('filename', '170_צילום ת״ז כולל ספח_נועה לוי_123456782.pdf');
    expect(DocsFakes::pageCount($this->get($link->json('url'))->streamedContent()))->toBe(2);

    // Nothing yet is a calm 404, not an empty PDF.
    $this->getJson(route('employees.items.download', $this->base + ['item' => F::item($this->case, 'police')->id]))
        ->assertNotFound()->assertJsonPath('message', trans('employees.docs.item_empty'));

    $events = EmployeeEvent::query()->where('action', 'item.downloaded')->get();
    expect($events)->toHaveCount(2)
        ->and($events->first()->actor_user_id)->toBe($this->owner->id)
        ->and($events->first()->meta)->toMatchArray(['index_number' => '180'])
        ->and(json_encode($events->pluck('meta'), JSON_UNESCAPED_UNICODE))->not->toContain('123456782')->not->toContain('נועה');
});

it('names one page of a document with its page number', function () {
    $form = F::item($this->case, 'form_101');
    $fileId = docsPut($this, $form, '101.pdf', DocsFakes::pdfBytes(2));
    $page = \App\Models\Employees\EmployeeFilePage::query()->where('file_id', $fileId)->where('page_number', 2)->firstOrFail();

    $response = $this->getJson(route('employees.pages.download', $this->base + ['page' => $page->id]));
    if (! app(PdfAssembler::class)->available()) {
        // Without qpdf one page of a PDF cannot be cut out; the answer says so.
        $response->assertStatus(503)->assertJsonPath('message', 'pdf_unavailable');

        return;
    }
    $response->assertOk()->assertJsonPath('filename', '110_טופס 101_נועה לוי_123456782_עמ2.pdf');
    $download = $this->get($response->json('url'))->assertOk();
    expect($download->headers->get('Content-Disposition'))->toContain(docsDisposition('110_טופס 101_נועה לוי_123456782_עמ2.pdf'))
        ->and(DocsFakes::pageCount($download->streamedContent()))->toBe(1);

    expect(EmployeeEvent::query()->where('action', 'page.downloaded')->first()->meta)->toBe(['page_number' => 2, 'filed' => true]);
});

it('says a page cannot be cut out without qpdf, and the ZIP names the pages it left out', function () {
    config(['services.openai.document_reading.qpdf_binary' => '/nonexistent/qpdf']);
    expect(app(PdfAssembler::class)->available())->toBeFalse();

    $form = F::item($this->case, 'form_101');
    $fileId = docsPut($this, $form, '101.pdf', DocsFakes::pdfBytes(2));
    $page = \App\Models\Employees\EmployeeFilePage::query()->where('file_id', $fileId)->where('page_number', 2)->firstOrFail();

    $this->getJson(route('employees.pages.download', $this->base + ['page' => $page->id]))
        ->assertStatus(503)->assertJsonPath('message', 'pdf_unavailable');
    expect(EmployeeEvent::query()->where('action', 'page.downloaded')->exists())->toBeFalse();

    // The whole PDF needs no cutting, so the item itself still downloads.
    $link = $this->getJson(route('employees.items.download', $this->base + ['item' => $form->id]))->assertOk();
    expect(DocsFakes::pageCount($this->get($link->json('url'))->streamedContent()))->toBe(2);

    // Two pages nobody filed, from one PDF: they stay out of the ZIP, and its note says so.
    $this->post(route('employees.cases.files.store', $this->base), [
        'file' => UploadedFile::fake()->createWithContent('bundle.pdf', DocsFakes::pdfBytes(2)),
        'intent' => 'bundle',
    ], ['Accept' => 'application/json'])->assertCreated();

    $link = $this->getJson(route('employees.cases.download', $this->base))->assertOk();
    $path = tempnam(sys_get_temp_dir(), 'emp-zip-test-');
    file_put_contents($path, $this->get($link->json('url'))->streamedContent());
    $zip = new ZipArchive();
    $zip->open($path);
    $note = $zip->getFromName('קרא_אותי.txt');
    $hasForm = $zip->locateName('110 טופס 101/110_טופס 101_נועה לוי_123456782.pdf') !== false;
    $unfiled = 0;
    for ($i = 0; $i < $zip->numFiles; $i++) {
        $unfiled += str_starts_with($zip->statIndex($i)['name'], CaseArchiveBuilder::UNFILED_FOLDER . '/') ? 1 : 0;
    }
    $zip->close();
    @unlink($path);

    expect($hasForm)->toBeTrue()
        ->and($unfiled)->toBe(0)
        ->and($note)->toContain('עמוד לא מתויק 1')->toContain('עמוד לא מתויק 2');
    expect(EmployeeEvent::query()->where('action', 'archive.downloaded')->firstOrFail()->meta)
        ->toBe(['documents' => 1, 'skipped' => 2]);
});

it('zips the whole file with a folder per category and the summary at the root', function () {
    docsPut($this, F::item($this->case, 'bank'), 'b.jpg', DocsFakes::jpeg());
    docsPut($this, F::item($this->case, 'form_101'), '101.pdf', DocsFakes::pdfBytes(1));
    $relatives = F::item($this->case, 'relatives');
    $relatives->forceFill(['data' => ['answers' => ['has_relatives' => 'no']], 'state' => EmployeeCaseItem::STATE_SUBMITTED, 'submitted_at' => now()])->save();
    // A page nobody filed.
    $this->post(route('employees.cases.files.store', $this->base), [
        'file' => UploadedFile::fake()->createWithContent('scan.jpg', DocsFakes::jpeg()),
        'intent' => 'bundle',
    ], ['Accept' => 'application/json'])->assertCreated();

    $link = $this->getJson(route('employees.cases.download', $this->base))
        ->assertOk()->assertJsonPath('filename', 'תיק עובד_נועה לוי_123456782.zip');
    $download = $this->get($link->json('url'))->assertOk()->assertHeader('Content-Type', 'application/zip');
    expect($download->headers->get('Content-Disposition'))->toContain(docsDisposition('תיק עובד_נועה לוי_123456782.zip'));

    $path = tempnam(sys_get_temp_dir(), 'emp-zip-test-');
    file_put_contents($path, $download->streamedContent());
    $zip = new ZipArchive();
    $zip->open($path);
    $names = [];
    for ($i = 0; $i < $zip->numFiles; $i++) {
        $stat = $zip->statIndex($i);
        $names[] = $stat['name'];
    }
    $zip->close();
    @unlink($path);

    expect($names)->toContain('180 אישור ניהול חשבון בנק/180_אישור ניהול חשבון בנק_נועה לוי_123456782.pdf')
        ->toContain('110 טופס 101/110_טופס 101_נועה לוי_123456782.pdf')
        ->toContain('120 הצהרה על קרובי משפחה/120_הצהרה על קרובי משפחה_נועה לוי_123456782.pdf')
        ->toContain('סיכום קליטה_נועה לוי_123456782.pdf')
        ->and(collect($names)->filter(fn ($n) => str_starts_with($n, CaseArchiveBuilder::UNFILED_FOLDER . '/'))->count())->toBe(1)
        // Items with nothing in them are left out rather than added empty.
        ->and(collect($names)->filter(fn ($n) => str_starts_with($n, '150 '))->all())->toBe([]);

    $event = EmployeeEvent::query()->where('action', 'archive.downloaded')->firstOrFail();
    expect($event->meta)->toBe(['documents' => 4, 'skipped' => 0]);
});

it('builds the ZIP without the rendered documents when there is no Chromium, and says what is missing', function () {
    DocsFakes::pdf(real: false);
    docsPut($this, F::item($this->case, 'bank'), 'b.jpg', DocsFakes::jpeg());
    F::item($this->case, 'relatives')->forceFill(['data' => ['answers' => []], 'state' => EmployeeCaseItem::STATE_SUBMITTED, 'submitted_at' => now()])->save();

    $link = $this->getJson(route('employees.cases.download', $this->base))->assertOk();
    $path = tempnam(sys_get_temp_dir(), 'emp-zip-test-');
    file_put_contents($path, $this->get($link->json('url'))->streamedContent());
    $zip = new ZipArchive();
    $zip->open($path);
    $note = $zip->getFromName('קרא_אותי.txt');
    $hasSummary = $zip->locateName('סיכום קליטה_נועה לוי_123456782.pdf') !== false;
    $hasBank = $zip->locateName('180 אישור ניהול חשבון בנק/180_אישור ניהול חשבון בנק_נועה לוי_123456782.pdf') !== false;
    $zip->close();
    @unlink($path);

    expect($hasBank)->toBeTrue()->and($hasSummary)->toBeFalse()
        ->and($note)->toContain('הצהרה על קרובי משפחה');

    // A single rendered document says plainly that it cannot be made right now.
    $this->getJson(route('employees.items.download', $this->base + ['item' => F::item($this->case, 'relatives')->id]))
        ->assertStatus(503)->assertJsonPath('message', 'pdf_unavailable');
});

it('keeps downloads behind the files ability', function () {
    $viewer = F::member($this, $this->workspace, role: 'viewer');
    F::login($this, $viewer);
    $this->getJson(route('employees.cases.download', $this->base))->assertForbidden();
    $this->getJson(route('employees.pages.download', $this->base + ['page' => 1]))->assertForbidden();
});
