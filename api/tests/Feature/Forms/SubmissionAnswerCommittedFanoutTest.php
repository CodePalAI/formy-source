<?php

use App\Events\Forms\FormSubmitted;
use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Data\SpreadsheetTarget;
use App\Jobs\Billing\CheckSignatureQuotaThresholds;
use App\Jobs\Billing\CheckStorageQuotaThresholds;
use App\Jobs\Form\GenerateSubmissionPdfJob;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Jobs\Integrations\DeliverDriveSubmissionJob;
use App\Jobs\Integrations\DeliverSheetsItemRowsJob;
use App\Jobs\Morning\IssueMorningDocumentJob;
use App\Listeners\Email\AnnounceFormLifecycle;
use App\Listeners\Forms\IssueMorningDocuments;
use App\Listeners\Forms\NotifyFormSubmission;
use App\Listeners\Formy\GenerateSubmissionPdfListener;
use App\Listeners\Signature\ApplySignatureSealListener;
use App\Models\AdminAuditLog;
use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailMessage;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionFile;
use App\Models\Integration\DriveSubmissionDelivery;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsSubmissionDelivery;
use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningDocumentIssuance;
use App\Models\OAuthProvider;
use App\Service\Email\EmailAutomationEngine;
use App\Service\Forms\FormSummaryService;
use App\Service\Forms\Submissions\FormSubmissionOperations;
use App\Service\Morning\MorningAvailability;
use App\Service\Plans\PlanPolicy;
use App\Service\Storage\FileUploadPathService;
use App\Services\Pdf\SignedPdfArtifact;
use App\Services\Pdf\SubmissionPdfRenderer;
use App\Services\Signature\Seal\SealProvider;
use App\Services\Signature\Seal\SealResult;
use App\Services\Signature\Seal\SignatureSealService;
use Illuminate\Events\CallQueuedListener;
use Illuminate\Http\UploadedFile;
use Illuminate\Queue\CallQueuedHandler;
use Illuminate\Queue\Queue as FrameworkQueue;
use Illuminate\Queue\SyncQueue;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\Mime\Email;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

function committedFanoutPayloads(int $afterId): Collection
{
    return DB::table('jobs')->where('id', '>', $afterId)->orderBy('id')
        ->pluck('payload', 'id')
        ->map(fn (string $payload) => json_decode($payload, true, 512, JSON_THROW_ON_ERROR));
}

function committedFanoutCommand(Collection $payloads, string $displayName, string $commandClass): object
{
    $payload = $payloads->where('displayName', $displayName)->sole();
    expect($payload['data']['commandName'])->toBe($commandClass);
    // As the worker reads it: the listeners that carry answers are encrypted.
    $command = (fn () => $this->getCommand($payload['data']))->call(app(CallQueuedHandler::class));
    expect($command)->toBeInstanceOf($commandClass);

    return $command;
}

function committedFanoutListener(
    Collection $payloads,
    string $listener,
    string $method,
    FormSubmitted $event,
): void {
    expect($listener)->toBeIn([
        AnnounceFormLifecycle::class,
        NotifyFormSubmission::class,
        IssueMorningDocuments::class,
        ApplySignatureSealListener::class,
        GenerateSubmissionPdfListener::class,
    ]);
    $command = committedFanoutCommand($payloads, $listener, CallQueuedListener::class);
    expect($command->class)->toBe($listener)
        ->and($command->method)->toBe($method)
        ->and($command->data)->toHaveCount(1)
        ->and($command->data[0])->toBeInstanceOf(FormSubmitted::class)
        ->and($command->data[0]->form->id)->toBe($event->form->id)
        ->and($command->data[0]->data)->toBe($event->data)
        ->and($command->data[0]->meta)->toBe($event->meta)
        ->and($command->data[0]->deliveryContext)->toBe($event->deliveryContext)
        ->and(DB::transactionLevel())->toBe(0);

    // Execute this captured listener only; the database envelope stays unreserved.
    $queue = new SyncQueue();
    $queue->setContainer(app());
    $queue->push($command);
}

function committedFanoutMessages(): Collection
{
    return Mail::mailer('array')->getSymfonyTransport()->messages()
        ->map(fn ($sent) => $sent->getOriginalMessage())
        ->filter(fn ($message) => $message instanceof Email)
        ->values();
}

function committedFanoutReplace(FormSubmission $observed, array $answers): FormSubmission
{
    return app(FormSubmissionOperations::class)->replace(
        test()->fanoutUser,
        test()->fanoutForm,
        $observed->id,
        test()->fanoutForm->definition_revision,
        $observed->submission_revision,
        $answers,
    );
}

