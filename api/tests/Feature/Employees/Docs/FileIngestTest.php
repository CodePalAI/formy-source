<?php

use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeEvent;
use App\Models\Employees\EmployeeFile;
use App\Models\Employees\EmployeeFilePage;
use App\Service\Employees\Files\JpegPdfWriter;
use Illuminate\Http\UploadedFile;
use Tests\Feature\Employees\Docs\DocsFakes;
use Tests\Feature\Employees\EmployeesFixtures as F;

/*
 * Taking a file in: what is accepted, what is refused (and how the refusal
 * reads), what is stored (the original, page images, thumbnails, one PDF for
 * photos) and that every stored link is private and short-lived.
 */

beforeEach(function () {
    config(['employees.portal.misses_per_minute' => 1000]);
    $this->disk = DocsFakes::storage();
    DocsFakes::ai(available: false);

    [$this->owner, $this->workspace] = F::workspace($this);
    $this->case = F::sent(F::case($this->workspace, $this->owner, ['full_name' => 'נועה לוי', 'id_number' => '123456782']));
});

function docsUpload(string $name, string $bytes): UploadedFile
{
    return UploadedFile::fake()->createWithContent($name, $bytes);
}

function docsHrUpload($test, array $data)
{
    return $test->post(route('employees.cases.files.store', ['workspace' => $test->workspace->id, 'case' => $test->case->id]), $data, ['Accept' => 'application/json']);
}

it('stores a photo with its page image, thumbnail and a one-page PDF, and hands the item in', function () {
    $item = F::item($this->case, 'bank');
    $jpeg = DocsFakes::jpeg(1400, 1000);

    $response = docsHrUpload($this, [
        'file' => docsUpload('אישור בנק.jpg', $jpeg),
        'intent' => 'item',
        'item_id' => $item->id,
        'submit' => '1',
    ])->assertCreated()
        ->assertJsonPath('file.mime', 'image/jpeg')
        ->assertJsonPath('file.page_count', 1)
        ->assertJsonPath('file.status', 'filed')
        ->assertJsonCount(1, 'pages')
        ->assertJsonPath('pages.0.item_id', $item->id)
        // A bank confirmation is checked by HR, so it goes straight to review.
        ->assertJsonPath('item.state', EmployeeCaseItem::STATE_REVIEW)
        ->assertJsonStructure(['file' => ['id', 'original_name', 'mime', 'size', 'page_count', 'status'], 'pages' => [['id', 'page_number', 'thumb_url', 'image_url']], 'item', 'case']);

    $file = EmployeeFile::query()->findOrFail($response->json('file.id'));
    expect($file->sha256)->toBe(hash('sha256', $jpeg))
        ->and($file->size)->toBe(strlen($jpeg))
        ->and($file->source)->toBe(EmployeeFile::SOURCE_HR)
        ->and($file->path)->toStartWith("employees/{$this->workspace->id}/cases/{$this->case->id}/files/{$file->id}/");

    expect($this->disk->get($file->path))->toBe($jpeg);

    $page = EmployeeFilePage::query()->where('file_id', $file->id)->firstOrFail();
    $image = $this->disk->get($page->image_path);
    [$w, $h] = getimagesizefromstring($image);
    expect(max($w, $h))->toBeLessThanOrEqual(2000)
        ->and($page->width)->toBe($w)
        ->and(getimagesizefromstring($this->disk->get($page->thumb_path))[0])->toBeLessThanOrEqual(480);

    $pdf = $this->disk->get($file->pdf_path);
    expect($pdf)->toStartWith('%PDF-')
        ->and(rtrim($pdf))->toEndWith('%%EOF')
        ->and(DocsFakes::pageCount($pdf))->toBe(1);

    // Upload meta says what happened, never the file's name.
    $event = EmployeeEvent::query()->where('action', 'file.uploaded')->latest('id')->firstOrFail();
    expect(json_encode($event->meta, JSON_UNESCAPED_UNICODE))->not->toContain('אישור בנק.jpg');
});

