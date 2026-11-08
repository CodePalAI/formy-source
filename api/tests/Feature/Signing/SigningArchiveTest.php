<?php

use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Services\Pdf\SubmissionPdfPathResolver;
use App\Services\Pdf\SubmissionPdfRenderer;
use App\Services\Pdf\SignedPdfArtifact;
use App\Services\Signing\SigningArchiveBuilder;
use App\Services\Signing\SigningFlowService;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;

/*
|--------------------------------------------------------------------------
| Downloading a routed document
|--------------------------------------------------------------------------
|
| A signing chain does not produce one document, it produces a sequence: the
| response as submitted, then the same document again after each person signed
| or approved it. Handing an owner only the last of those is handing them the
| version least useful in a dispute, and for a long time it was worse than
| that — the stored copy was written before anybody had signed at all, and
| nothing ever re-rendered it.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'pdf.enabled' => true,
    ]);

    Storage::fake(config('pdf.disk', config('filesystems.default')));

    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace);
    $this->form->update(['signing_flow_enabled' => true]);

    FormSigningStep::factory()->forForm($this->form)->atOrder(1)
        ->create(['assigned_email' => 'manager@example.com', 'label' => 'Manager']);
    FormSigningStep::factory()->forForm($this->form)->atOrder(2)
        ->create(['assigned_email' => 'director@example.com', 'label' => 'Director']);

    $this->submission = $this->form->submissions()->create([
        'data' => ['q' => 'the answer'],
        'status' => FormSubmission::STATUS_COMPLETED,
        'is_signed' => true,
    ]);

    SigningFlowService::make()->initiate($this->submission, $this->form->fresh());

    // A renderer that records what it was asked for, so the tests can assert
    // which stage each document represents without booting Chromium.
    $this->rendered = collect();
    $this->mock(SubmissionPdfRenderer::class, function ($mock) {
        $mock->shouldReceive('renderSubmission')
            ->andReturnUsing(function ($form, $submission, $upTo = null) {
                $this->rendered->push($upTo);

                return '%PDF-1.4 stage:' . var_export($upTo, true) . ' render:' . $this->rendered->count();
            });
    });
});

function archiveStageDecision(int $order, string $decision = 'approved'): void
{
    $participant = test()->submission->participants()->where('routing_order', $order)->first();

    $participant->forceFill([
        'decision' => $decision,
        'status' => \App\Models\Forms\FormSubmissionParticipant::STATUS_COMPLETED,
        'completed_at' => now(),
    ])->save();
    \Illuminate\Support\Facades\DB::transaction(function () use ($participant) {
        \App\Services\Signing\SigningChainEvidence::seal(test()->submission, $participant);
    });
    test()->submission->refresh();
}

function downloadArchive()
{
    return test()->get(route('open.forms.signing-flow.archive', [
        'id' => test()->form->id,
        'submissionId' => test()->submission->id,
    ]));
}

it('hands the owner the document as it stood at every stage', function () {
    archiveStageDecision(1);
    archiveStageDecision(2);

    $response = downloadArchive()->assertOk();

    expect($response->headers->get('content-type'))->toContain('application/zip');

    // Original, after the manager, after the director.
    expect($this->rendered->all())->toBe([0, 1, null]);
});

it('leaves out a stage nobody has reached yet', function () {
    archiveStageDecision(1);

    $response = downloadArchive()->assertOk();

    // The director has not acted, so there is no document showing that they
    // did. Rendering one would invent an approval.
    expect($this->rendered->all())->toBe([0, null]);
});

it('gives an unrouted response its original document and nothing else', function () {
    $plain = $this->form->submissions()->create([
        'data' => ['q' => 'x'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    $this->get(route('open.forms.signing-flow.archive', [
        'id' => $this->form->id,
        'submissionId' => $plain->id,
    ]))->assertOk();

    expect($this->rendered->all())->toBe([0]);
});

it('renders each stage once and reuses it afterwards', function () {
    // A stage that has been approved can never change what it looked like, so
    // re-rendering it on every download would burn a headless browser run per
    // stage for a file we already have.
    archiveStageDecision(1);
    archiveStageDecision(2);

    downloadArchive()->assertOk();
    $firstRun = $this->rendered->count();

    downloadArchive()->assertOk();

    expect($this->rendered->count())->toBe($firstRun);
});

it('keeps the stages of a superseded round apart from the new one', function () {
    archiveStageDecision(1);
    downloadArchive()->assertOk();

    $stage = collect($this->submission->fresh()->meta['signed_pdf_artifacts'])
        ->firstWhere('scope', 'stage-0');
    $before = Storage::disk($stage['disk'])->get($stage['path']);

    // A document sent back for changes re-runs the whole chain against new
    // text; stage one of round two is a different document from stage one of
    // round one, and one must not overwrite the other.
    $this->submission->forceFill(['revision' => 1])->save();

    expect(SubmissionPdfPathResolver::stagePathFor($this->form, $this->submission, 1, 0))
        ->not->toBe(SubmissionPdfPathResolver::stagePathFor($this->form, $this->submission, 0, 0))
        ->and($before)->toContain('%PDF');
});

it('refuses to hand somebody elses document over', function () {
    $stranger = $this->createUser();
    $this->actingAs($stranger, 'api');

    downloadArchive()->assertForbidden();
});

it('does not offer an archive when pdfs are switched off', function () {
    config(['pdf.enabled' => false]);

    downloadArchive()->assertStatus(404);
});

it('re-renders the stored pdf once the chain has moved on', function () {
    // The stored copy is written when the response lands, before anybody has
    // signed. Serving it forever hands the owner a contract showing none of
    // the approvals that are the entire point of the round-trip.
    $disk = config('pdf.disk', config('filesystems.default'));
    $path = SubmissionPdfPathResolver::pathFor($this->form, $this->submission);

    Storage::disk($disk)->put($path, '%PDF-1.4 before anyone signed');
    $this->submission->pdf_path = $path;
    $this->submission->save();

    $this->travel(1)->hour();
    archiveStageDecision(1);
    archiveStageDecision(2);

    $this->get(URL::signedRoute('open.forms.submissions.pdf', [
        'form' => $this->form->id,
        'submission' => $this->submission->id,
    ]))->assertOk();

    expect($this->rendered->all())->toBe([null])
        ->and(Storage::disk($disk)->get($this->submission->fresh()->pdf_path))->not->toContain('before anyone signed')
        ->and(Storage::disk($disk)->get($path))->toContain('before anyone signed');
});

it('preserves a legacy cached rendition without silently regenerating it', function () {
    $disk = config('pdf.disk', config('filesystems.default'));
    $path = SubmissionPdfPathResolver::pathFor($this->form, $this->submission);

    // Written the way production writes it: the row first, then the object.
    // The reverse order makes the row newer than the artifact rendered from
    // it, so the copy is stale the moment it lands and every later download
    // pays for a fresh render.
    $this->submission->pdf_path = $path;
    $this->submission->meta = null;
    $this->submission->save();
    Storage::disk($disk)->put($path, '%PDF-1.4 current');

    $this->get(URL::signedRoute('open.forms.submissions.pdf', [
        'form' => $this->form->id,
        'submission' => $this->submission->id,
    ]))->assertOk();

    expect($this->rendered->all())->toBe([]);
    $artifact = collect($this->submission->fresh()->meta['signed_pdf_artifacts'])->first();
    expect($artifact['provenance'])->toBe('legacy_pdf_capture');
});

it('leaves a freshly rendered document alone on the next download', function () {
    // The end-to-end version of the ordering rule: render once through the
    // real path, then ask again. A second render here means every download
    // starts a headless browser for a file we already have.
    $this->get(URL::signedRoute('open.forms.submissions.pdf', [
        'form' => $this->form->id,
        'submission' => $this->submission->id,
    ]))->assertOk();

    expect($this->rendered->all())->toBe([null]);

    $this->get(URL::signedRoute('open.forms.submissions.pdf', [
        'form' => $this->form->id,
        'submission' => $this->submission->id,
    ]))->assertOk();

    expect($this->rendered->all())->toBe([null]);
});

it('exports the already issued current original without generating a second stage-zero rendition', function () {
    $original = app(SignedPdfArtifact::class)->ensure(
        $this->form,
        $this->submission,
        app(SubmissionPdfRenderer::class),
    );
    $bytes = Storage::disk($original['disk'])->get($original['path']);
    $documents = app(SigningArchiveBuilder::class)->documents($this->form, $this->submission);

    expect($documents)->toHaveCount(1)
        ->and($documents[0]['path'])->toBe($original['path'])
        ->and($documents[0]['evidence']['pdf_sha256'])->toBe(hash('sha256', $bytes))
        ->and($this->rendered->all())->toBe([null])
        ->and($this->submission->fresh()->meta['signed_pdf_artifacts'])->toHaveCount(1);

    assertArchiveBytesMatchManifest([$bytes]);
    expect($this->rendered->all())->toBe([null]);
});

it('retains every issued state in the current revision and includes each artifact only once', function () {
    $artifacts = app(SignedPdfArtifact::class);
    $renderer = app(SubmissionPdfRenderer::class);
    $original = $artifacts->ensure($this->form, $this->submission, $renderer);
    archiveStageDecision(1);
    $manager = $artifacts->ensure($this->form, $this->submission, $renderer);
    archiveStageDecision(2);
    $director = $artifacts->ensure($this->form, $this->submission, $renderer);

    $builder = app(SigningArchiveBuilder::class);
    $documents = collect($builder->documents($this->form, $this->submission));
    expect($documents)->toHaveCount(5)
        ->and($documents->pluck('path')->all())->toContain($original['path'], $manager['path'], $director['path'])
        ->and($documents->pluck('name')->unique())->toHaveCount(5)
        ->and($documents->pluck('path')->unique())->toHaveCount(5)
        ->and($this->rendered->all())->toBe([null, null, null, 0, 1]);
    $again = $builder->documents($this->form, $this->submission);
    expect($again)->toBe($documents->all())
        ->and($this->rendered->all())->toBe([null, null, null, 0, 1]);

    assertArchiveBytesMatchManifest(array_map(
        fn ($record) => Storage::disk($record['disk'])->get($record['path']),
        [$original, $manager, $director],
    ));
});

it('retrieves preserved originals during corrections and keeps them after the new revision starts', function () {
    $renderer = app(SubmissionPdfRenderer::class);
    $artifacts = app(SignedPdfArtifact::class);
    $original = $artifacts->ensure($this->form, $this->submission, $renderer);
    archiveStageDecision(1, 'changes_requested');
    $participant = $this->submission->participants()->where('routing_order', 1)->first();
    expect(SigningFlowService::make()->requestChanges($this->submission, $participant))->toBeTrue();
    $this->submission->refresh();
    $requested = $artifacts->ensure($this->form, $this->submission, $renderer);
    $this->submission->update(['data' => ['q' => 'corrected answer']]);

    $documents = app(SigningArchiveBuilder::class)->documents($this->form, $this->submission);
    expect(collect($documents)->pluck('path')->all())->toEqualCanonicalizing([$original['path'], $requested['path']])
        ->and($this->rendered->all())->toBe([null, null])
        ->and($this->submission->revision)->toBe(0);
    // Corrected before the round's next revision: the sealed snapshot holds,
    // and names answers the response no longer has.
    expect(fn () => $artifacts->ensure($this->form, $this->submission, $renderer))
        ->toThrow(\App\Services\Pdf\SignedResponseAmendedException::class);
    $originalBytes = Storage::disk($original['disk'])->get($original['path']);
    $requestedBytes = Storage::disk($requested['disk'])->get($requested['path']);
    assertArchiveBytesMatchManifest([$originalBytes, $requestedBytes]);

    SigningFlowService::make()->resumeAfterChanges($this->submission);
    $this->submission->refresh();
    $documents = app(SigningArchiveBuilder::class)->documents($this->form, $this->submission);
    expect($this->submission->revision)->toBe(1)
        ->and($documents)->toHaveCount(3)
        ->and(collect($documents)->pluck('path')->all())->toContain($original['path'], $requested['path'])
        ->and($this->rendered->all())->toBe([null, null, null]);
    $current = collect($documents)->firstWhere('evidence.revision', 1);
    expect($current['evidence']['answers_sha256'])->toBe(FormSubmission::computeDocumentHash(['q' => 'corrected answer']));
    assertArchiveBytesMatchManifest([$originalBytes, $requestedBytes]);
});

it('does not invent historical PDFs from edited answers when no artifact was preserved', function () {
    archiveStageDecision(1, 'changes_requested');
    SigningFlowService::make()->requestChanges(
        $this->submission,
        $this->submission->participants()->where('routing_order', 1)->first(),
    );
    $this->submission->refresh()->update(['data' => ['q' => 'corrected answer']]);

    expect(app(SigningArchiveBuilder::class)->documents($this->form, $this->submission))->toBe([])
        ->and($this->rendered)->toBeEmpty();
});

it('exports preserved originals after an edited correction round is abandoned', function (string $terminalStatus) {
    $original = app(SignedPdfArtifact::class)->ensure(
        $this->form,
        $this->submission,
        app(SubmissionPdfRenderer::class),
    );
    archiveStageDecision(1, 'changes_requested');
    $service = SigningFlowService::make();
    expect($service->requestChanges(
        $this->submission,
        $this->submission->participants()->where('routing_order', 1)->first(),
    ))->toBeTrue();
    $this->submission->refresh()->update(['data' => ['q' => 'abandoned correction']]);
    expect($service->cancel($this->submission, $terminalStatus))->toBeTrue();
    $this->submission->refresh();

    $documents = app(SigningArchiveBuilder::class)->documents($this->form, $this->submission);
    expect($documents)->toHaveCount(1)
        ->and($documents[0]['path'])->toBe($original['path'])
        ->and($this->submission->routing_status)->toBe($terminalStatus)
        ->and($this->submission->data)->toBe(['q' => 'abandoned correction'])
        ->and($this->submission->meta['signed_pdf_artifacts'])->toBe([$original['state_hash'] => $original])
        ->and(SignedPdfArtifact::verifyRecord($this->submission, $original))->toBeTrue();
    assertArchiveBytesMatchManifest([Storage::disk($original['disk'])->get($original['path'])]);
    expect($this->rendered->all())->toBe([null]);
})->with([
    FormSubmission::ROUTING_CANCELLED, FormSubmission::ROUTING_DECLINED, FormSubmission::ROUTING_EXPIRED,
]);

it('exports preserved originals without rendering mismatched current source answers', function (string $status) {
    $original = app(SignedPdfArtifact::class)->ensure(
        $this->form,
        $this->submission,
        app(SubmissionPdfRenderer::class),
    );
    $this->submission->update(['data' => ['q' => 'different source answers'], 'routing_status' => $status]);

    $documents = app(SigningArchiveBuilder::class)->documents($this->form, $this->submission);
    expect($documents)->toHaveCount(1)
        ->and($documents[0]['path'])->toBe($original['path'])
        ->and($this->rendered->all())->toBe([null]);
})->with([FormSubmission::ROUTING_IN_PROGRESS, FormSubmission::ROUTING_COMPLETED]);

it('does not reconstruct missing PDFs for an abandoned unedited signing flow', function (string $status) {
    expect(SigningFlowService::make()->cancel($this->submission, $status))->toBeTrue();
    $this->submission->refresh();
    expect(app(SigningArchiveBuilder::class)->documents($this->form, $this->submission))->toBe([])
        ->and($this->rendered)->toBeEmpty();
})->with([
    FormSubmission::ROUTING_CANCELLED, FormSubmission::ROUTING_DECLINED, FormSubmission::ROUTING_EXPIRED,
]);

it('refuses a stale archive source before producing or retrieving any documents', function () {
    $stale = $this->submission->fresh();
    expect(SigningFlowService::make()->cancel($this->submission))->toBeTrue();
    expect(fn () => app(SigningArchiveBuilder::class)->documents($this->form, $stale))
        ->toThrow(\App\Exceptions\SubmissionRevisionException::class)
        ->and($this->rendered)->toBeEmpty();
});

it('fails closed on a damaged stored artifact in paused or abandoned correction rounds', function (string $damage, bool $priorRevision, string $status) {
    $record = app(SignedPdfArtifact::class)->ensure(
        $this->form,
        $this->submission,
        app(SubmissionPdfRenderer::class),
    );
    $meta = $this->submission->meta;
    switch ($damage) {
        case 'missing bytes':
            Storage::disk($record['disk'])->delete($record['path']);
            break;
        case 'changed bytes':
            Storage::disk($record['disk'])->put($record['path'], '%PDF-1.4 forged');
            break;
        case 'changed record':
            $meta['signed_pdf_artifacts'][$record['state_hash']]['pdf_sha256'] = str_repeat('0', 64);
            break;
        case 'reindexed record':
            $meta['signed_pdf_artifacts'][str_repeat('0', 64)] = $record;
            break;
        case 'invalid record':
            $meta['signed_pdf_artifacts'][$record['state_hash']] = 'invalid';
            break;
        case 'invalid inventory':
            $meta['signed_pdf_artifacts'] = 'invalid';
            break;
    }
    $this->submission->forceFill([
        'meta' => $meta,
        'revision' => $priorRevision ? 1 : 0,
        'routing_status' => $status,
        'data' => ['q' => 'correction'],
    ])->save();

    expect(fn () => app(SigningArchiveBuilder::class)->documents($this->form, $this->submission))
        ->toThrow(RuntimeException::class)
        ->and($this->rendered->all())->toBe([null]);
})->with([
    'missing bytes', 'changed bytes', 'changed record', 'reindexed record', 'invalid record', 'invalid inventory',
])->with([false, true])->with([FormSubmission::ROUTING_CHANGES_REQUESTED, FormSubmission::ROUTING_CANCELLED]);

function assertArchiveBytesMatchManifest(array $preservedBytes): void
{
    $response = downloadArchive()->assertOk();
    $disk = Storage::disk(config('pdf.disk', config('filesystems.default')));
    $disk->put('asserted-archive.zip', $response->streamedContent());
    $zip = new ZipArchive();
    expect($zip->open($disk->path('asserted-archive.zip')))->toBeTrue();
    try {
        $manifest = json_decode($zip->getFromName('evidence-manifest.json'), true, 512, JSON_THROW_ON_ERROR);
        $exported = [];
        $names = [];
        foreach ($manifest['documents'] as $document) {
            $bytes = $zip->getFromName($document['file']);
            expect($bytes)->toStartWith('%PDF-')
                ->and(hash('sha256', $bytes))->toBe($document['pdf_sha256'])
                ->and(strlen($bytes))->toBe($document['byte_length']);
            $exported[] = $bytes;
            $names[] = $document['file'];
        }
        expect(array_unique($names))->toHaveCount(count($names))
            ->and($zip->numFiles)->toBe(count($names) + 1);
        foreach ($preservedBytes as $bytes) {
            expect($exported)->toContain($bytes);
        }
    } finally {
        $zip->close();
        $disk->delete('asserted-archive.zip');
    }
}

it('answers a multi-signer response edited after its signers signed as such: no render, no retry, a 409 for the owner (FORMY-PHP-4V)', function () {
    archiveStageDecision(1);
    archiveStageDecision(2);
    $renderer = app(SubmissionPdfRenderer::class);
    app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $renderer);
    $rendered = $this->rendered->count();

    $this->submission->update(['data' => ['q' => 'edited after both signed']]);
    $edited = $this->submission->fresh();

    expect(\App\Services\Signing\SigningChainEvidence::verify($edited)['reason'])->toBe('content_changed')
        ->and(fn () => app(SignedPdfArtifact::class)->ensure($this->form, $edited, $renderer))
        ->toThrow(\App\Services\Pdf\SignedResponseAmendedException::class);

    (new \App\Jobs\Form\GenerateSubmissionPdfJob($edited->id))->handle($renderer);

    $url = URL::temporaryPublicSignedRoute(
        'open.forms.submissions.pdf',
        now()->addMinutes(5),
        ['form' => $this->form->id, 'submission' => $edited->id],
    );
    $this->get($url, ['Accept' => '*/*'])->assertStatus(409)->assertJson(['code' => 'signed_response_amended']);
    expect($this->rendered->count())->toBe($rendered);
});