beforeEach(function () {
    config([
        'queue.default' => 'database',
        'mail.default' => 'array',
        'mail.mailers.array' => ['transport' => 'array'],
        'cache.default' => 'array',
        'filesystems.default' => 'local',
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'audit.enabled' => true,
        'audit.categories.submission' => true,
        'audit.sample_rates.submission' => 1.0,
        'email.automations.enabled' => true,
        'email.ledger.enabled' => true,
        'email.consent.enabled' => true,
        'email.send_window.categories' => [],
        'email.sender_identity.name' => 'Formy',
        'email.sender_identity.address' => '1 Example Street, Test City, 1234567',
        'email.sender_identity.contact' => 'support@example.test',
        'morning.enabled' => true,
        'morning.workspace_allowlist' => [],
        'google_drive.enabled' => true,
        'google_drive.delivery_receipts_enabled' => true,
        'signature.seal.enabled' => true,
        'pdf.enabled' => true,
        'pdf.disk' => 'local',
        'app.self_hosted' => true,
    ]);
    Storage::fake('local');
    Http::preventStrayRequests();
    Http::fake([
        'https://cache.greeninvoice.co.il/*' => Http::response(morningCurrencyBody(), 200),
        'https://api.sandbox.morning.dev/idp/v1/oauth/token' => Http::response(morningTokenBody('fanout-token'), 200),
        'https://sandbox.d.greeninvoice.co.il/api/v1/clients/search' => Http::response(['items' => []], 200),
        'https://sandbox.d.greeninvoice.co.il/api/v1/clients' => Http::response(['id' => 'fanout-client'], 200),
        'https://sandbox.d.greeninvoice.co.il/api/v1/documents' => Http::response([
            'id' => 'fanout-document',
            'number' => '4021',
            'url' => ['origin' => 'https://morning.example.test/fanout-document'],
        ], 200),
    ]);

    $this->fanoutSeal = new class () implements SealProvider {
        public array $calls = [];

        public function name(): string
        {
            return 'committed-fanout-fixture';
        }

        public function seal(FormSubmission $submission): SealResult
        {
            $this->calls[] = [
                'id' => $submission->id,
                'revision' => $submission->submission_revision,
                'answers' => $submission->data,
                'evidence' => $submission->meta['signature_evidence'],
            ];

            return SealResult::sealed($this->name(), 'fanout-'.$submission->id, '2026-09-01T12:00:00Z');
        }
    };
    app()->instance(SignatureSealService::class, new SignatureSealService($this->fanoutSeal));

    // Only the renderer/provider leaves are synthetic; their callers and persistence run.
    $this->fanoutPdfBytes = "%PDF-1.4\nfanout-fixture\n%%EOF";
    $this->fanoutRenders = [];
    $this->fanoutRenderer = Mockery::mock(SubmissionPdfRenderer::class);
    $this->fanoutRenderer->shouldReceive('renderSubmission')->andReturnUsing(
        function (Form $form, FormSubmission $submission, ?int $upToRoutingOrder = null): string {
            $this->fanoutRenders[] = [
                'form_id' => $form->id,
                'submission_id' => $submission->id,
                'revision' => $submission->submission_revision,
                'answers' => $submission->data,
                'scope' => $upToRoutingOrder,
            ];

            return $this->fanoutPdfBytes;
        },
    );
    app()->instance(SubmissionPdfRenderer::class, $this->fanoutRenderer);

    $user = $this->createUser([
        'email' => 'fanout-owner@example.test',
        'created_at' => now()->subHours(26),
        'email_verified_at' => now()->subDay(),
    ]);
    $this->fanoutUser = $this->actingAsEnterpriseUser($user);
    $this->fanoutUser->forceFill(['last_present_at' => now()->subHours(2)])->save();
    $this->fanoutWorkspace = $this->createUserWorkspace($this->fanoutUser);
    $this->fanoutForm = $this->createForm($this->fanoutUser, $this->fanoutWorkspace, [
        'visibility' => 'public',
        'enable_partial_submissions' => true,
        'properties' => [
            ['id' => 'answer', 'name' => 'Answer', 'type' => 'text'],
            ['id' => 'customer_email', 'name' => 'Customer email', 'type' => 'email'],
            ['id' => 'amount', 'name' => 'Amount', 'type' => 'number'],
            ['id' => 'attachment', 'name' => 'Attachment', 'type' => 'files', 'allowed_file_types' => 'txt'],
            ['id' => 'signature', 'name' => 'Signature', 'type' => 'signature', 'required' => true],
            [
                'id' => 'lines', 'name' => 'Lines', 'type' => 'repeater',
                'repeater' => ['fields' => [
                    ['id' => 'budget', 'name' => 'Budget', 'type' => 'text'],
                    ['id' => 'amount', 'name' => 'Amount', 'type' => 'number'],
                ]],
            ],
        ],
        'pdf_settings' => ['enabled' => true, 'attach_to_respondent_email' => true],
    ]);
    $this->artisan('email:bootstrap', ['--activate' => true])->assertSuccessful();
    expect(EmailAutomation::where('key', 'engagement.first-submission')->sole()->status)
        ->toBe(EmailAutomation::STATUS_ACTIVE);

    $this->fanoutMailIntegration = FormIntegration::factory()->for($this->fanoutForm)->create([
        'integration_id' => 'email',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => [
            'send_to' => '<span mention="true" mention-field-id="customer_email" mention-fallback=""></span>',
            'sender_name' => 'Fanout fixture',
            'subject' => 'Committed owner answer',
            'email_content' => 'The recorded answer is attached.',
            'include_submission_data' => true,
        ],
    ]);
    $connection = MorningConnection::factory()->verified()->create([
        'workspace_id' => $this->fanoutWorkspace->id,
    ]);
    $this->fanoutMorningIntegration = FormIntegration::factory()->for($this->fanoutForm)->create([
        'integration_id' => 'morning',
        'status' => FormIntegration::STATUS_ACTIVE,
        'logic' => [],
        'data' => [
            'connection_id' => $connection->id,
            'document_type' => 305,
            'language' => 'he',
            'currency' => 'ILS',
            'currency_source' => 'fixed',
            'rate_strategy' => 'provider',
            'vat_type' => 0,
            'price_includes_vat' => false,
            'send_email' => false,
            'client' => ['email' => ['source' => 'field', 'field_id' => 'customer_email']],
            'income' => [
                'description' => ['source' => 'field', 'field_id' => 'answer'],
                'quantity' => ['source' => 'fixed', 'value' => '1'],
                'unit_price' => ['source' => 'field', 'field_id' => 'amount'],
            ],
        ],
    ]);
    $provider = OAuthProvider::factory()->for($this->fanoutUser)->create(['refresh_token' => '']);
    $this->fanoutDriveIntegration = FormIntegration::factory()->for($this->fanoutForm)
        ->for($provider, 'provider')->create([
            'integration_id' => 'google_drive',
            'status' => FormIntegration::STATUS_ACTIVE,
            'data' => ['root_folder_name' => 'Committed fanout'],
        ]);
    $this->fanoutSheetsIntegration = FormIntegration::factory()->for($this->fanoutForm)
        ->for($provider, 'provider')->create([
            'integration_id' => 'google_sheets',
            'status' => FormIntegration::STATUS_ACTIVE,
            'data' => new SpreadsheetData(
                url: 'https://docs.google.com/spreadsheets/d/fanout-fixture',
                spreadsheet_id: 'fanout-fixture',
                columns: [],
                sheet_id: 7,
                sheet_name: 'Items',
                mode: 'new',
                row_mode: SpreadsheetTarget::ROW_MODE_ITEMS,
                repeater_field_id: 'lines',
            ),
        ]);

    $this->fanoutForm->refresh();
    (new StoreFormSubmissionJob($this->fanoutForm, [
        'answer' => 'Uncompleted draft',
        'is_partial' => true,
    ]))->handle();
    $this->fanoutSubmission = $this->fanoutForm->submissions()->sole();
    $this->fanoutFileBytes = 'One committed owner attachment';
    $upload = $this->post('/open/forms/'.$this->fanoutForm->slug.'/submissions/'.$this->fanoutSubmission->id.'/upload-file', [
        'field_id' => 'attachment',
        'file' => UploadedFile::fake()->createWithContent('attachment.txt', $this->fanoutFileBytes),
    ])->assertCreated()->json();
    $this->fanoutFileReference = 'attachment_'.$upload['uuid'].'.txt';
    $this->fanoutTemporaryPath = FileUploadPathService::getTmpFileUploadPath(
        $upload['uuid'],
        $this->fanoutForm,
        'attachment',
    );
    $this->fanoutPng = UploadedFile::fake()->image('signature.png', 160, 60)->get();
    $this->fanoutIntent = [
        'answer' => 'One committed owner intent',
        'customer_email' => 'fanout-recipient@example.test',
        'amount' => 200,
        'lines' => [['budget' => 'Main', 'amount' => 200]],
        'attachment' => [$this->fanoutFileReference],
        'signature' => 'data:image/png;base64,'.base64_encode($this->fanoutPng),
        'signature_consent' => ['accepted' => true, 'disclosure_version' => 'fanout-v1'],
    ];

    // Fan out as production does; an app-local switch, not a host change.
    app()->detectEnvironment(fn () => 'production');
    expect(PlanPolicy::tierForWorkspace($this->fanoutWorkspace))->toBe(PlanPolicy::TIER_ENTERPRISE)
        ->and(MorningAvailability::isAvailable($this->fanoutWorkspace))->toBeTrue()
        ->and(GenerateSubmissionPdfJob::isEnabledFor($this->fanoutForm))->toBeTrue()
        ->and($this->fanoutForm->hasFeature('partial_submissions'))->toBeTrue()
        ->and($this->fanoutSubmission->status)->toBe(FormSubmission::STATUS_PARTIAL)
        ->and($this->fanoutSubmission->completed_at)->toBeNull()
        ->and($this->fanoutSubmission->routing_status)->toBeNull()
        ->and($this->fanoutSubmission->participants()->count())->toBe(0)
        ->and(DB::transactionLevel())->toBe(0);

    $this->fanoutSummaryVersionKey = 'form_summary_version_'.$this->fanoutForm->id;
    $this->fanoutSummaryVersion = (int) Cache::get($this->fanoutSummaryVersionKey, 0);
    expect($this->fanoutForm->submissions_count)->toBe(0)
        ->and(app(FormSummaryService::class)->generateSummary($this->fanoutForm)['total_submissions'])->toBe(0);
    $this->fanoutUsedBytes = (int) $this->fanoutWorkspace->fresh()->storage_used_bytes;
    $this->fanoutTransportBaseline = committedFanoutMessages()->count();
    $this->fanoutWatermark = (int) DB::table('jobs')->max('id');
    $this->fanoutEvents = [];
    $this->fanoutTrace = [];

    Event::listen(FormSubmitted::class, function (FormSubmitted $event): void {
        if ($event->form->id === $this->fanoutForm->id) {
            $this->fanoutEvents[] = $event;
            $this->fanoutTrace[] = ['name' => FormSubmitted::class, 'level' => DB::transactionLevel()];
        }
    });
    // Observe payload preparation, not enqueue time: Drive defers, Sheets does not.
    FrameworkQueue::createPayloadUsing(function ($connection, $queue, array $payload): array {
        if ($connection === 'database') {
            $this->fanoutTrace[] = ['name' => $payload['displayName'], 'level' => DB::transactionLevel()];
        }

        return [];
    });
});

