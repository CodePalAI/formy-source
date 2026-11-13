<?php

use App\Models\Studio\StudioDocument;
use App\Service\Studio\StudioVersioning;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\StudioFakes;
use Tests\Support\CompoundFileBuilder;

/**
 * Files go out of the studio in the format they came in: a PDF as a PDF, a
 * DOCX as a DOCX, and a DOC - which the engine edits as a DOCX - as a DOC
 * again, converted back. A conversion that fails sends the DOCX and says so;
 * no file is ever left out.
 */
beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    $this->converted = [];
    $this->convertFails = false;
    $this->checkOk = true;
    $this->checkCodes = ['doc_render_changed'];

    StudioFakes::engine([
        // An engine that converts back to DOC.
        'healthz' => ['status' => 'ok', 'engine_version' => '0.5.3.2'],
        'convert' => function (Request $request) {
            $this->converted[] = ['to' => $request['to'], 'pdfua' => $request['pdfua']];

            return $this->convertFails
                ? Http::response(['error' => ['code' => 'bad_request', 'message' => "'to' must be docx or pdf"]], 400)
                : ['engine_version' => '0.5.3.2', 'format' => 'doc', 'output_b64' => base64_encode(CompoundFileBuilder::wordDocument(['טופס ערוך'])),
                    'check' => ['ok' => $this->checkOk, 'reason_codes' => $this->checkOk ? [] : $this->checkCodes, 'summary_he' => 'x']];
        },
    ]);

    [$this->user, $this->workspace] = StudioFakes::actingMember();

    $upload = fn (string $name, string $contents) => $this->post(route('studio.documents.store', $this->workspace), [
        'files' => [UploadedFile::fake()->createWithContent($name, $contents)],
    ], ['Accept' => 'application/json'])->assertOk()->json('accepted.0.document.id');

    $this->pdf = $upload('בקשה.pdf', DocumentFixtures::pdf(1));
    $this->docx = $upload('הצהרה.docx', DocumentFixtures::docx('הצהרה'));
    $this->doc = $upload('ישן.doc', CompoundFileBuilder::wordDocument(['טופס ישן']));
    $this->docUntouched = $upload('ישן-בלי-שינוי.doc', CompoundFileBuilder::wordDocument(['טופס אחר']));

    // The engine edited the DOCX and the DOC: each has a DOCX version 2, current.
    $versioning = app(StudioVersioning::class);
    foreach ([$this->docx, $this->doc] as $id) {
        $document = StudioDocument::findOrFail($id);
        $version = $versioning->createVersion($document, $document->currentVersion, DocumentFixtures::docx('ערוך'), 'docx');
        $versioning->makeCurrent($document, $version);
    }
});

/** @return array{0: ZipArchive, 1: array<int, array<string, string>>, 2: string} */
function studioExportZip(string $path): array
{
    $local = tempnam(sys_get_temp_dir(), 'studio-export-format');
    file_put_contents($local, Storage::get($path));
    $zip = new ZipArchive();
    $zip->open($local);
    $csv = substr((string) $zip->getFromName('report.csv'), 3);
    $lines = array_map('str_getcsv', array_values(array_filter(explode("\n", $csv))));
    $header = array_shift($lines);
    $rows = array_map(fn (array $line) => array_combine($header, $line), $lines);

    return [$zip, $rows, $local];
}

