<?php

use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioDocumentVersion;
use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunItem;
use App\Service\Studio\StudioVersioning;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\StudioFakes;

/**
 * B-P03: a form's history numbers only the versions that reached the
 * library - the file it came as, and what a person approved - in the order
 * they did. A run's result nobody approved (waiting, rejected, or undone
 * before approval) is a proposal under its run, with no number, and a run
 * hidden from the lists hides what it made. The same number is used
 * everywhere one is shown: the history, the library, the download's file
 * name, the restore message and the export's report.
 */
beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    StudioFakes::engine();
    [$this->user, $this->workspace] = StudioFakes::actingMember();

    $this->document = StudioDocument::findOrFail($this->post(route('studio.documents.store', $this->workspace), [
        'files' => [UploadedFile::fake()->createWithContent('בקשה.pdf', DocumentFixtures::pdf(1))],
    ], ['Accept' => 'application/json'])->json('accepted.0.document.id'));
    $this->source = $this->document->currentVersion;

    // A run's result on the form, the item as the run left it.
    $this->result = function (string $instruction, string $status, ?string $reviewedAt = null, string $runStatus = StudioRun::STATUS_COMPLETED, bool $current = false): StudioDocumentVersion {
        $run = StudioRun::query()->create(['workspace_id' => $this->workspace->id, 'instruction' => $instruction, 'status' => $runStatus, 'created_by' => $this->user->id]);
        $document = $this->document->fresh();
        $version = app(StudioVersioning::class)->createVersion($document, $this->source, DocumentFixtures::pdf(1), 'pdf', $run);
        StudioRunItem::query()->create([
            'run_id' => $run->id, 'document_id' => $document->id, 'status' => $status, 'grade' => 'green',
            'base_version_id' => $this->source->id, 'result_version_id' => $version->id, 'reviewed_at' => $reviewedAt,
        ]);
        if ($current) {
            app(StudioVersioning::class)->makeCurrent($document, $version);
        }

        return $version;
    };
    $this->show = fn () => $this->getJson(route('studio.documents.show', [$this->workspace, $this->document->id]))->assertOk()->json('document');
});

it('numbers only what reached the library, in the order it did, and lists the rest as proposals', function () {
    // A rehearsal undone before anything was approved: stored as version 2.
    $rehearsal = ($this->result)('rehearsal', StudioRunItem::STATUS_ROLLED_BACK, null, StudioRun::STATUS_ROLLED_BACK);
    // A change approved, and live.
    $approved = ($this->result)('the real change', StudioRunItem::STATUS_APPROVED, now()->toDateTimeString(), current: true);
    $waiting = ($this->result)('waiting for review', StudioRunItem::STATUS_YELLOW, null, StudioRun::STATUS_COMPLETED_WITH_ISSUES);
    $rejected = ($this->result)('rejected', StudioRunItem::STATUS_REJECTED, now()->toDateTimeString());

    $document = ($this->show)();

    expect($approved->number)->toBe(3)
        ->and(collect($document['versions'])->map(fn (array $version) => [$version['id'], $version['number'], $version['is_current']])->all())->toBe([
            [$approved->id, 2, true],
            [$this->source->id, 1, false],
        ])
        ->and($document['current_version']['number'])->toBe(2)
        ->and($document['versions_count'])->toBe(2)
        ->and(collect($document['proposals'])->map(fn (array $proposal) => [$proposal['id'], $proposal['state'], $proposal['label_he'], $proposal['run']['instruction']])->all())->toEqualCanonicalizing([
            [$rehearsal->id, 'not_approved', 'הצעה שלא אושרה', 'rehearsal'],
            [$waiting->id, 'pending', 'ממתינה לאישור', 'waiting for review'],
            [$rejected->id, 'not_approved', 'הצעה שלא אושרה', 'rejected'],
        ]);

    // The library row says the same.
    $row = collect($this->getJson(route('studio.documents.index', $this->workspace))->assertOk()->json('data'))->firstWhere('id', $this->document->id);
    expect($row['current_version']['number'])->toBe(2)
        ->and($row['versions_count'])->toBe(2);
});

