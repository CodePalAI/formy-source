<?php

use App\Events\Forms\FormSubmitted;
use App\Jobs\Form\GenerateSubmissionPdfJob;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Service\Forms\SubmissionFilePathService;
use App\Services\Pdf\SignedPdfArtifact;
use App\Services\Pdf\SubmissionPdfRenderer;
use App\Services\Signature\SignatureEvidenceIntegrity;
use App\Services\Signature\SignatureEvidenceVerifier;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Storage;

beforeEach(function () {
    config(['pdf.enabled' => true, 'pdf.disk' => 'local']);
    Storage::fake('local');
    Event::fake([FormSubmitted::class]);
    $user = $this->owner = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $this->form = $this->createForm($user, $workspace, [
        'title' => 'Original agreement',
        'properties' => [
            ['id' => 'name', 'type' => 'text', 'name' => 'Original label'],
            ['id' => 'signature', 'type' => 'signature', 'name' => 'Signature'],
        ],
        'pdf_settings' => ['include_signature_certificate' => true],
    ]);
    $job = new StoreFormSubmissionJob($this->form, [
        'name' => 'Signer',
        'signature' => \Tests\Helpers\SignatureFixtures::png(),
        'signature_consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
        'signature_audit_trail' => [['type' => 'signature_drawn']],
    ]);
    $job->handle();
    $this->submission = $this->form->submissions()->findOrFail($job->getSubmissionId());
    $this->renderer = Mockery::mock(SubmissionPdfRenderer::class);
    $this->renderer->shouldReceive('withSharedBrowser')->andReturnUsing(fn (callable $work) => $work());
});

it('binds exact generated PDF bytes separately from the signed answer digest', function () {
    $bytes = "%PDF-1.4\nartifact\n%%EOF";
    $this->renderer->shouldReceive('renderSubmission')->once()->andReturn($bytes);
    $record = app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer);
    $evidence = $this->submission->fresh()->meta['signature_evidence'];

    expect($record['pdf_sha256'])->toBe(hash('sha256', $bytes))
        ->and($record['answers_sha256'])->toBe($evidence['document_hash'])
        ->and($record['pdf_sha256'])->not->toBe($evidence['document_hash'])
        ->and(Storage::disk('local')->get($record['path']))->toBe($bytes)
        ->and($this->submission->pdf_path)->toBe($record['path'])
        ->and(SignatureEvidenceVerifier::verify($this->submission)['checks']['pdf_integrity'])->toBe('verified');
});

it('reuses original bytes despite changed settings or timestamps', function () {
    $this->renderer->shouldReceive('renderSubmission')->once()->andReturn('%PDF-1.4 original');
    $first = app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer);
    $this->travel(1)->day();
    $this->form->update(['title' => 'Replacement agreement', 'pdf_settings' => []]);
    $this->submission->touch();
    $second = app(SignedPdfArtifact::class)->ensure($this->form->fresh(), $this->submission, $this->renderer);

    expect($second)->toBe($first);
});

it('renders using the signing-time form snapshot without mutating stored answers', function () {
    $answers = $this->submission->data;
    $this->form->update(['title' => 'Changed title', 'properties' => []]);
    $this->renderer->shouldReceive('renderSubmission')->once()->andReturnUsing(function ($form, $submission) {
        expect($form->title)->toBe('Original agreement')
            ->and($form->properties[0]['name'])->toBe('Original label');
        $submission->data = ['renderer_only' => true];

        return '%PDF-1.4 snapshot';
    });

    app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer);
    expect($this->submission->fresh()->data)->toBe($answers);
});

it('rejects a changed or missing archived PDF rather than silently regenerating it', function (bool $missing) {
    $this->renderer->shouldReceive('renderSubmission')->once()->andReturn('%PDF-1.4 original');
    $record = app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer);
    if ($missing) {
        Storage::disk('local')->delete($record['path']);
    } else {
        Storage::disk('local')->put($record['path'], '%PDF-1.4 changed');
    }

    expect(SignatureEvidenceVerifier::verify($this->submission)['checks']['pdf_integrity'])->toBe('failed');
    expect(fn () => app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer))
        ->toThrow(RuntimeException::class, 'integrity failed');
})->with([true, false]);