it('exports every file in the format it came in, a changed DOC converted back', function () {
    $export = $this->postJson(route('studio.exports.store', $this->workspace), [
        'document_ids' => [$this->pdf, $this->docx, $this->doc, $this->docUntouched],
        // An older client's filter: no longer narrows anything.
        'formats' => ['pdf'],
    ])->assertStatus(202)->json('export');

    $status = $this->getJson(route('studio.exports.show', [$this->workspace, $export['id']]))->assertOk()->json('export');
    expect($status)->toMatchArray(['status' => 'ready', 'written' => 4, 'converted' => 1, 'converted_with_note' => 0, 'kept_docx' => 0, 'conversion_failed' => 0]);

    [$zip, $rows, $local] = studioExportZip("studio/{$this->workspace->id}/exports/{$export['id']}.zip");
    $byFile = collect($rows)->keyBy(trans('studio.export.report.exported_file', [], 'he'));
    $format = trans('studio.export.report.format', [], 'he');
    $conversion = trans('studio.export.report.conversion', [], 'he');

    expect($zip->locateName('בקשה.pdf'))->not->toBeFalse()
        ->and($zip->locateName('הצהרה.docx'))->not->toBeFalse()
        ->and($zip->locateName('ישן.doc'))->not->toBeFalse()
        ->and($zip->locateName('ישן.docx'))->toBeFalse()
        ->and($zip->locateName('ישן-בלי-שינוי.doc'))->not->toBeFalse()
        ->and($format)->toBe('פורמט')
        ->and($conversion)->toBe('המרה')
        ->and($byFile['בקשה.pdf'][$format])->toBe('pdf')
        ->and($byFile['בקשה.pdf'][$conversion])->toBe('')
        ->and($byFile['הצהרה.docx'][$conversion])->toBe('')
        ->and($byFile['ישן.doc'][$format])->toBe('doc')
        ->and($byFile['ישן.doc'][$conversion])->toBe('הומר בחזרה ל-DOC')
        ->and($byFile['ישן.doc'][trans('studio.export.report.sha256', [], 'he')])->toBe(hash('sha256', (string) $zip->getFromName('ישן.doc')))
        ->and($byFile['ישן-בלי-שינוי.doc'][$conversion])->toBe('')
        ->and(str_starts_with((string) $zip->getFromName('ישן.doc'), "\xD0\xCF\x11\xE0"))->toBeTrue()
        ->and($this->converted)->toBe([['to' => 'doc', 'pdfua' => false]]);
    $zip->close();
    @unlink($local);

    // Converted once: the next export takes the DOC kept next to the version.
    $this->postJson(route('studio.exports.store', $this->workspace), ['document_ids' => [$this->doc]])->assertStatus(202);
    expect($this->converted)->toHaveCount(1);
});

it('sends the DOCX and says so when the conversion back to DOC fails', function () {
    $this->convertFails = true;

    $export = $this->postJson(route('studio.exports.store', $this->workspace), ['document_ids' => [$this->doc, $this->pdf]])->assertStatus(202)->json('export');
    $status = $this->getJson(route('studio.exports.show', [$this->workspace, $export['id']]))->json('export');

    [$zip, $rows, $local] = studioExportZip("studio/{$this->workspace->id}/exports/{$export['id']}.zip");
    $row = collect($rows)->firstWhere(trans('studio.export.report.exported_file', [], 'he'), 'ישן.docx');

    expect($status)->toMatchArray(['written' => 2, 'converted' => 0, 'conversion_failed' => 1])
        ->and($zip->locateName('ישן.docx'))->not->toBeFalse()
        ->and($row[trans('studio.export.report.format', [], 'he')])->toBe('docx')
        ->and($row[trans('studio.export.report.conversion', [], 'he')])->toBe('ההמרה ל-DOC נכשלה – צורף DOCX');
    $zip->close();
    @unlink($local);
});

it('downloads a changed DOC as a DOC, and as the DOCX with a message when that fails', function () {
    $doc = StudioDocument::findOrFail($this->doc);

    $link = $this->getJson(route('studio.documents.download', [$this->workspace, $this->doc, 2]))->assertOk();
    expect($link->json('file_name'))->toEndWith('.doc')
        ->and($link->json('format'))->toBe('doc')
        ->and($link->json('conversion'))->toBe('converted')
        ->and($link->json('message'))->toBe(trans('studio.export.download_converted'));

    $original = $this->getJson(route('studio.documents.download', [$this->workspace, $this->doc, 1]))->assertOk();
    expect($original->json('file_name'))->toBe('ישן.doc')->and($original->json('conversion'))->toBeNull();

    $pdf = $this->getJson(route('studio.documents.download', [$this->workspace, $this->pdf, 1]))->assertOk();
    expect($pdf->json('format'))->toBe('pdf')->and($pdf->json('conversion'))->toBeNull()->and($pdf->json('message'))->toBeNull();

    // Another changed DOC, and an engine that cannot convert it.
    $this->convertFails = true;
    $versioning = app(StudioVersioning::class);
    $other = StudioDocument::findOrFail($this->docUntouched);
    $versioning->makeCurrent($other, $versioning->createVersion($other, $other->currentVersion, DocumentFixtures::docx('ערוך'), 'docx'));

    $failed = $this->getJson(route('studio.documents.download', [$this->workspace, $this->docUntouched, 2]))->assertOk();
    expect($failed->json('file_name'))->toEndWith('.docx')
        ->and($failed->json('format'))->toBe('docx')
        ->and($failed->json('conversion'))->toBe('failed')
        ->and($failed->json('message'))->toBe(trans('studio.export.download_conversion_failed'))
        ->and($doc->fresh()->versions()->count())->toBe(2);
});

