<?php

use App\Models\AdminAuditLog;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioDocumentVersion;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\StudioFakes;
use Tests\Support\CompoundFileBuilder;

/**
 * The library: files proven by their bytes, stored as immutable versions,
 * inspected by the engine, listed with health KPIs over the whole library.
 */
beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    StudioFakes::engine();
    [$this->user, $this->workspace] = StudioFakes::actingMember();
});

function studioUpload(string $name, string $contents): UploadedFile
{
    return UploadedFile::fake()->createWithContent($name, $contents);
}

describe('upload', function () {
    it('accepts PDF, DOCX and DOC by their content and inspects each one', function () {
        $response = $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [
                studioUpload('t972.pdf', DocumentFixtures::pdf(2)),
                studioUpload('t100.docx', DocumentFixtures::docx('המוסד לביטוח לאומי')),
                studioUpload('t20.doc', CompoundFileBuilder::wordDocument(['המוסד לביטוח לאומי'])),
            ],
        ], ['Accept' => 'application/json'])->assertOk();

        expect($response->json('accepted'))->toHaveCount(3)
            ->and($response->json('rejected'))->toBe([])
            ->and(collect($response->json('accepted'))->pluck('document.format')->all())->toBe(['pdf', 'docx', 'doc']);

        $document = StudioDocument::where('original_filename', 't972.pdf')->firstOrFail();
        $version = $document->currentVersion;

        expect($document->inspection_status)->toBe('ready')
            ->and($document->title)->toBe('בקשה לקבלת מענק')
            ->and($document->form_code)->toBe('972')
            ->and($document->version_label)->toBe('04.2026')
            ->and($document->page_size)->toBe('A4')
            ->and($document->tagged)->toBeTrue()
            ->and($document->old_name_count)->toBe(2)
            ->and($document->has_old_logo)->toBeTrue()
            ->and($document->has_fax)->toBeTrue()
            ->and($document->has_whatsapp)->toBeFalse()
            ->and($version->number)->toBe(1)
            ->and($version->sha256)->toBe(hash('sha256', DocumentFixtures::pdf(2)))
            ->and($version->storage_path)->toBe("studio/{$this->workspace->id}/{$document->id}/v1/t972.pdf")
            ->and($version->text_excerpt)->toContain('אם המוסד יפקיד')
            ->and($version->meta['engine_version'])->toBe('0.1.0');

        Storage::assertExists($version->storage_path);
        Storage::assertExists($version->thumbnail_path);

        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/v1/inspect')
            && $request['filename'] === 't972.pdf'
            && base64_decode($request['input_b64']) === DocumentFixtures::pdf(2));
    });

    it('stores a file under the format its bytes prove, whatever its name says', function () {
        $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [studioUpload('t100.doc', DocumentFixtures::docx('טופס'))],
        ], ['Accept' => 'application/json'])->assertOk()->assertJsonPath('accepted.0.document.format', 'docx');

        expect(StudioDocumentVersion::first()->storage_path)->toEndWith('/v1/t100.docx');
    });

    it('rejects what is not a form, one file at a time', function () {
        $response = $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [
                studioUpload('notes.pdf', 'just some text, not a PDF'),
                studioUpload('sheet.docx', zipWithout()),
                studioUpload('t972.pdf', DocumentFixtures::pdf(1)),
            ],
        ], ['Accept' => 'application/json'])->assertOk();

        expect($response->json('accepted'))->toHaveCount(1)
            ->and($response->json('rejected'))->toHaveCount(2)
            ->and($response->json('rejected.0'))->toMatchArray(['index' => 0, 'filename' => 'notes.pdf', 'code' => 'unsupported'])
            ->and($response->json('rejected.1.code'))->toBe('unsupported');
    });

    it('rejects a file larger than 25 MB', function () {
        config(['studio.upload.max_kilobytes' => 1]);

        $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [studioUpload('big.pdf', DocumentFixtures::pdf(1) . str_repeat(' ', 2048))],
        ], ['Accept' => 'application/json'])->assertOk()->assertJsonPath('rejected.0.code', 'too_large');
    });

    it('refuses the same file twice, naming the copy already in the library and its folder', function () {
        $first = $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [studioUpload('t972.pdf', DocumentFixtures::pdf(1))],
            'paths' => ['אבטלה/t972.pdf'],
        ], ['Accept' => 'application/json'])->json('accepted.0.document.id');
        $title = StudioDocument::find($first)->title;

        $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [studioUpload('copy.pdf', DocumentFixtures::pdf(1))],
        ], ['Accept' => 'application/json'])
            ->assertJsonPath('rejected.0.code', 'duplicate')
            ->assertJsonPath('rejected.0.duplicate_of', $first)
            ->assertJsonPath('rejected.0.message', trans('studio.upload.duplicate_in_folder', ['title' => $title, 'folder' => 'אבטלה']));

        expect(trans('studio.upload.duplicate_in_folder', ['title' => 'טופס', 'folder' => 'אבטלה'], 'he'))
            ->toBe('קובץ זהה כבר נמצא בספרייה: "טופס", בתיקייה "אבטלה".');
    });

    it('takes at most twenty files per request', function () {
        $files = array_map(fn ($i) => studioUpload("f{$i}.pdf", DocumentFixtures::pdf(1)), range(1, 21));

        $this->post(route('studio.documents.store', $this->workspace), ['files' => $files], ['Accept' => 'application/json'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('files');
    });

    it('files each upload under the folder it was dropped from', function () {
        $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [studioUpload('a.pdf', DocumentFixtures::pdf(1)), studioUpload('b.pdf', DocumentFixtures::pdf(2))],
            'paths' => ['טפסים/עובדים', 'טפסים/מבוטחים/b.pdf'],
        ], ['Accept' => 'application/json'])->assertOk();

        expect(StudioDocument::where('original_filename', 'a.pdf')->value('folder'))->toBe('טפסים/עובדים')
            ->and(StudioDocument::where('original_filename', 'b.pdf')->value('folder'))->toBe('טפסים/מבוטחים');
    });

    it('records the upload in the workspace audit trail', function () {
        config(['audit.categories.workspace' => true]);

        $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [studioUpload('t972.pdf', DocumentFixtures::pdf(1))],
        ], ['Accept' => 'application/json'])->assertOk();

        expect(AdminAuditLog::where('action', 'studio.document.uploaded')->where('workspace_id', $this->workspace->id)->exists())->toBeTrue();
    });
});

