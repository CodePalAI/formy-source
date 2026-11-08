<?php

use App\Events\Forms\FormSubmitted;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Listeners\Signature\ApplySignatureSealListener;
use App\Models\AdminAuditLog;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionFile;
use App\Service\Forms\FormSummaryService;
use App\Service\Storage\FileUploadPathService;
use App\Services\Signature\Seal\SealProvider;
use App\Services\Signature\Seal\SealResult;
use App\Services\Signature\Seal\SignatureSealService;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    config([
        'queue.default' => 'database',
        'mail.default' => 'array',
        'cache.default' => 'array',
        'filesystems.default' => 'local',
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
    ]);
    Http::preventStrayRequests();

    $this->preservationUser = $this->actingAsProUser();
    $this->preservationWorkspace = $this->createUserWorkspace($this->preservationUser);
    $this->preservationForm = $this->createForm($this->preservationUser, $this->preservationWorkspace, [
        'visibility' => 'public',
        'enable_partial_submissions' => true,
        'properties' => [
            ['id' => 'answer', 'name' => 'Answer', 'type' => 'text', 'required' => false],
        ],
    ]);
    expect(DB::transactionLevel())->toBe(0)
        ->and($this->preservationForm->hasFeature('partial_submissions'))->toBeTrue()
        ->and($this->preservationForm->enable_partial_submissions)->toBeTrue();

    (new StoreFormSubmissionJob($this->preservationForm, [
        'answer' => 'Private draft',
        'is_partial' => true,
    ]))->handle();
    $this->preservationSubmission = $this->preservationForm->submissions()->sole()
        ->setRelation('form', $this->preservationForm);
    expect($this->preservationSubmission->status)->toBe(FormSubmission::STATUS_PARTIAL)
        ->and($this->preservationSubmission->completed_at)->toBeNull();

    $this->preservationEvents = [];
    Event::listen(FormSubmitted::class, function (FormSubmitted $event): void {
        if ($event->form->id === $this->preservationForm->id) {
            $this->preservationEvents[] = [
                'event' => $event,
                'transaction_level' => DB::transactionLevel(),
            ];
        }
    });
});

it('defers the actual owner completion audit until the outer commit without copying answers', function () {
    config([
        'audit.enabled' => true,
        'audit.categories.submission' => true,
        'audit.sample_rates.submission' => 1.0,
    ]);
    $initialRevision = $this->preservationSubmission->submission_revision;
    $job = StoreFormSubmissionJob::forOwner(
        $this->preservationUser,
        $this->preservationSubmission,
        $this->preservationForm->definition_revision,
        $initialRevision,
        ['answer' => 'Private completed answer'],
    );

    DB::beginTransaction();
    try {
        $job->handle();
        $completed = $job->committedSubmission();
        expect(DB::transactionLevel())->toBe(1)
            ->and($completed->status)->toBe(FormSubmission::STATUS_COMPLETED)
            ->and($completed->submission_revision)->toBe($initialRevision + 1)
            ->and($completed->completed_at)->not->toBeNull()
            ->and(AdminAuditLog::where('action', 'submission.completed')->count())->toBe(0);
        DB::commit();
    } finally {
        if (DB::transactionLevel() > 0) {
            DB::rollBack(0);
        }
    }

    $completed = $this->preservationSubmission->fresh();
    $completedAt = $completed->completed_at->toISOString();
    $audit = AdminAuditLog::forTarget($completed->getMorphClass(), $completed->id)
        ->where('action', 'submission.completed')->sole();
    expect(DB::transactionLevel())->toBe(0)
        ->and($audit->actor_id)->toBe($this->preservationUser->id)
        ->and($audit->workspace_id)->toBe($this->preservationWorkspace->id)
        ->and($audit->meta)->toBe([
            'form_id' => $this->preservationForm->id,
            'status' => FormSubmission::STATUS_COMPLETED,
        ])
        ->and(json_encode($audit->getAttributes(), JSON_THROW_ON_ERROR))->not->toContain('Private completed answer');

    StoreFormSubmissionJob::forOwner(
        $this->preservationUser,
        $completed,
        $this->preservationForm->definition_revision,
        $completed->submission_revision,
        ['answer' => 'Private amended answer'],
    )->handle();
    expect($completed->fresh()->completed_at->toISOString())->toBe($completedAt)
        ->and(AdminAuditLog::where('action', 'submission.completed')->count())->toBe(1)
        ->and($audit->fresh()->getAttributes())->toBe($audit->getAttributes());
});