it('sends a DOC whose check found a layout difference, and says it is worth a look', function () {
    $this->checkOk = false;

    $export = $this->postJson(route('studio.exports.store', $this->workspace), ['document_ids' => [$this->doc]])->assertStatus(202)->json('export');
    [$zip, $rows, $local] = studioExportZip("studio/{$this->workspace->id}/exports/{$export['id']}.zip");

    expect($zip->locateName('ישן.doc'))->not->toBeFalse()
        ->and($rows[0][trans('studio.export.report.conversion', [], 'he')])->toBe('הומר בחזרה ל-DOC – כדאי לבדוק את העימוד');
    $zip->close();
    @unlink($local);

    // From the DOC kept, the next download says the same, with no second conversion.
    $link = $this->getJson(route('studio.documents.download', [$this->workspace, $this->doc, 2]))->assertOk();
    expect($link->json('format'))->toBe('doc')
        ->and($link->json('flagged'))->toBeTrue()
        ->and($link->json('message'))->toBe(trans('studio.export.download_converted_flagged'))
        ->and($this->converted)->toHaveCount(1);
});

it('sends a changed DOC as its DOCX on an engine that does not convert to DOC yet, and says so, never asking it', function () {
    StudioFakes::engine(['healthz' => ['status' => 'ok', 'engine_version' => '0.5.3.1']]);
    \Illuminate\Support\Facades\Cache::forget('studio:docs-engine-version');

    $export = $this->postJson(route('studio.exports.store', $this->workspace), ['document_ids' => [$this->doc, $this->pdf]])->assertStatus(202)->json('export');
    $status = $this->getJson(route('studio.exports.show', [$this->workspace, $export['id']]))->json('export');
    [$zip, $rows, $local] = studioExportZip("studio/{$this->workspace->id}/exports/{$export['id']}.zip");
    $row = collect($rows)->firstWhere(trans('studio.export.report.exported_file', [], 'he'), 'ישן.docx');

    expect($status)->toMatchArray(['status' => 'ready', 'written' => 2, 'converted' => 0, 'conversion_failed' => 1])
        ->and($zip->locateName('ישן.docx'))->not->toBeFalse()
        ->and($row[trans('studio.export.report.conversion', [], 'he')])->toBe('ההמרה ל-DOC עדיין לא זמינה – צורף DOCX')
        ->and($this->converted)->toBe([]);
    $zip->close();
    @unlink($local);

    $link = $this->getJson(route('studio.documents.download', [$this->workspace, $this->doc, 2]))->assertOk();
    expect($link->json('format'))->toBe('docx')
        ->and($link->json('conversion'))->toBe('unavailable')
        ->and($link->json('message'))->toBe(trans('studio.export.download_conversion_unavailable'));
});