it('refuses to authenticate a rewritten answers hash or signing-time snapshot', function (string $field) {
    $meta = $this->submission->meta;
    if ($field === 'document_hash') {
        $this->submission->data = ['name' => 'Replacement'];
        $meta['signature_evidence']['document_hash'] = \App\Models\Forms\FormSubmission::computeDocumentHash($this->submission->data);
    } else {
        $meta['signature_evidence']['form_snapshot']['title'] = 'Replacement';
    }
    $this->submission->meta = $meta;
    $this->submission->save();
    $this->renderer->shouldNotReceive('renderSubmission');

    expect(SignatureEvidenceVerifier::verify($this->submission)['valid'])->toBeFalse();
    expect(fn () => app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer))
        ->toThrow(RuntimeException::class, 'altered signature evidence');
})->with(['document_hash', 'form_snapshot']);

it('detects deletion of a new evidence authentication record', function () {
    $evidence = $this->submission->meta['signature_evidence'];
    unset($evidence['integrity']);
    expect(SignatureEvidenceIntegrity::verify($this->submission, $evidence))->toBe('failed');
});

it('rejects unencodable form text rather than authenticating an empty digest', function () {
    $this->form->title = "Invalid \xB1 title";
    expect(fn () => SignatureEvidenceIntegrity::snapshot($this->form))
        ->toThrow(JsonException::class);
});

it('does not downgrade an unauthenticated form snapshot by deleting the version too', function () {
    $meta = $this->submission->meta;
    unset($meta['signature_evidence']['integrity'], $meta['signature_evidence']['version']);
    $meta['signature_evidence']['form_snapshot']['title'] = 'Forged title';
    $this->submission->meta = $meta;
    $this->submission->save();
    expect(fn () => app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer))
        ->toThrow(RuntimeException::class, 'altered signature evidence');
});

it('keeps legacy evidence readable without claiming it was authenticated', function () {
    $evidence = $this->submission->meta['signature_evidence'];
    unset($evidence['integrity'], $evidence['version'], $evidence['form_snapshot']);
    $this->submission->meta = ['signature_evidence' => $evidence];
    expect(SignatureEvidenceVerifier::verify($this->submission)['checks']['evidence_authentication'])->toBe('unavailable');
});

it('verifies a supplied PDF checksum and rejects a different PDF', function () {
    $this->renderer->shouldReceive('renderSubmission')->once()->andReturn('%PDF-1.4 original');
    $record = app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer);
    $this->actingAsGuest();

    $this->postJson(route('signature.verify'), [
        'reference' => $this->submission->public_id,
        'pdf_sha256' => strtoupper($record['pdf_sha256']),
    ])->assertOk()->assertJsonPath('verification.pdf_artifact.matches_supplied_pdf', true)
        ->assertJsonPath('verification.valid', true);
    $this->postJson(route('signature.verify'), [
        'reference' => $this->submission->public_id,
        'pdf_sha256' => str_repeat('0', 64),
    ])->assertOk()->assertJsonPath('verification.pdf_artifact.matches_supplied_pdf', false)
        ->assertJsonPath('verification.valid', false);
    $this->postJson(route('signature.verify'), [
        'reference' => $this->submission->public_id, 'pdf_sha256' => 'invalid',
    ])->assertUnprocessable();
});

it('does not claim a supplied file was verified before a PDF exists', function () {
    $result = SignatureEvidenceVerifier::verify($this->submission, str_repeat('0', 64));
    expect($result['valid'])->toBeFalse()
        ->and($result['pdf_artifact']['status'])->toBe('unavailable')
        ->and($result['pdf_artifact']['matches_supplied_pdf'])->toBeNull();
});

it('refuses non-PDF output without saving an artifact', function () {
    $this->renderer->shouldReceive('renderSubmission')->once()->andReturn('<html>not a PDF</html>');
    expect(fn () => app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer))
        ->toThrow(RuntimeException::class, 'did not produce a PDF');
    expect($this->submission->fresh()->pdf_path)->toBeNull();
});

it('includes every immutable object in the explicit deletion inventory', function () {
    $this->renderer->shouldReceive('renderSubmission')->twice()->andReturn('%PDF-1.4 stage');
    $current = app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer);
    $stage = app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer, 0);
    $paths = collect(app(SubmissionFilePathService::class)->pdfDescriptors($this->submission))->pluck('path');
    expect($paths)->toContain($current['path'], $stage['path']);
});