it('discards the owner completion audit on outer rollback without erasing an observed synchronous event', function () {
    config([
        'audit.enabled' => true,
        'audit.categories.submission' => true,
        'audit.sample_rates.submission' => 1.0,
    ]);
    $originalAnswers = $this->preservationSubmission->data;
    $initialRevision = $this->preservationSubmission->submission_revision;
    $job = StoreFormSubmissionJob::forOwner(
        $this->preservationUser,
        $this->preservationSubmission,
        $this->preservationForm->definition_revision,
        $initialRevision,
        ['answer' => 'Rolled-back completed answer'],
    );

    DB::beginTransaction();
    try {
        $job->handle();
        expect(DB::transactionLevel())->toBe(1)
            ->and($job->committedSubmission()->status)->toBe(FormSubmission::STATUS_COMPLETED)
            ->and($job->committedSubmission()->submission_revision)->toBe($initialRevision + 1)
            ->and(AdminAuditLog::where('action', 'submission.completed')->count())->toBe(0)
            ->and($this->preservationEvents)->toHaveCount(1)
            ->and($this->preservationEvents[0]['transaction_level'])->toBe(1);
        DB::rollBack();
    } finally {
        if (DB::transactionLevel() > 0) {
            DB::rollBack(0);
        }
    }

    $unchanged = $this->preservationSubmission->fresh();
    expect(DB::transactionLevel())->toBe(0)
        ->and($unchanged->data)->toBe($originalAnswers)
        ->and($unchanged->status)->toBe(FormSubmission::STATUS_PARTIAL)
        ->and($unchanged->completed_at)->toBeNull()
        ->and($unchanged->submission_revision)->toBe($initialRevision)
        ->and(AdminAuditLog::where('action', 'submission.completed')->count())->toBe(0)
        ->and($this->preservationEvents)->toHaveCount(1);
});

it('invalidates warmed native caches for material owner changes but not no-op or operational saves', function () {
    $this->preservationForm->update(['enable_ip_tracking' => true]);
    $summaryService = app(FormSummaryService::class);
    $versionKey = 'form_summary_version_'.$this->preservationForm->id;
    $initialVersion = (int) Cache::get($versionKey, 0);
    $emptySummary = $summaryService->generateSummary($this->preservationForm);
    expect($this->preservationForm->submissions_count)->toBe(0)
        ->and($emptySummary['total_submissions'])->toBe(0);

    StoreFormSubmissionJob::forOwner(
        $this->preservationUser,
        $this->preservationSubmission,
        $this->preservationForm->definition_revision,
        $this->preservationSubmission->submission_revision,
        ['answer' => 'First completed answer'],
    )->handle();
    $firstSummary = $summaryService->generateSummary($this->preservationForm);
    // Read the shared cache, not the unrelated fixture instance's warmed memo.
    expect($this->preservationForm->fresh()->submissions_count)->toBe(1)
        ->and(Cache::get($versionKey))->toBe($initialVersion + 1)
        ->and($firstSummary['total_submissions'])->toBe(1)
        ->and($firstSummary['fields'][0]['data']['values'])->toBe([
            ['value' => 'First completed answer', 'submission_id' => $this->preservationSubmission->id],
        ]);

    $completed = $this->preservationSubmission->fresh();
    StoreFormSubmissionJob::forOwner(
        $this->preservationUser,
        $completed,
        $this->preservationForm->definition_revision,
        $completed->submission_revision,
        ['answer' => 'Materially amended answer'],
    )->handle();
    $amended = $completed->fresh();
    $amendedSummary = $summaryService->generateSummary($this->preservationForm);
    expect(Cache::get($versionKey))->toBe($initialVersion + 2)
        ->and($amendedSummary['fields'][0]['data']['values'])->toBe([
            ['value' => 'Materially amended answer', 'submission_id' => $amended->id],
        ])
        ->and($this->preservationEvents)->toHaveCount(2);

    StoreFormSubmissionJob::forOwner(
        $this->preservationUser,
        $amended,
        $this->preservationForm->definition_revision,
        $amended->submission_revision,
        ['answer' => 'Materially amended answer'],
    )->handle();
    expect($amended->fresh()->submission_revision)->toBe($amended->submission_revision)
        ->and(Cache::get($versionKey))->toBe($initialVersion + 2)
        ->and($summaryService->generateSummary($this->preservationForm))->toBe($amendedSummary)
        ->and($this->preservationEvents)->toHaveCount(2);

    StoreFormSubmissionJob::forOwner(
        $this->preservationUser,
        $amended->fresh(),
        $this->preservationForm->definition_revision,
        $amended->submission_revision,
        ['answer' => 'Materially amended answer', 'submitter_ip' => '192.0.2.42'],
    )->handle();
    $operational = $amended->fresh();
    expect($operational->meta['ip_address'])->toBe('192.0.2.42')
        ->and($operational->data)->toBe(['answer' => 'Materially amended answer'])
        ->and($operational->submission_revision)->toBe($amended->submission_revision)
        ->and($this->preservationForm->fresh()->submissions_count)->toBe(1)
        ->and(Cache::get($versionKey))->toBe($initialVersion + 2)
        ->and($summaryService->generateSummary($this->preservationForm))->toBe($amendedSummary)
        ->and($this->preservationEvents)->toHaveCount(2);
});