it('keeps a PDF as it came, with the page images the browser prepared', function () {
    $item = F::item($this->case, 'form_101');
    $pdf = DocsFakes::pdfBytes(2);

    $response = docsHrUpload($this, [
        'file' => docsUpload('101.pdf', $pdf),
        'intent' => 'item',
        'item_id' => $item->id,
        'pages' => [
            ['image' => docsUpload('p1.jpg', DocsFakes::jpeg()), 'text' => 'טופס 101 כרטיס עובד'],
            ['image' => docsUpload('p2.jpg', DocsFakes::jpeg()), 'text' => 'נקודות זיכוי'],
        ],
    ])->assertCreated()->assertJsonPath('file.page_count', 2)->assertJsonCount(2, 'pages');

    $file = EmployeeFile::query()->findOrFail($response->json('file.id'));
    $pages = EmployeeFilePage::query()->where('file_id', $file->id)->orderBy('page_number')->get();

    expect($file->pdf_path)->toBe($file->path)
        ->and($pages->pluck('text')->all())->toBe(['טופס 101 כרטיס עובד', 'נקודות זיכוי'])
        ->and($pages->every(fn ($p) => $p->image_path !== null && $this->disk->exists($p->thumb_path)))->toBeTrue()
        ->and($item->refresh()->state)->toBe(EmployeeCaseItem::STATE_MISSING);
});

it('writes a valid multi-page PDF from photos', function () {
    $pdf = JpegPdfWriter::write([DocsFakes::jpeg(800, 600), DocsFakes::jpeg(600, 800), DocsFakes::jpeg(300, 300)]);

    expect($pdf)->toStartWith('%PDF-')
        ->and(DocsFakes::pageCount($pdf))->toBe(3);

    // The cross-reference table points at every object (checked by qpdf when the host has it).
    preg_match('/startxref\s+(\d+)/', $pdf, $m);
    expect(substr($pdf, (int) $m[1], 4))->toBe('xref');

    $qpdf = trim((string) shell_exec('command -v qpdf'));
    if ($qpdf !== '') {
        $path = tempnam(sys_get_temp_dir(), 'emp-test-');
        file_put_contents($path, $pdf);
        exec(escapeshellarg($qpdf) . ' --check ' . escapeshellarg($path) . ' 2>&1', $out, $code);
        @unlink($path);
        expect($code)->toBe(0);
    }
});

it('refuses what it cannot take, in words a person can act on', function () {
    $item = F::item($this->case, 'bank');
    $upload = fn (UploadedFile $file, array $extra = []) => docsHrUpload($this, ['file' => $file, 'intent' => 'item', 'item_id' => $item->id] + $extra);

    $upload(docsUpload('notes.txt', 'hello'))
        ->assertStatus(422)->assertJsonPath('reason', 'bad_type')
        ->assertJsonPath('message', trans('employees.docs.upload.bad_type'));

    // The name says PDF; the bytes do not.
    $upload(docsUpload('scan.pdf', 'not a pdf at all'))->assertStatus(422)->assertJsonPath('reason', 'bad_type');

    config(['employees.uploads.max_pages' => 2]);
    $upload(docsUpload('big.pdf', DocsFakes::pdfBytes(3)))
        ->assertStatus(422)->assertJsonPath('reason', 'too_many_pages')
        ->assertJsonPath('message', trans('employees.docs.upload.too_many_pages', ['max' => 2]));

    // A page image must be a JPEG the browser made.
    $upload(docsUpload('one.pdf', DocsFakes::pdfBytes(1)), ['pages' => [['image' => docsUpload('p.png', DocsFakes::png())]]])
        ->assertStatus(422)->assertJsonPath('reason', 'bad_page_image');

    config(['employees.uploads.max_file_mb' => 1]);
    $upload(UploadedFile::fake()->create('huge.pdf', 1500, 'application/pdf'))->assertStatus(422);

    // A fill-in item takes answers, not files.
    docsHrUpload($this, ['file' => docsUpload('a.jpg', DocsFakes::jpeg()), 'intent' => 'item', 'item_id' => F::item($this->case, 'relatives')->id])
        ->assertStatus(422)->assertJsonValidationErrors('item_id');

    expect(EmployeeFile::query()->count())->toBe(0)
        ->and($this->disk->allFiles('employees'))->toBe([]);
});