it('exports exact signed bytes and separate checksums in the bulk PDF manifest', function () {
    $this->renderer->shouldReceive('renderSubmission')->once()->andReturn('%PDF-1.4 exported');
    app()->instance(SubmissionPdfRenderer::class, $this->renderer);
    $this->mock(\App\Services\Pdf\PdfDriver::class)->shouldReceive('producesRealPdfs')->andReturn(true);
    $disk = Storage::fake('signed-export-test');
    $directory = $disk->path('');
    $path = $disk->path('export.zip');
    app(\App\Service\Forms\SubmissionArchiveWriter::class)->write(
        $path,
        $directory,
        $this->form,
        [$this->submission],
        'pdf_zip',
    );
    $zip = new ZipArchive();
    expect($zip->open($path))->toBeTrue();
    try {
        $manifest = json_decode(trim($zip->getFromName('manifest.jsonl')), true, 512, JSON_THROW_ON_ERROR);
        $bytes = $zip->getFromName($manifest['file']);
        expect($bytes)->toBe('%PDF-1.4 exported')
            ->and($manifest['evidence']['pdf_sha256'])->toBe(hash('sha256', $bytes))
            ->and($manifest['evidence']['answers_sha256'])->toBe($this->submission->meta['signature_evidence']['document_hash'])
            ->and($manifest['evidence']['provenance'])->toBe('signing_snapshot');
    } finally {
        $zip->close();
    }
});

it('proactively generates evidence PDFs only for signed records with the certificate setting', function () {
    expect(GenerateSubmissionPdfJob::isEnabledFor($this->form, $this->submission))->toBeTrue();
    $this->submission->is_signed = false;
    expect(GenerateSubmissionPdfJob::isEnabledFor($this->form, $this->submission))->toBeFalse();
    $this->submission->is_signed = true;
    $this->form->pdf_settings = ['include_signature_certificate' => false];
    expect(GenerateSubmissionPdfJob::isEnabledFor($this->form, $this->submission))->toBeFalse();
});

it('preserves earlier artifacts while verifying a newly signed correction separately', function () {
    $this->renderer->shouldReceive('renderSubmission')->twice()->andReturn('%PDF-1.4 original', '%PDF-1.4 corrected');
    $original = app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer);
    $this->form->update(['signing_flow_enabled' => true]);
    \App\Models\Forms\FormSigningStep::factory()->forForm($this->form)->create();
    $this->submission->forceFill([
        'revision' => 1,
        'data' => array_merge($this->submission->data, ['name' => 'Corrected name']),
    ])->save();
    $due = \App\Services\Signing\SigningFlowService::make()->initiate($this->submission, $this->form);
    $participant = $due[0];
    $participant->forceFill([
        'decision' => 'approved',
        'signature' => 'typed:Current signer',
        'completed_at' => now(),
    ])->save();
    \Illuminate\Support\Facades\DB::transaction(function () use ($participant) {
        \App\Services\Signing\SigningChainEvidence::seal($this->submission, $participant);
    });
    $this->submission->refresh();

    $corrected = app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer);
    expect($corrected['path'])->not->toBe($original['path'])
        ->and(Storage::disk('local')->get($original['path']))->toBe('%PDF-1.4 original')
        ->and(SignatureEvidenceVerifier::verify($this->submission)['valid'])->toBeTrue()
        ->and(SignatureEvidenceVerifier::verify($this->submission)['checks']['signing_chain'])->toBe('verified');

    $meta = $this->submission->meta;
    unset($meta['signing_form_snapshots']['1']);
    $this->submission->meta = $meta;
    $this->submission->save();
    expect(fn () => app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer))
        ->toThrow(RuntimeException::class, 'snapshot for this signing revision is missing');
});

it('does not accept a valid artifact reindexed under a different document state', function () {
    $this->renderer->shouldReceive('renderSubmission')->once()->andReturn('%PDF-1.4 original');
    $record = app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer);
    $this->submission->revision = 1;
    $meta = $this->submission->meta;
    $meta['signed_pdf_artifacts'][SignedPdfArtifact::stateHash($this->submission)] = $record;
    $this->submission->meta = $meta;
    $this->submission->save();

    expect(SignedPdfArtifact::verification($this->submission)['status'])->toBe('failed');
    expect(fn () => SignedPdfArtifact::readCurrentBytes($this->submission))
        ->toThrow(RuntimeException::class, 'no authenticated artifact');
});