it('preserves actual old and new owner files in the registry without debiting a retained resource URL again', function () {
    Storage::fake('local');
    $this->preservationForm->update([
        'visibility' => 'draft',
        'properties' => [
            ...$this->preservationForm->properties,
            ['id' => 'attachment', 'name' => 'Attachment', 'type' => 'files', 'allowed_file_types' => 'pdf'],
        ],
    ]);
    expect($this->preservationForm->hasFeature('file_upload'))->toBeTrue();

    $oldBytes = "%PDF-1.4\n";
    $offsets = [];
    foreach ([
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << >> >>',
        '<< /Title (Old) >>',
    ] as $index => $object) {
        $offsets[] = strlen($oldBytes);
        $oldBytes .= ($index + 1)." 0 obj\n".$object."\nendobj\n";
    }
    $xrefOffset = strlen($oldBytes);
    $oldBytes .= "xref\n0 5\n0000000000 65535 f \n";
    foreach ($offsets as $offset) {
        $oldBytes .= sprintf("%010d 00000 n \n", $offset);
    }
    $oldBytes .= "trailer\n<< /Size 5 /Root 1 0 R /Info 4 0 R >>\nstartxref\n".$xrefOffset."\n%%EOF\n";
    // Equal-length titles preserve the PDF's cross-reference offsets.
    $newBytes = str_replace('(Old)', '(New)', $oldBytes);

    $endpoint = '/open/forms/'.$this->preservationForm->slug.'/submissions/'.$this->preservationSubmission->id;
    $usedBefore = (int) $this->preservationWorkspace->fresh()->storage_used_bytes;
    $oldUpload = $this->post($endpoint.'/upload-file', [
        'field_id' => 'attachment',
        'file' => UploadedFile::fake()->createWithContent('old.pdf', $oldBytes),
    ])->assertCreated()->json();
    $oldReference = 'old_'.$oldUpload['uuid'].'.pdf';
    $first = $this->putJson($endpoint, [
        'answer' => 'First file',
        'attachment' => [$oldReference],
        'expected_form_revision' => $this->preservationForm->definition_revision,
        'expected_submission_revision' => $this->preservationSubmission->submission_revision,
    ])->assertOk();
    $oldPath = FileUploadPathService::getFileUploadPath($this->preservationForm->id, $oldReference);
    $oldRecord = FormSubmissionFile::where('form_submission_id', $this->preservationSubmission->id)->sole();
    expect(Storage::get($oldPath))->toBe($oldBytes)
        ->and($oldRecord->path)->toBe($oldPath)
        ->and((int) $this->preservationWorkspace->fresh()->storage_used_bytes)->toBe($usedBefore + strlen($oldBytes));

    $newUpload = $this->post($endpoint.'/upload-file', [
        'field_id' => 'attachment',
        'file' => UploadedFile::fake()->createWithContent('new.pdf', $newBytes),
    ])->assertCreated()->json();
    $newReference = 'new_'.$newUpload['uuid'].'.pdf';
    $replacement = $this->putJson($endpoint, [
        'answer' => 'Replacement file',
        'attachment' => [$newReference],
        'expected_form_revision' => $first->json('data.form_revision'),
        'expected_submission_revision' => $first->json('data.submission_revision'),
    ])->assertOk();
    $newPath = FileUploadPathService::getFileUploadPath($this->preservationForm->id, $newReference);
    $replaced = $this->preservationSubmission->fresh();
    expect($replaced->data['attachment'])->toBe([$newReference])
        ->and(Storage::get($oldPath))->toBe($oldBytes)
        ->and(Storage::get($newPath))->toBe($newBytes)
        ->and((int) $this->preservationWorkspace->fresh()->storage_used_bytes)
        ->toBe($usedBefore + strlen($oldBytes) + strlen($newBytes));

    $decorated = $replacement->json('data.data.attachment.0.file_url');
    expect($decorated)->toBeString()->not->toBe($newReference)
        ->and($replacement->json('data.data.attachment.0.file_name'))->toBe($newReference);
    $usedBeforeRetention = (int) $this->preservationWorkspace->fresh()->storage_used_bytes;
    $this->putJson($endpoint, [
        'answer' => 'Retained file',
        'attachment' => [$decorated],
        'expected_form_revision' => $replacement->json('data.form_revision'),
        'expected_submission_revision' => $replacement->json('data.submission_revision'),
    ])->assertOk();

    $retained = $this->preservationSubmission->fresh();
    $records = FormSubmissionFile::where('form_submission_id', $retained->id)->get();
    expect($retained->data)->toBe(['answer' => 'Retained file', 'attachment' => [$newReference]])
        ->and($retained->submission_revision)->toBe($replaced->submission_revision + 1)
        ->and((int) $this->preservationWorkspace->fresh()->storage_used_bytes)->toBe($usedBeforeRetention)
        ->and($records->pluck('path')->all())->toEqualCanonicalizing([$oldPath, $newPath])
        ->and($records->pluck('workspace_id')->unique()->all())->toBe([$this->preservationWorkspace->id])
        ->and($records->pluck('disk')->unique()->all())->toBe(['local'])
        ->and($records->firstWhere('path', $oldPath)->id)->toBe($oldRecord->id)
        ->and(Storage::get($oldPath))->toBe($oldBytes)
        ->and(Storage::get($newPath))->toBe($newBytes);
});