it('keeps the number of a version approved and then undone, and numbers by when each was approved', function () {
    // Made first, approved last.
    $late = ($this->result)('approved last', StudioRunItem::STATUS_APPROVED, now()->addMinutes(10)->toDateTimeString(), current: true);
    $undone = ($this->result)('approved, then undone', StudioRunItem::STATUS_ROLLED_BACK, now()->toDateTimeString(), StudioRun::STATUS_ROLLED_BACK);

    $versions = collect(($this->show)()['versions'])->keyBy('id');

    expect($versions[$undone->id])->toMatchArray(['number' => 2, 'undone' => true, 'is_current' => false])
        ->and($versions[$late->id])->toMatchArray(['number' => 3, 'undone' => false, 'is_current' => true])
        ->and($versions[$this->source->id]['number'])->toBe(1);
});

it('hides what a run hidden from the lists made, unless it is current', function () {
    $rehearsal = ($this->result)('rehearsal', StudioRunItem::STATUS_ROLLED_BACK, now()->toDateTimeString(), StudioRun::STATUS_ROLLED_BACK);
    $live = ($this->result)('hidden, yet live', StudioRunItem::STATUS_APPROVED, now()->addMinute()->toDateTimeString(), current: true);
    StudioRun::query()->whereIn('id', [$rehearsal->run_id, $live->run_id])->update(['hidden_at' => now()]);

    $document = ($this->show)();

    expect(collect($document['versions'])->pluck('number', 'id')->all())->toBe([$live->id => 2, $this->source->id => 1])
        ->and($document['proposals'])->toBe([])
        ->and($document['runs'])->toBe([]);
});

it('restores only a version that reached the library, and says its number everywhere', function () {
    config(['app.locale' => 'he']);
    $proposal = ($this->result)('rehearsal', StudioRunItem::STATUS_ROLLED_BACK, null, StudioRun::STATUS_ROLLED_BACK);
    $approved = ($this->result)('the real change', StudioRunItem::STATUS_APPROVED, now()->toDateTimeString(), current: true);

    $this->postJson(route('studio.documents.rollback', [$this->workspace, $this->document->id]), ['version_id' => $proposal->id])
        ->assertStatus(422)->assertJsonPath('message', 'אפשר לשחזר רק גרסה שנכנסה לספרייה.');
    expect($this->document->fresh()->current_version_id)->toBe($approved->id);

    $this->postJson(route('studio.documents.rollback', [$this->workspace, $this->document->id]), ['version_id' => $this->source->id])
        ->assertOk()->assertJsonPath('message', 'הטופס הוחזר לגרסה 1.');
    $this->postJson(route('studio.documents.rollback', [$this->workspace, $this->document->id]), ['version_id' => $approved->id])
        ->assertOk()->assertJsonPath('message', 'הטופס הוחזר לגרסה 2.');

    $download = fn (StudioDocumentVersion $version) => $this->getJson(route('studio.documents.download', [$this->workspace, $this->document->id, $version->id]))->assertOk()->json('file_name');
    expect($download($approved))->toBe($this->document->title . ' v2.pdf')
        ->and($download($proposal))->toBe($this->document->title . ' (הצעה).pdf')
        ->and($download($this->source))->toBe('בקשה.pdf');
});

it('reports the exported version and the count as the history numbers them', function () {
    ($this->result)('rehearsal', StudioRunItem::STATUS_ROLLED_BACK, null, StudioRun::STATUS_ROLLED_BACK);
    ($this->result)('the real change', StudioRunItem::STATUS_APPROVED, now()->toDateTimeString(), current: true);

    $export = $this->postJson(route('studio.exports.store', $this->workspace), ['document_ids' => [$this->document->id]])->assertStatus(202)->json('export');
    $local = tempnam(sys_get_temp_dir(), 'studio-versions');
    file_put_contents($local, Storage::get("studio/{$this->workspace->id}/exports/{$export['id']}.zip"));
    $zip = new ZipArchive();
    $zip->open($local);
    $lines = array_map('str_getcsv', array_values(array_filter(explode("\n", substr((string) $zip->getFromName('report.csv'), 3)))));
    $row = array_combine(array_shift($lines), $lines[0]);
    @unlink($local);

    expect($row['גרסה שיוצאה'])->toBe('2')
        ->and($row['מספר גרסאות'])->toBe('2');
});