it('preserves a legacy issued PDF instead of rendering todays form', function () {
    $meta = $this->submission->meta;
    unset($meta['signature_evidence']['integrity'], $meta['signature_evidence']['version'], $meta['signature_evidence']['form_snapshot']);
    $this->submission->meta = $meta;
    $this->submission->pdf_path = 'legacy.pdf';
    $this->submission->save();
    Storage::disk('local')->put('legacy.pdf', '%PDF-1.4 historical bytes');
    $this->form->update(['title' => 'Changed wording']);
    $this->renderer->shouldNotReceive('renderSubmission');
    $artifact = app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer);
    expect($artifact['provenance'])->toBe('legacy_pdf_capture')
        ->and($artifact['generated_at'])->toBeNull()
        ->and($artifact['recorded_at'])->not->toBeNull()
        ->and(Storage::disk('local')->get($artifact['path']))->toBe('%PDF-1.4 historical bytes');
});

it('labels a legacy reconstruction when no signing-time PDF or layout exists', function () {
    $meta = $this->submission->meta;
    unset($meta['signature_evidence']['integrity'], $meta['signature_evidence']['version'], $meta['signature_evidence']['form_snapshot']);
    $this->submission->meta = $meta;
    $this->submission->save();
    $this->renderer->shouldReceive('renderSubmission')->once()->andReturnUsing(function ($form) {
        expect($form->title)->toStartWith('Reconstructed copy');

        return '%PDF-1.4 reconstruction';
    });
    $artifact = app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer);
    expect($artifact['provenance'])->toBe('legacy_reconstruction');
});

it('renders a snapshot that is not an array as a labelled reconstruction, not as signing-time', function () {
    $meta = $this->submission->meta;
    $meta['signature_evidence']['form_snapshot'] = 'not a snapshot';
    $this->submission->meta = $meta;
    $this->submission->save();
    $this->renderer->shouldReceive('renderSubmission')->once()->andReturnUsing(function ($form) {
        expect($form->title)->toStartWith('Reconstructed copy');

        return '%PDF-1.4 reconstruction';
    });

    $render = (new ReflectionMethod(SignedPdfArtifact::class, 'render'))
        ->invoke(app(SignedPdfArtifact::class), $this->form, $this->submission->fresh(), $this->renderer, null, false);

    expect($render['provenance'])->toBe('legacy_reconstruction');
});

it('keeps artifact identity stable when an asynchronous provider result is appended', function () {
    $this->renderer->shouldReceive('renderSubmission')->once()->andReturn('%PDF-1.4 original');
    $original = app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer);
    (new \App\Services\Signature\Seal\SignatureSealService(new \App\Services\Signature\Seal\NullSealProvider()))
        ->apply($this->submission);
    $same = app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer);
    expect($same)->toBe($original)
        ->and(SignedPdfArtifact::verification($this->submission)['status'])->toBe('verified');
});

it('does not lose artifact records generated while a seal provider is responding', function () {
    $this->renderer->shouldReceive('renderSubmission')->once()->andReturn('%PDF-1.4 original');
    $provider = Mockery::mock(\App\Services\Signature\Seal\SealProvider::class);
    $provider->shouldReceive('name')->once()->andReturn('test');
    $provider->shouldReceive('seal')->once()->andReturnUsing(function () {
        app(SignedPdfArtifact::class)->ensure($this->form, $this->submission->fresh(), $this->renderer);

        return \App\Services\Signature\Seal\SealResult::sealed('test', 'receipt', '2026-09-01T12:00:00Z');
    });
    (new \App\Services\Signature\Seal\SignatureSealService($provider))->apply($this->submission);
    $this->submission->refresh();
    expect($this->submission->meta['signed_pdf_artifacts'])->toHaveCount(1)
        ->and(SignedPdfArtifact::verification($this->submission)['status'])->toBe('verified');
});

it('erases orphaned PDF writes after rollback and a nondeterministic retry', function () {
    $this->renderer->shouldReceive('renderSubmission')->twice()->andReturn('%PDF-1.4 first', '%PDF-1.4 retry');
    expect(fn () => \Illuminate\Support\Facades\DB::transaction(function () {
        app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer);
        throw new RuntimeException('Simulated commit failure');
    }))->toThrow(RuntimeException::class, 'Simulated commit failure');
    $this->submission->refresh();
    app(SignedPdfArtifact::class)->ensure($this->form, $this->submission, $this->renderer);
    $prefix = sprintf('forms/%d/submissions/%d/evidence', $this->form->id, $this->submission->id);
    expect(Storage::disk('local')->files($prefix))->toHaveCount(2);

    app(\App\Service\Forms\DeleteFormSubmission::class)->deleteReviewed(
        $this->owner,
        $this->form,
        $this->form->definition_revision,
        [$this->submission->id => $this->submission->submission_revision],
    );
    foreach (\App\Models\Forms\FormSubmissionFileDeletion::all() as $deletion) {
        (new \App\Jobs\Form\DeletePendingSubmissionFile($deletion->id))->handle();
    }
    expect(Storage::disk('local')->files($prefix))->toBe([]);
});