describe('inspection', function () {
    it('marks a document failed, in Hebrew, when the engine cannot read it', function () {
        StudioFakes::engine(['inspect' => fn () => Http::response([
            'engine_version' => '0.1.0',
            'error' => ['code' => 'encrypted', 'message' => 'encrypted PDF', 'message_he' => 'הקובץ מוגן בסיסמה', 'status' => 422],
        ], 422)]);

        $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [studioUpload('locked.pdf', DocumentFixtures::pdf(1))],
        ], ['Accept' => 'application/json'])->assertOk();

        $this->getJson(route('studio.documents.index', $this->workspace))
            ->assertJsonPath('data.0.status', 'failed')
            ->assertJsonPath('data.0.error', 'הקובץ מוגן בסיסמה')
            ->assertJsonPath('stats.failed', 1);
    });

    it('marks a document failed when the engine is not configured', function () {
        config(['services.docs_engine.url' => null]);

        $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [studioUpload('t972.pdf', DocumentFixtures::pdf(1))],
        ], ['Accept' => 'application/json'])->assertOk();

        expect(StudioDocument::first()->inspection_status)->toBe('failed')
            ->and(StudioDocument::first()->inspection_error)->toBe(trans('studio.engine.not_configured', [], 'he'));
    });

    it('can be asked again once the engine is back', function () {
        config(['services.docs_engine.url' => null]);
        $id = $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [studioUpload('t972.pdf', DocumentFixtures::pdf(1))],
        ], ['Accept' => 'application/json'])->json('accepted.0.document.id');

        config(['services.docs_engine.url' => StudioFakes::ENGINE]);
        $this->postJson(route('studio.documents.reinspect', [$this->workspace, $id]))->assertOk();

        expect(StudioDocument::find($id)->inspection_status)->toBe('ready');
    });
});