it('keeps the DOCX when the conversion moved words, lost a picture or changed the text, says which, and converts it once', function (array $codes, string $cell, string $download) {
    $this->checkOk = false;
    $this->checkCodes = $codes;

    $export = $this->postJson(route('studio.exports.store', $this->workspace), ['document_ids' => [$this->doc]])->assertStatus(202)->json('export');
    $status = $this->getJson(route('studio.exports.show', [$this->workspace, $export['id']]))->json('export');
    [$zip, $rows, $local] = studioExportZip("studio/{$this->workspace->id}/exports/{$export['id']}.zip");

    expect($status)->toMatchArray(['converted' => 0, 'converted_with_note' => 0, 'kept_docx' => 1, 'conversion_failed' => 0])
        ->and($zip->locateName('ישן.docx'))->not->toBeFalse()
        ->and($zip->locateName('ישן.doc'))->toBeFalse()
        ->and($rows[0][trans('studio.export.report.conversion', [], 'he')])->toBe($cell);
    $zip->close();
    @unlink($local);

    // The download reads what the export stored: the same reason, no second conversion.
    $link = $this->getJson(route('studio.documents.download', [$this->workspace, $this->doc, 2]))->assertOk();
    expect($link->json('format'))->toBe('docx')
        ->and($link->json('conversion'))->toBe('kept_docx')
        ->and($link->json('message'))->toBe(trans($download))
        ->and($this->converted)->toHaveCount(1);
})->with([
    // 8422 after the rename, on the live engine: the text the same, four words out of place.
    'words moved, the text the same' => [['doc_words_moved'], 'נשמר כ-DOCX, כי בהמרה ל-DOC זזו מילים ממקומן', 'studio.export.download_kept_docx_words_moved'],
    'words moved, and the layout' => [['doc_words_moved', 'doc_render_changed'], 'נשמר כ-DOCX, כי בהמרה ל-DOC זזו מילים ממקומן', 'studio.export.download_kept_docx_words_moved'],
    'a picture lost' => [['doc_images_lost', 'doc_words_moved'], 'נשמר כ-DOCX, כי בהמרה ל-DOC אבדה תמונה', 'studio.export.download_kept_docx_image_lost'],
    'the text changed' => [['doc_text_changed', 'doc_words_moved'], 'נשמר כ-DOCX, כי ההמרה ל-DOC שינתה את התוכן', 'studio.export.download_kept_docx'],
    'the pages changed' => [['doc_page_count_changed'], 'נשמר כ-DOCX, כי ההמרה ל-DOC שינתה את התוכן', 'studio.export.download_kept_docx'],
]);

it('sends the DOCX when the conversion could not be checked, and tries again next time', function () {
    $this->checkOk = false;
    $this->checkCodes = ['doc_check_unavailable'];

    $export = $this->postJson(route('studio.exports.store', $this->workspace), ['document_ids' => [$this->doc]])->assertStatus(202)->json('export');
    expect($this->getJson(route('studio.exports.show', [$this->workspace, $export['id']]))->json('export'))->toMatchArray(['converted' => 0, 'kept_docx' => 0, 'conversion_failed' => 1]);

    $this->postJson(route('studio.exports.store', $this->workspace), ['document_ids' => [$this->doc]])->assertStatus(202);
    expect($this->converted)->toHaveCount(2);
});

it('reads the engine\'s check: only layout alone lets the DOC go', function () {
    $verdict = fn (?array $check) => \App\Service\Studio\StudioOriginalFormat::verdict($check);

    expect($verdict(null))->toBe('converted')
        ->and($verdict(['ok' => true, 'reason_codes' => []]))->toBe('converted')
        ->and($verdict(['ok' => false, 'reason_codes' => ['doc_render_changed'], 'text' => ['ok' => true]]))->toBe('flagged')
        ->and($verdict(['ok' => false, 'reason_codes' => ['doc_render_changed'], 'text' => ['ok' => false]]))->toBe('kept_docx')
        ->and($verdict(['ok' => false, 'reason_codes' => ['doc_text_changed']]))->toBe('kept_docx')
        ->and($verdict(['ok' => false, 'reason_codes' => ['doc_images_lost']]))->toBe('kept_docx')
        ->and($verdict(['ok' => false, 'reason_codes' => ['doc_page_count_changed']]))->toBe('kept_docx')
        ->and($verdict(['ok' => false, 'reason_codes' => []]))->toBe('kept_docx')
        ->and($verdict(['ok' => false, 'reason_codes' => ['doc_check_unavailable']]))->toBe('failed');

    $reason = fn (?array $check) => \App\Service\Studio\StudioOriginalFormat::keptReason($check);
    expect($reason(['ok' => false, 'reason_codes' => ['doc_words_moved'], 'text' => ['ok' => true]]))->toBe('words_moved')
        ->and($reason(['ok' => false, 'reason_codes' => ['doc_words_moved'], 'text' => ['ok' => false]]))->toBe('content')
        ->and($reason(['ok' => false, 'reason_codes' => ['doc_images_lost', 'doc_words_moved']]))->toBe('image_lost')
        ->and($reason(['ok' => false, 'reason_codes' => ['doc_page_count_changed']]))->toBe('content')
        ->and($reason(null))->toBe('content');
});