/** The signed response with an answer the owner changed after it was signed. */
function signedPdfAmended(object $test): \App\Models\Forms\FormSubmission
{
    StoreFormSubmissionJob::forOwner(
        $test->owner,
        $test->submission,
        $test->form->definition_revision,
        $test->submission->submission_revision,
        ['name' => 'Amended after signing', 'signature' => \Tests\Helpers\SignatureFixtures::png()],
    )->handle();

    return $test->submission->fresh();
}

it('answers an owner\'s amendment after signing for what it is, rendering nothing (FORMY-PHP-4T)', function () {
    // The evidence still names the answers that were signed, intact; the
    // stored answers are the owner's. No PDF of them may present as signed.
    $amended = signedPdfAmended($this);
    $this->renderer->shouldNotReceive('renderSubmission');

    expect(SignatureEvidenceIntegrity::verify($amended, $amended->meta['signature_evidence']))->toBe('verified')
        ->and(fn () => app(SignedPdfArtifact::class)->ensure($this->form, $amended, $this->renderer))
        ->toThrow(\App\Services\Pdf\SignedResponseAmendedException::class, 'answers were changed after they were signed');

    // The proactive render finishes instead of failing three times into
    // failed_jobs: a retry could never make that PDF.
    (new GenerateSubmissionPdfJob($amended->id))->handle($this->renderer);
    expect($amended->fresh()->meta['signed_pdf_artifacts'] ?? [])->toBe([]);
});

it('tells the owner a signed response was edited after signing instead of a temporary failure (FORMY-PHP-4V)', function () {
    $amended = signedPdfAmended($this);
    app()->instance(SubmissionPdfRenderer::class, $this->renderer);
    $this->renderer->shouldNotReceive('renderSubmission');
    $url = \Illuminate\Support\Facades\URL::temporaryPublicSignedRoute(
        'open.forms.submissions.pdf',
        now()->addMinutes(5),
        ['form' => $this->form->id, 'submission' => $amended->id],
    );

    // As the dashboard's fetch asks for it.
    $this->get($url, ['Accept' => '*/*'])
        ->assertStatus(409)
        ->assertJson([
            'code' => 'signed_response_amended',
            'message' => trans('messages.form_submission.pdf_amended_after_signing'),
        ]);

    // A respondent's thank-you link opens it in a tab: a page in the form's
    // language, never raw JSON.
    $locale = $this->form->language === 'en' ? 'en' : 'he';
    $page = $this->get($url, ['Accept' => 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'])
        ->assertStatus(409)
        ->assertHeader('Content-Type', 'text/html; charset=UTF-8')
        ->assertSee(trans('messages.form_submission.pdf_amended_after_signing_title', [], $locale))
        ->assertSee(trans('messages.form_submission.pdf_amended_after_signing', [], $locale))
        ->assertSee(trans('messages.form_submission.pdf_amended_after_signing_help', [], $locale));
    expect($page->getContent())->toContain('lang="' . $locale . '"')
        ->and($page->headers->get('Cache-Control'))->toContain('no-store');
});

it('withholds an amended signed response from a PDF archive without failing the rest', function () {
    $amended = signedPdfAmended($this);
    $this->renderer->shouldNotReceive('renderSubmission');
    app()->instance(SubmissionPdfRenderer::class, $this->renderer);
    $this->mock(\App\Services\Pdf\PdfDriver::class)->shouldReceive('producesRealPdfs')->andReturn(true);
    $disk = Storage::fake('amended-export-test');
    $path = $disk->path('export.zip');

    app(\App\Service\Forms\SubmissionArchiveWriter::class)->write($path, $disk->path(''), $this->form, [$amended], 'pdf_zip');

    $zip = new ZipArchive();
    expect($zip->open($path))->toBeTrue();
    try {
        $manifest = json_decode(trim($zip->getFromName('manifest.jsonl')), true, 512, JSON_THROW_ON_ERROR);
        expect($manifest)->toMatchArray(['kind' => 'pdf_withheld', 'reason' => 'edited_after_signing'])
            ->and($zip->numFiles)->toBe(1);
    } finally {
        $zip->close();
    }
});