describe('library', function () {
    beforeEach(function () {
        $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [studioUpload('t972.pdf', DocumentFixtures::pdf(1))],
        ], ['Accept' => 'application/json']);

        StudioFakes::engine(['inspect' => fn () => StudioFakes::inspect([
            'form_code' => '8003',
            'tagged' => false,
            'title_guess' => 'הצהרה',
            'health' => ['old_name' => 0, 'old_name_variants' => [], 'old_logo' => false, 'fax' => 0, 'whatsapp' => 2, 'outdated_year' => true, 'version_year' => 2016],
            'text' => 'הביטוח הלאומי',
        ])]);
        $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [studioUpload('t8003.pdf', DocumentFixtures::pdf(2))],
        ], ['Accept' => 'application/json']);
    });

    it('lists the library with KPIs over the whole library, whatever the filter', function () {
        $response = $this->getJson(route('studio.documents.index', [$this->workspace, 'health' => 'untagged']))->assertOk();

        expect($response->json('data'))->toHaveCount(1)
            ->and($response->json('data.0.original_filename'))->toBe('t8003.pdf')
            ->and($response->json('meta.total'))->toBe(1)
            ->and($response->json('stats'))->toMatchArray([
                'total' => 2,
                'untagged' => 1,
                'tagged' => 1,
                'outdated_year' => 1,
                'inspecting' => 0,
            ])
            // What one organisation's library is checked for stays inside (studio:stats).
            ->and($response->json('stats'))->not->toHaveKeys(['old_name', 'old_name_occurrences', 'old_logo', 'fax_no_whatsapp'])
            ->and($response->json('data.0.badges'))->toBe(['untagged', 'outdated_year'])
            ->and($response->json('data.0.health'))->not->toHaveKeys(['old_name', 'old_logo', 'fax', 'whatsapp', 'fax_without_whatsapp'])
            ->and($response->json('data.0'))->not->toHaveKey('old_name_count');
    });

    it('searches titles, codes and text, and returns every matching id on request', function () {
        $this->getJson(route('studio.documents.index', [$this->workspace, 'search' => '8003']))->assertJsonPath('meta.total', 1);
        $this->getJson(route('studio.documents.index', [$this->workspace, 'search' => 'יפקיד']))->assertJsonPath('meta.total', 1);

        $ids = $this->getJson(route('studio.documents.index', [$this->workspace, 'ids_only' => 1]))->assertOk();
        expect($ids->json('total'))->toBe(2)->and($ids->json('ids'))->toHaveCount(2);
    });

    it('shows one document with its versions', function () {
        $id = StudioDocument::where('original_filename', 't972.pdf')->value('id');

        $this->getJson(route('studio.documents.show', [$this->workspace, $id]))
            ->assertOk()
            ->assertJsonPath('document.id', $id)
            ->assertJsonPath('document.status', 'ready')
            ->assertJsonPath('document.versions.0.number', 1)
            ->assertJsonPath('document.versions.0.is_current', true);
    });

    it('hands out a short-lived link to a version, as JSON for the SPA', function () {
        $id = StudioDocument::where('original_filename', 't972.pdf')->value('id');

        $link = $this->getJson(route('studio.documents.download', [$this->workspace, $id, 1]))->assertOk();
        expect($link->json('url'))->toContain('/studio-files')->and($link->json('file_name'))->toBe('t972.pdf');

        $this->get($link->json('url'))->assertOk()->assertHeader('Content-Type', 'application/pdf');
        $this->get($link->json('url') . 'x')->assertForbidden();
    });

    it('renders page images once and serves them from storage after that', function () {
        $id = StudioDocument::where('original_filename', 't8003.pdf')->value('id');

        $this->getJson(route('studio.documents.pages', [$this->workspace, $id, 1]))
            ->assertOk()
            ->assertJsonCount(2, 'pages')
            ->assertJsonPath('pages.0.width', 910);
        $this->getJson(route('studio.documents.pages', [$this->workspace, $id, 1]))->assertOk();

        Http::assertSentCount(3); // two inspections, one render
    });

    it('soft-deletes a document, keeping its files', function () {
        $document = StudioDocument::where('original_filename', 't972.pdf')->firstOrFail();

        $this->deleteJson(route('studio.documents.destroy', [$this->workspace, $document->id]))->assertOk();

        expect(StudioDocument::withTrashed()->find($document->id)->trashed())->toBeTrue();
        Storage::assertExists($document->currentVersion->storage_path);
        $this->getJson(route('studio.documents.show', [$this->workspace, $document->id]))->assertNotFound();
    });

    it('prints the library health from the console', function () {
        \Illuminate\Support\Facades\Artisan::call('studio:stats', ['workspace' => $this->workspace->id, '--json' => true]);
        $out = json_decode(\Illuminate\Support\Facades\Artisan::output(), true);

        expect($out['stats'])->toMatchArray(['total' => 2, 'old_logo' => 1, 'untagged' => 1]);
        expect(\Illuminate\Support\Facades\Artisan::call('studio:stats', ['workspace' => $this->workspace->id]))->toBe(0);
    });

    it('answers 404 for an id that is not a UUID or not in this workspace', function () {
        $this->getJson(route('studio.documents.show', [$this->workspace, 'not-a-uuid']))->assertNotFound();
        $this->getJson(route('studio.documents.show', [$this->workspace, (string) \Illuminate\Support\Str::uuid()]))->assertNotFound();
    });
});