it('couples one committed owner completion to all seven native consumers without redelivering a semantic no-op', function () {
    $initialRevision = $this->fanoutSubmission->submission_revision;
    DB::beginTransaction();
    try {
        $completed = committedFanoutReplace($this->fanoutSubmission, $this->fanoutIntent);
        $inside = committedFanoutPayloads($this->fanoutWatermark);
        expect(DB::transactionLevel())->toBe(1)
            ->and($completed->status)->toBe(FormSubmission::STATUS_COMPLETED)
            ->and($completed->submission_revision)->toBe($initialRevision + 1)
            ->and($completed->is_signed)->toBeTrue()
            ->and($inside->pluck('displayName')->all())->toEqualCanonicalizing([
                NotifyFormSubmission::class,
                IssueMorningDocuments::class,
                ApplySignatureSealListener::class,
                GenerateSubmissionPdfListener::class,
                DeliverSheetsItemRowsJob::class,
            ])
            ->and(AdminAuditLog::where('action', 'submission.completed')->count())->toBe(0)
            ->and(MorningDocumentIssuance::count())->toBe(0)
            ->and(EmailAutomationRun::where('subject_type', $this->fanoutForm->getMorphClass())
                ->where('subject_id', $this->fanoutForm->id)->count())->toBe(0)
            ->and($this->fanoutEvents)->toHaveCount(1)
            ->and(Cache::get($this->fanoutSummaryVersionKey))->toBe($this->fanoutSummaryVersion + 1)
            ->and($this->fanoutSeal->calls)->toBe([])
            ->and($this->fanoutRenders)->toBe([]);
        Http::assertNothingSent();
        DB::commit();
    } finally {
        if (DB::transactionLevel() > 0) {
            DB::rollBack(0);
        }
    }

    $committed = $completed->fresh();
    $answers = $committed->data;
    $evidence = $committed->meta['signature_evidence'];
    $event = $this->fanoutEvents[0];
    $eventMeta = $event->meta;
    $eventData = $event->data;
    $payloads = committedFanoutPayloads($this->fanoutWatermark);
    expect($payloads->pluck('displayName')->all())->toEqualCanonicalizing([
        AnnounceFormLifecycle::class,
        NotifyFormSubmission::class,
        IssueMorningDocuments::class,
        ApplySignatureSealListener::class,
        GenerateSubmissionPdfListener::class,
        DeliverDriveSubmissionJob::class,
        DeliverSheetsItemRowsJob::class,
        // A signed document was used: the balance alert check, after commit.
        CheckSignatureQuotaThresholds::class,
        // Files and a signature were stored: the storage alert check, after commit.
        CheckStorageQuotaThresholds::class,
    ])
        ->and($eventData)->toBe([...$answers, 'submission_id' => $committed->id])
        ->and($eventMeta)->toBe($committed->meta)
        ->and($answers['answer'])->toBe('One committed owner intent')
        ->and($answers['attachment'])->toBe([$this->fanoutFileReference])
        ->and($evidence['consent']['accepted'])->toBeTrue()
        ->and($evidence)->not->toHaveKey('seal')
        ->and($committed->participants()->count())->toBe(0)
        ->and($committed->routing_status)->toBeNull();

    $tail = collect($this->fanoutTrace)->whereIn('name', [
        FormSubmitted::class, DeliverDriveSubmissionJob::class, DeliverSheetsItemRowsJob::class,
    ])->values()->all();
    expect($tail)->toBe([
        ['name' => FormSubmitted::class, 'level' => 1],
        ['name' => DeliverDriveSubmissionJob::class, 'level' => 1],
        ['name' => DeliverSheetsItemRowsJob::class, 'level' => 1],
    ]);
    // An ordinary signature has no signing chain: the invitation tail remains empty.
    $drive = DriveSubmissionDelivery::where('form_submission_id', $committed->id)->sole();
    $sheets = SheetsSubmissionDelivery::where('form_submission_id', $committed->id)->sole();
    $driveJob = committedFanoutCommand($payloads, DeliverDriveSubmissionJob::class, DeliverDriveSubmissionJob::class);
    $sheetsJob = committedFanoutCommand($payloads, DeliverSheetsItemRowsJob::class, DeliverSheetsItemRowsJob::class);
    expect($driveJob->deliveryId)->toBe($drive->id)
        ->and($driveJob->afterCommit)->toBeTrue()
        ->and($sheetsJob->deliveryId)->toBe($sheets->id)
        ->and($sheetsJob->afterCommit)->not->toBeTrue()
        ->and($drive->form_integration_id)->toBe($this->fanoutDriveIntegration->id)
        ->and($drive->state)->toBe(DriveSubmissionDelivery::STATE_PENDING)
        ->and($sheets->form_integration_id)->toBe($this->fanoutSheetsIntegration->id)
        ->and($sheets->state)->toBe(SheetsSubmissionDelivery::STATE_PENDING)
        ->and($sheets->expected_rows)->toBe(1)
        ->and($drive->payload['answers'])->toBe($eventData)
        ->and($drive->payload['meta'])->toBe($eventMeta)
        ->and($drive->payload['schema'])->toBe([
            'properties' => $this->fanoutForm->properties,
            'removed_properties' => $this->fanoutForm->removed_properties ?? [],
            'title' => $this->fanoutForm->title,
            'language' => $this->fanoutForm->language,
        ])
        ->and($sheets->payload['answers'])->toBe($eventData)
        ->and($sheets->payload['meta'])->toBe($eventMeta)
        ->and($sheets->payload['schema'])->toBe([
            'properties' => $this->fanoutForm->properties,
            'removed_properties' => $this->fanoutForm->removed_properties ?? [],
            'language' => $this->fanoutForm->language,
        ])
        ->and($event->deliveryContext)->toBe([
            'version' => 1, 'drive_delivery_ids' => [$this->fanoutDriveIntegration->id => $drive->id],
        ]);

    $audit = AdminAuditLog::forTarget($committed->getMorphClass(), $committed->id)
        ->where('action', 'submission.completed')->sole();
    expect($audit->actor_id)->toBe($this->fanoutUser->id)
        ->and($audit->workspace_id)->toBe($this->fanoutWorkspace->id)
        ->and($audit->meta)->toBe(['form_id' => $this->fanoutForm->id, 'status' => FormSubmission::STATUS_COMPLETED])
        ->and(json_encode($audit->getAttributes(), JSON_THROW_ON_ERROR))->not->toContain($answers['answer']);
    $filePath = FileUploadPathService::getFileUploadPath($committed->form_id, $this->fanoutFileReference);
    $signaturePath = FileUploadPathService::getFileUploadPath($committed->form_id, $answers['signature']);
    $fileRows = FormSubmissionFile::where('form_submission_id', $committed->id)->get();
    expect($fileRows->pluck('path')->all())->toEqualCanonicalizing([$filePath, $signaturePath])
        ->and($fileRows->pluck('workspace_id')->unique()->all())->toBe([$this->fanoutWorkspace->id])
        ->and(Storage::get($filePath))->toBe($this->fanoutFileBytes)
        ->and(Storage::get($signaturePath))->toBe($this->fanoutPng)
        ->and(Storage::exists($this->fanoutTemporaryPath))->toBeFalse()
        ->and((int) $this->fanoutWorkspace->fresh()->storage_used_bytes)
        ->toBe($this->fanoutUsedBytes + strlen($this->fanoutFileBytes) + strlen($this->fanoutPng));
    $summary = app(FormSummaryService::class)->generateSummary($this->fanoutForm->fresh());
    expect($this->fanoutForm->fresh()->submissions_count)->toBe(1)
        ->and($summary['total_submissions'])->toBe(1)
        ->and($summary['fields'][0]['data']['values'])->toBe([
            ['value' => $answers['answer'], 'submission_id' => $committed->id],
        ]);

    committedFanoutListener($payloads, AnnounceFormLifecycle::class, 'submitted', $event);
    $lifecycle = EmailAutomationRun::whereHas('automation', fn ($query) => $query->where('key', 'engagement.first-submission'))
        ->where('subject_type', $this->fanoutForm->getMorphClass())
        ->where('subject_id', $this->fanoutForm->id)->sole();
    // Enrolled once and parked on the journey's short wait, which lets the
    // form's own notification go first. The send after the wait is covered in
    // EmailLifecycleRegressionTest.
    expect($lifecycle->user_id)->toBe($this->fanoutUser->id)
        ->and($lifecycle->status)->toBe(EmailAutomationRun::STATUS_ACTIVE)
        ->and($lifecycle->messages()->count())->toBe(0)
        ->and($lifecycle->next_run_at?->isFuture())->toBeTrue()
        ->and(data_get($lifecycle->context, 'form.submissions_count'))->toBe(1)
        ->and(json_encode($lifecycle->context, JSON_THROW_ON_ERROR))->not->toContain($answers['answer'])
        ->and(DB::table('form_email_events')->where('form_id', $this->fanoutForm->id)
            ->where('event_key', 'form.first_submission')->sole()->processed_at)->not->toBeNull();

    committedFanoutListener($payloads, IssueMorningDocuments::class, 'handle', $event);
    $issuance = MorningDocumentIssuance::where('form_submission_id', $committed->id)->sole();
    expect($issuance->form_integration_id)->toBe($this->fanoutMorningIntegration->id)
        ->and($issuance->state)->toBe(MorningDocumentIssuance::STATE_PENDING);
    $morning = committedFanoutCommand(
        committedFanoutPayloads($this->fanoutWatermark),
        IssueMorningDocumentJob::class,
        IssueMorningDocumentJob::class,
    );
    expect($morning->issuanceId)->toBe($issuance->id);
    app()->call([$morning, 'handle']);
    $documentRequests = collect(Http::recorded())->filter(
        fn ($pair) => $pair[0]->method() === 'POST'
            && $pair[0]->url() === 'https://sandbox.d.greeninvoice.co.il/api/v1/documents',
    );
    $documentRequest = $documentRequests->sole()[0];
    expect($issuance->fresh()->state)->toBe(MorningDocumentIssuance::STATE_SUCCEEDED)
        ->and($documentRequest['income'][0]['description'])->toBe($answers['answer'])
        ->and($documentRequest['income'][0]['price'])->toEqual($answers['amount']);

    committedFanoutListener($payloads, ApplySignatureSealListener::class, 'handle', $event);
    $sealed = $committed->fresh();
    expect($this->fanoutSeal->calls)->toBe([[
        'id' => $committed->id, 'revision' => $committed->submission_revision,
        'answers' => $answers, 'evidence' => $evidence,
    ]])
        ->and($sealed->meta['signature_evidence']['seal']['status'])->toBe(SealResult::STATUS_SEALED)
        ->and($sealed->meta['signature_evidence']['seal']['reference'])->toBe('fanout-'.$committed->id)
        ->and($sealed->submission_revision)->toBe($committed->submission_revision);

    committedFanoutListener($payloads, GenerateSubmissionPdfListener::class, 'handle', $event);
    $pdf = committedFanoutCommand(
        committedFanoutPayloads($this->fanoutWatermark),
        GenerateSubmissionPdfJob::class,
        GenerateSubmissionPdfJob::class,
    );
    expect($pdf->submissionId)->toBe($committed->id);
    app()->call([$pdf, 'handle']);
    $rendered = $committed->fresh();
    expect($this->fanoutRenders)->toBe([[
        'form_id' => $this->fanoutForm->id,
        'submission_id' => $committed->id,
        'revision' => $committed->submission_revision,
        'answers' => $answers,
        'scope' => null,
    ]])
        ->and($rendered->pdf_path)->not->toBeNull()
        ->and(Storage::disk('local')->get($rendered->pdf_path))->toBe($this->fanoutPdfBytes)
        ->and(SignedPdfArtifact::readCurrentBytes($rendered))->toBe($this->fanoutPdfBytes)
        ->and($rendered->submission_revision)->toBe($committed->submission_revision);

    committedFanoutListener($payloads, NotifyFormSubmission::class, 'handle', $event);
    $recipient = committedFanoutMessages()->slice($this->fanoutTransportBaseline)->filter(
        fn (Email $message) => collect($message->getTo())->contains(
            fn ($address) => $address->getAddress() === $answers['customer_email'],
        ),
    )->sole();
    expect($recipient->getSubject())->toBe('Committed owner answer')
        ->and($recipient->getHtmlBody())->not->toContain($answers['answer'])
        ->and($recipient->getAttachments())->not->toBeEmpty()
        ->and($recipient->toString())->toContain(base64_encode($this->fanoutPdfBytes));
    // The form notifies only the respondent, so once the wait is over the
    // owner hears about the first response from the journey, exactly once.
    $this->travel(6)->minutes();
    app(EmailAutomationEngine::class)->tick();
    $lifecycle->refresh();
    expect($lifecycle->messages()->whereNotNull('sent_at')->count())->toBe(1);
    expect(committedFanoutMessages()->slice($this->fanoutTransportBaseline)->filter(
        fn (Email $message) => collect($message->getTo())->contains(
            fn ($address) => $address->getAddress() === $this->fanoutUser->email,
        ),
    ))->toHaveCount(1);

    expect(collect(Http::recorded())->filter(
        fn ($pair) => $pair[0]->method() === 'POST'
            && $pair[0]->url() === 'https://sandbox.d.greeninvoice.co.il/api/v1/documents',
    ))->toHaveCount(1);

    $settled = $committed->fresh();
    $queuedBefore = DB::table('jobs')->where('id', '>', $this->fanoutWatermark)->orderBy('id')->get()->toArray();
    $filesBefore = FormSubmissionFile::where('form_submission_id', $committed->id)->orderBy('id')->get()->toArray();
    $pathsBefore = collect(Storage::allFiles())->sort()->values()->all();
    $usedBefore = (int) $this->fanoutWorkspace->fresh()->storage_used_bytes;
    $mailBefore = EmailMessage::orderBy('id')->get()->toArray();
    $transportBefore = committedFanoutMessages()->count();
    $requestsBefore = count(Http::recorded());
    $traceBefore = $this->fanoutTrace;
    $noOp = committedFanoutReplace($settled, $settled->data);

    expect($noOp->id)->toBe($settled->id)
        ->and($noOp->data)->toBe($settled->data)
        ->and($noOp->meta)->toBe($settled->meta)
        ->and($noOp->submission_revision)->toBe($settled->submission_revision)
        ->and($noOp->completed_at->toISOString())->toBe($settled->completed_at->toISOString())
        ->and($this->fanoutEvents)->toHaveCount(1)
        ->and($this->fanoutTrace)->toBe($traceBefore)
        ->and(DB::table('jobs')->where('id', '>', $this->fanoutWatermark)->orderBy('id')->get()->toArray())->toEqual($queuedBefore)
        ->and(DB::table('jobs')->where('id', '>', $this->fanoutWatermark)->whereNotNull('reserved_at')->count())->toBe(0)
        ->and(EmailMessage::orderBy('id')->get()->toArray())->toBe($mailBefore)
        ->and($lifecycle->fresh()->getAttributes())->toBe($lifecycle->getAttributes())
        ->and(EmailAutomationRun::whereHas('automation', fn ($query) => $query->where('key', 'engagement.first-submission'))
            ->where('subject_type', $this->fanoutForm->getMorphClass())
            ->where('subject_id', $this->fanoutForm->id)->count())->toBe(1)
        ->and(committedFanoutMessages()->count())->toBe($transportBefore)
        ->and(count(Http::recorded()))->toBe($requestsBefore)
        ->and($this->fanoutSeal->calls)->toHaveCount(1)
        ->and($this->fanoutRenders)->toHaveCount(1)
        ->and(MorningDocumentIssuance::count())->toBe(1)
        ->and($drive->fresh()->payload)->toBe($drive->payload)
        ->and(DriveSubmissionDelivery::count())->toBe(1)
        ->and($sheets->fresh()->payload)->toBe($sheets->payload)
        ->and(SheetsSubmissionDelivery::count())->toBe(1)
        ->and($audit->fresh()->getAttributes())->toBe($audit->getAttributes())
        ->and(AdminAuditLog::where('action', 'submission.completed')->count())->toBe(1)
        ->and(FormSubmissionFile::where('form_submission_id', $committed->id)->orderBy('id')->get()->toArray())->toBe($filesBefore)
        ->and(collect(Storage::allFiles())->sort()->values()->all())->toBe($pathsBefore)
        ->and((int) $this->fanoutWorkspace->fresh()->storage_used_bytes)->toBe($usedBefore)
        ->and(Storage::get($filePath))->toBe($this->fanoutFileBytes)
        ->and(Storage::get($signaturePath))->toBe($this->fanoutPng)
        ->and(SignedPdfArtifact::readCurrentBytes($noOp))->toBe($this->fanoutPdfBytes)
        ->and(Cache::get($this->fanoutSummaryVersionKey))->toBe($this->fanoutSummaryVersion + 1)
        ->and(app(FormSummaryService::class)->generateSummary($this->fanoutForm->fresh()))->toBe($summary)
        ->and($event->data)->toBe($eventData)
        ->and($event->meta)->toBe($eventMeta)
        ->and(DB::transactionLevel())->toBe(0);
});