it('serves stored files only through short-lived signed links', function () {
    $item = F::item($this->case, 'bank');
    $response = docsHrUpload($this, ['file' => docsUpload('b.jpg', DocsFakes::jpeg()), 'intent' => 'item', 'item_id' => $item->id])->assertCreated();
    $thumb = $response->json('pages.0.thumb_url');

    $this->get($thumb)->assertOk()
        ->assertHeader('Content-Type', 'image/jpeg')
        ->assertHeader('X-Content-Type-Options', 'nosniff');
    expect($this->get($thumb)->headers->get('Cache-Control'))->toContain('no-store');

    $this->get($thumb . 'x')->assertForbidden();

    $this->travel(11)->minutes();
    $this->get($thumb)->assertForbidden();
});

it('lets the hire upload into an item and take it back, but not into another item of a fix link', function () {
    $bank = F::item($this->case, 'bank');
    $token = F::token($this->case);

    $response = $this->post(route('employee-portal.items.files.store', ['token' => $token, 'item' => $bank->id]), [
        'file' => docsUpload('bank.jpg', DocsFakes::jpeg()),
    ], ['Accept' => 'application/json'])->assertCreated()
        ->assertJsonStructure(['file' => ['id', 'original_name', 'mime', 'size', 'page_count', 'part_key', 'thumb_url'], 'pages' => [['id', 'page_number', 'thumb_url', 'item_id', 'part_key', 'classification', 'confirmed']]]);
    $file = EmployeeFile::query()->findOrFail($response->json('file.id'));
    expect($file->source)->toBe(EmployeeFile::SOURCE_HIRE)->and($file->uploaded_by)->toBeNull();

    $this->getJson(route('employee-portal.files.show', ['token' => $token, 'file' => $file->id]))->assertOk()->assertJsonPath('file.id', $file->id);
    $this->deleteJson(route('employee-portal.files.destroy', ['token' => $token, 'file' => $file->id]))->assertOk()->assertJsonPath('deleted', true);
    expect(EmployeeFile::query()->find($file->id))->toBeNull()
        ->and($this->disk->allFiles("employees/{$this->workspace->id}/cases/{$this->case->id}/files"))->toBe([]);

    $fix = F::token($this->case, F::item($this->case, 'police'));
    $this->post(route('employee-portal.items.files.store', ['token' => $fix, 'item' => $bank->id]), [
        'file' => docsUpload('bank.jpg', DocsFakes::jpeg()),
    ], ['Accept' => 'application/json'])->assertForbidden();
    $this->post(route('employee-portal.bundle.store', ['token' => $fix]), [
        'file' => docsUpload('all.pdf', DocsFakes::pdfBytes(2)),
    ], ['Accept' => 'application/json'])->assertForbidden();
});

it('reopens an item whose only file HR removes, and refuses to touch an approved one', function () {
    $item = F::item($this->case, 'bank');
    $id = docsHrUpload($this, ['file' => docsUpload('b.jpg', DocsFakes::jpeg()), 'intent' => 'item', 'item_id' => $item->id, 'submit' => '1'])
        ->assertCreated()->json('file.id');
    expect($item->refresh()->state)->toBe(EmployeeCaseItem::STATE_REVIEW);

    $url = route('employees.cases.files.destroy', ['workspace' => $this->workspace->id, 'case' => $this->case->id, 'file' => $id]);
    $this->deleteJson($url)->assertOk()->assertJsonPath('deleted', true)->assertJsonPath('items_changed.0.state', 'missing');
    expect($item->refresh()->state)->toBe(EmployeeCaseItem::STATE_MISSING);

    $id = docsHrUpload($this, ['file' => docsUpload('b.jpg', DocsFakes::jpeg()), 'intent' => 'item', 'item_id' => $item->id, 'submit' => '1'])->json('file.id');
    $item->refresh()->forceFill(['state' => EmployeeCaseItem::STATE_APPROVED])->save();
    $this->deleteJson(route('employees.cases.files.destroy', ['workspace' => $this->workspace->id, 'case' => $this->case->id, 'file' => $id]))
        ->assertStatus(422);
    expect(EmployeeFile::query()->find($id))->not->toBeNull();
});