function zipWithout(): string
{
    $path = tempnam(sys_get_temp_dir(), 'studio-zip-');
    $zip = new ZipArchive();
    $zip->open($path, ZipArchive::OVERWRITE);
    $zip->addFromString('xl/workbook.xml', '<workbook/>');
    $zip->close();
    $bytes = (string) file_get_contents($path);
    @unlink($path);

    return $bytes;
}

it('lists the whole library in one answer for the map, cheap to poll again', function () {
    $this->post(route('studio.documents.store', $this->workspace), [
        'files' => [UploadedFile::fake()->createWithContent('t972.pdf', DocumentFixtures::pdf(1))],
        'paths' => ['טפסים/עובדים/t972.pdf'],
    ], ['Accept' => 'application/json'])->assertOk();

    // Checks people saved, each a bit.
    $logo = $this->postJson(route('studio.checks.store', $this->workspace), ['kind' => 'old_logo', 'params' => [], 'label_he' => 'עם הלוגו הישן'])->assertCreated()->json('check.id');
    $whatsapp = $this->postJson(route('studio.checks.store', $this->workspace), ['kind' => 'phrase_present', 'params' => ['phrase' => 'וואטסאפ', 'morphology' => 'he_prefixes'], 'label_he' => 'וואטסאפ'])->assertCreated()->json('check.id');

    $response = $this->getJson(route('studio.documents.index', [$this->workspace, 'view' => 'index']))->assertOk();
    $index = $response->json();
    $bits = $index['check_bits'];

    expect(array_keys($bits))->toBe([$logo, $whatsapp])
        ->and($index['total'])->toBe(1)
        ->and($index['documents'][0])->toMatchArray([
            'title' => 'בקשה לקבלת מענק', 'form_code' => '972', 'folder' => 'טפסים/עובדים', 'format' => 'pdf',
            'page_count' => 2, 'status' => 'ready', 'grade' => null,
            'checks' => $bits[$logo],
        ])
        ->and($index['documents'][0]['thumbnail_url'])->toContain('/studio-files')
        // The version date printed on it, for the map's hover card.
        ->and($index['documents'][0])->toHaveKey('version_label', '04.2026');

    $etag = $response->headers->get('ETag');
    $this->getJson(route('studio.documents.index', [$this->workspace, 'view' => 'index']), ['If-None-Match' => $etag])->assertStatus(304);

    // A new printed date is a new answer, even when nothing else on the row moved.
    \App\Models\Studio\StudioDocument::query()->toBase()->update(['version_label' => '10.2026']);
    $this->getJson(route('studio.documents.index', [$this->workspace, 'view' => 'index']), ['If-None-Match' => $etag])
        ->assertOk()->assertJsonPath('documents.0.version_label', '10.2026');
});