it('rolls back the same owner intent and durable fanout without pretending synchronous cache or files rolled back', function () {
    $original = $this->fanoutSubmission->getAttributes();
    $beforeMail = committedFanoutMessages()->count();
    DB::beginTransaction();
    try {
        $candidate = committedFanoutReplace($this->fanoutSubmission, $this->fanoutIntent);
        expect($candidate->status)->toBe(FormSubmission::STATUS_COMPLETED)
            ->and($candidate->submission_revision)->toBe($this->fanoutSubmission->submission_revision + 1)
            ->and($this->fanoutEvents)->toHaveCount(1)
            ->and(committedFanoutPayloads($this->fanoutWatermark)->pluck('displayName')->all())->toEqualCanonicalizing([
                NotifyFormSubmission::class,
                IssueMorningDocuments::class,
                ApplySignatureSealListener::class,
                GenerateSubmissionPdfListener::class,
                DeliverSheetsItemRowsJob::class,
            ])
            ->and(DriveSubmissionDelivery::count())->toBe(1)
            ->and(SheetsSubmissionDelivery::count())->toBe(1)
            ->and(FormSubmissionFile::where('form_submission_id', $candidate->id)->count())->toBe(2)
            ->and(AdminAuditLog::where('action', 'submission.completed')->count())->toBe(0)
            ->and(Cache::get($this->fanoutSummaryVersionKey))->toBe($this->fanoutSummaryVersion + 1)
            ->and(DB::transactionLevel())->toBe(1);
        $filePath = FileUploadPathService::getFileUploadPath($candidate->form_id, $this->fanoutFileReference);
        $signaturePath = FileUploadPathService::getFileUploadPath($candidate->form_id, $candidate->data['signature']);
        expect(Storage::get($filePath))->toBe($this->fanoutFileBytes)
            ->and(Storage::get($signaturePath))->toBe($this->fanoutPng);
        DB::rollBack();
    } finally {
        if (DB::transactionLevel() > 0) {
            DB::rollBack(0);
        }
    }

    // A later commit must not revive callbacks belonging to the rolled-back intent.
    DB::transaction(fn () => null);
    $unchanged = $this->fanoutSubmission->fresh();
    expect($unchanged->getAttributes())->toBe($original)
        ->and(committedFanoutPayloads($this->fanoutWatermark))->toHaveCount(0)
        ->and(DriveSubmissionDelivery::count())->toBe(0)
        ->and(SheetsSubmissionDelivery::count())->toBe(0)
        ->and(MorningDocumentIssuance::count())->toBe(0)
        ->and(AdminAuditLog::where('action', 'submission.completed')->count())->toBe(0)
        ->and(FormSubmissionFile::where('form_submission_id', $unchanged->id)->count())->toBe(0)
        ->and((int) $this->fanoutWorkspace->fresh()->storage_used_bytes)->toBe($this->fanoutUsedBytes)
        ->and(DB::table('form_email_events')->where('form_id', $this->fanoutForm->id)
            ->where('event_key', 'form.first_submission')->exists())->toBeFalse()
        ->and(EmailAutomationRun::where('subject_type', $this->fanoutForm->getMorphClass())
            ->where('subject_id', $this->fanoutForm->id)->count())->toBe(0)
        ->and(committedFanoutMessages()->count())->toBe($beforeMail)
        ->and($this->fanoutSeal->calls)->toBe([])
        ->and($this->fanoutRenders)->toBe([])
        ->and($this->fanoutEvents)->toHaveCount(1)
        ->and($this->fanoutEvents[0]->data['answer'])->toBe($this->fanoutIntent['answer'])
        ->and(Cache::get($this->fanoutSummaryVersionKey))->toBe($this->fanoutSummaryVersion + 1)
        ->and($this->fanoutForm->fresh()->submissions_count)->toBe(0)
        ->and(app(FormSummaryService::class)->generateSummary($this->fanoutForm->fresh())['total_submissions'])->toBe(0)
        ->and(Storage::exists($this->fanoutTemporaryPath))->toBeFalse()
        ->and(Storage::get($filePath))->toBe($this->fanoutFileBytes)
        ->and(Storage::get($signaturePath))->toBe($this->fanoutPng)
        ->and($unchanged->participants()->count())->toBe(0)
        ->and(DB::transactionLevel())->toBe(0);
    Http::assertNothingSent();
    $this->fanoutRenderer->shouldNotHaveReceived('renderSubmission');
});