it('runs the enabled seal listener and service against genuine owner signature evidence with only a fake provider', function () {
    Storage::fake('local');
    config(['signature.seal.enabled' => true]);
    $this->preservationForm->update(['properties' => [
        ...$this->preservationForm->properties,
        ['id' => 'signature', 'name' => 'Signature', 'type' => 'signature', 'required' => true],
    ]]);
    $png = UploadedFile::fake()->image('signature.png', 160, 60)->get();
    expect(getimagesizefromstring($png))->toMatchArray([0 => 160, 1 => 60, 'mime' => 'image/png']);
    StoreFormSubmissionJob::forOwner(
        $this->preservationUser,
        $this->preservationSubmission,
        $this->preservationForm->definition_revision,
        $this->preservationSubmission->submission_revision,
        [
            'answer' => 'Owner completed response',
            'signature' => 'data:image/png;base64,'.base64_encode($png),
            'signature_consent' => ['accepted' => true, 'disclosure_version' => 'test-v1'],
        ],
    )->handle();

    $signed = $this->preservationSubmission->fresh();
    $answers = $signed->data;
    $evidence = $signed->meta['signature_evidence'];
    $completedAt = $signed->completed_at->toISOString();
    expect($signed->is_signed)->toBeTrue()
        ->and($evidence['consent']['accepted'])->toBeTrue()
        ->and($evidence)->not->toHaveKey('seal')
        ->and(Storage::get(FileUploadPathService::getFileUploadPath($signed->form_id, $answers['signature'])))->toBe($png)
        ->and($this->preservationEvents)->toHaveCount(1);
    $event = $this->preservationEvents[0]['event'];
    $eventAnswers = $event->data;
    $eventMeta = $event->meta;
    expect($event->data['submission_id'])->toBe($signed->id)
        ->and($event->meta['signature_evidence'])->toBe($evidence);

    $provider = new class () implements SealProvider {
        public array $calls = [];

        public function name(): string
        {
            return 'synthetic-preservation-provider';
        }

        public function seal(FormSubmission $submission): SealResult
        {
            $this->calls[] = [
                'id' => $submission->id,
                'revision' => $submission->submission_revision,
                'data' => $submission->data,
                'evidence' => $submission->meta['signature_evidence'],
            ];

            return SealResult::sealed($this->name(), 'synthetic-'.$submission->id, '2026-09-01T12:00:00Z');
        }
    };
    $listener = new ApplySignatureSealListener(new SignatureSealService($provider));
    $listener->handle($event);

    // Provider seal metadata is operational, not a new answer revision.
    $sealed = $signed->fresh();
    $sealedEvidence = $sealed->meta['signature_evidence'];
    $seal = $sealedEvidence['seal'];
    unset($sealedEvidence['seal']);
    expect($provider->calls)->toBe([[
        'id' => $signed->id,
        'revision' => $signed->submission_revision,
        'data' => $answers,
        'evidence' => $evidence,
    ]])
        ->and($seal['status'])->toBe(SealResult::STATUS_SEALED)
        ->and($seal['provider'])->toBe($provider->name())
        ->and($seal['reference'])->toBe('synthetic-'.$signed->id)
        ->and($sealedEvidence)->toBe($evidence)
        ->and($sealed->data)->toBe($answers)
        ->and($sealed->completed_at->toISOString())->toBe($completedAt)
        ->and($sealed->submission_revision)->toBe($signed->submission_revision)
        ->and($event->data)->toBe($eventAnswers)
        ->and($event->meta)->toBe($eventMeta);

    $listener->handle($event);
    expect($provider->calls)->toHaveCount(1)
        ->and($sealed->fresh()->meta['signature_evidence']['seal'])->toBe($seal)
        ->and($sealed->fresh()->submission_revision)->toBe($sealed->submission_revision);
});