it('shows on the map the latest grade a run gave, and none from a run that was undone', function () {
    $id = $this->post(route('studio.documents.store', $this->workspace), [
        'files' => [UploadedFile::fake()->createWithContent('t972.pdf', DocumentFixtures::pdf(1))],
    ], ['Accept' => 'application/json'])->json('accepted.0.document.id');
    $grade = fn () => $this->getJson(route('studio.documents.index', [$this->workspace, 'view' => 'index']))->assertOk()->json('documents.0.grade');
    $item = function (string $grade, string $status, string $finished) use ($id) {
        $run = \App\Models\Studio\StudioRun::query()->create(['workspace_id' => $this->workspace->id, 'instruction' => 'שנו את השם', 'status' => 'completed']);

        return \App\Models\Studio\StudioRunItem::query()->create(['run_id' => $run->id, 'document_id' => $id, 'status' => $status, 'grade' => $grade, 'finished_at' => $finished]);
    };

    $item('yellow', 'approved', now()->subHour()->toDateTimeString());
    $later = $item('green', 'approved', now()->toDateTimeString());
    expect($grade())->toBe('green');

    // Undone: the cell goes back to what the run before it left.
    $later->forceFill(['status' => 'rolled_back'])->save();
    expect($grade())->toBe('yellow');
});

it('paints the map only with runs still open: nothing from a run undone or hidden, red and unchanged included, nor a rejected change', function () {
    $id = $this->post(route('studio.documents.store', $this->workspace), [
        'files' => [UploadedFile::fake()->createWithContent('t972.pdf', DocumentFixtures::pdf(1))],
    ], ['Accept' => 'application/json'])->json('accepted.0.document.id');
    $grade = fn () => $this->getJson(route('studio.documents.index', [$this->workspace, 'view' => 'index']))->assertOk()->json('documents.0.grade');
    $item = function (?string $grade, string $status, int $minutesAgo, string $runStatus = 'completed', bool $hidden = false) use ($id) {
        $run = \App\Models\Studio\StudioRun::query()->create(['workspace_id' => $this->workspace->id, 'instruction' => 'שנו את השם', 'status' => $runStatus, 'hidden_at' => $hidden ? now() : null]);

        return \App\Models\Studio\StudioRunItem::query()->create(['run_id' => $run->id, 'document_id' => $id, 'status' => $status, 'grade' => $grade, 'finished_at' => now()->subMinutes($minutesAgo)]);
    };

    // A full-library run left unapproved, then closed with "ביטול כל הבקשה":
    // its red and unchanged items keep their status, and still leave the map.
    $item('red', 'red', 60, 'rolled_back');
    $item(null, 'unchanged', 50, 'rolled_back');
    expect($grade())->toBeNull();

    // A run still open paints; a later change a person rejected does not.
    $item('yellow', 'yellow', 40);
    $item('green', 'rejected', 30);
    expect($grade())->toBe('yellow');

    // Nor does a run hidden from the lists.
    $item('green', 'green', 20, 'completed', hidden: true);
    expect($grade())->toBe('yellow');
});
