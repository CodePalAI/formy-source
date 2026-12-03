<?php

use App\Models\AdminAuditLog;
use App\Service\Studio\StudioAudit;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\StudioFakes;

/**
 * The whole library can always be taken out: a client that asks for `split`
 * gets a library larger than one ZIP as numbered parts, each built and polled
 * on its own. Without it, more than one ZIP holds is refused as before.
 */
beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    StudioFakes::engine();
    config(['studio.exports.max_documents' => 2]);

    [$this->user, $this->workspace] = StudioFakes::actingMember();

    $this->documents = [];
    foreach (['א', 'ב', 'ג', 'ד', 'ה'] as $index => $letter) {
        $this->documents[] = $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent("טופס-{$index}.docx", DocumentFixtures::docx("טופס {$letter}"))],
        ], ['Accept' => 'application/json'])->assertOk()->json('accepted.0.document.id');
    }
});

/** @return list<string> the names of the files in a stored export ZIP, report.csv aside */
function exportSplitZipFiles(string $workspaceId, string $exportId): array
{
    $local = tempnam(sys_get_temp_dir(), 'studio-export-split');
    file_put_contents($local, Storage::get("studio/{$workspaceId}/exports/{$exportId}.zip"));
    $zip = new ZipArchive();
    $zip->open($local);
    $names = [];
    for ($index = 0; $index < $zip->numFiles; $index++) {
        $names[] = (string) $zip->getNameIndex($index);
    }
    $zip->close();
    @unlink($local);

    return array_values(array_filter($names, fn (string $name) => $name !== 'report.csv'));
}

it('refuses a library larger than one ZIP when the client does not ask for parts', function () {
    $this->postJson(route('studio.exports.store', $this->workspace), [])
        ->assertStatus(422)
        ->assertJsonPath('message', trans('studio.export.too_many', ['count' => 2]));
});

it('exports the whole library as numbered parts, every document once', function () {
    config(['audit.categories.workspace' => true]);

    $response = $this->postJson(route('studio.exports.store', $this->workspace), ['split' => true])
        ->assertStatus(202)
        ->assertJsonPath('message', trans('studio.export.queued_parts', ['parts' => 3, 'count' => 2]));

    $exports = $response->json('exports');
    $batch = $response->json('batch_id');

    expect($exports)->toHaveCount(3)
        ->and($batch)->toBeString()
        ->and($response->json('export.id'))->toBe($exports[0]['id'])
        ->and(array_column($exports, 'part'))->toBe([1, 2, 3])
        ->and(array_unique(array_column($exports, 'parts')))->toBe([3])
        ->and(array_unique(array_column($exports, 'batch_id')))->toBe([$batch])
        ->and(array_column($exports, 'document_count'))->toBe([2, 2, 1]);

    $files = [];
    foreach ($exports as $export) {
        $status = $this->getJson(route('studio.exports.show', [$this->workspace, $export['id']]))->assertOk()->json('export');
        expect($status['status'])->toBe('ready')
            ->and($status['url'])->toContain('/studio-files')
            ->and($status['part'])->toBe($export['part'])
            ->and($status['file_name'])->toEndWith(sprintf('-part-%d-of-3.zip', $export['part']));
        $files = [...$files, ...exportSplitZipFiles((string) $this->workspace->id, $export['id'])];
    }

    expect($files)->toHaveCount(5)->and(array_unique($files))->toHaveCount(5);

    $audits = AdminAuditLog::query()->where('action', StudioAudit::EXPORTED)->get();
    expect($audits)->toHaveCount(3)
        ->and($audits->map(fn ($log) => data_get($log->meta, 'part'))->sort()->values()->all())->toBe([1, 2, 3])
        ->and($audits->map(fn ($log) => data_get($log->meta, 'parts'))->unique()->values()->all())->toBe([3])
        ->and($audits->map(fn ($log) => data_get($log->meta, 'batch_id'))->unique()->values()->all())->toBe([$batch]);
});

it('keeps a library that fits one ZIP as a single export, even when parts are allowed', function () {
    $response = $this->postJson(route('studio.exports.store', $this->workspace), [
        'split' => true,
        'document_ids' => array_slice($this->documents, 0, 2),
    ])->assertStatus(202)->assertJsonPath('message', trans('studio.export.queued'));

    expect($response->json('exports'))->toHaveCount(1)
        ->and($response->json('batch_id'))->toBeNull()
        ->and($response->json('export.part'))->toBeNull()
        ->and($response->json('export.parts'))->toBeNull()
        ->and($response->json('export.file_name'))->not->toContain('-part-');
});

it('splits a long selection too, and stops at the most parts allowed', function () {
    $response = $this->postJson(route('studio.exports.store', $this->workspace), [
        'split' => true,
        'document_ids' => $this->documents,
    ])->assertStatus(202);
    expect($response->json('exports'))->toHaveCount(3);

    config(['studio.exports.max_parts' => 2]);
    $this->postJson(route('studio.exports.store', $this->workspace), ['split' => true])
        ->assertStatus(422)
        ->assertJsonPath('message', trans('studio.export.too_many', ['count' => 4]));
});

it('lets only the person who asked poll a part', function () {
    $exports = $this->postJson(route('studio.exports.store', $this->workspace), ['split' => true])->assertStatus(202)->json('exports');

    $other = $this->createUser();
    $this->workspace->users()->attach($other->id, ['role' => 'admin']);
    $this->actingAs($other);

    $this->getJson(route('studio.exports.show', [$this->workspace, $exports[1]['id']]))->assertNotFound();
});
