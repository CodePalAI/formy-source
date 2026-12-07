<?php

use App\Events\Forms\FormSubmitted;
use App\Integrations\Google\Drive\DriveClient;
use App\Integrations\Handlers\AbstractIntegrationHandler;
use App\Integrations\Handlers\GoogleDriveIntegration;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Jobs\Integrations\DeliverDriveSubmissionJob;
use App\Listeners\Forms\NotifyFormSubmission;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\DriveSubmissionDelivery as Delivery;
use App\Models\Integration\DriveSubmissionFile as DeliveryFile;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use App\Models\OAuthProvider;
use App\Service\Integrations\Drive\DriveDeliveryGuard;
use App\Service\Integrations\Drive\DriveDeliveryOutcome;
use App\Service\Integrations\Drive\DriveDeliveryProcessor;
use App\Service\Integrations\Drive\DriveDeliveryRecovery;
use App\Service\Integrations\Drive\DriveDeliveryRegistrar;
use App\Service\Integrations\Drive\DriveDeliveryResultResolver;
use App\Service\Integrations\Sheets\SheetsDeliveryRegistrar;
use App\Service\Storage\FileUploadPathService;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\Helpers\DriveDeliveryFake;

function receiptFixture(object $test, array $settings = [], string $tier = 'basic'): array
{
    $user = $test->createUserOnTier($tier);
    $form = $test->createForm($user, $test->createUserWorkspace($user), [
        'properties' => [
            ['id' => 'department', 'type' => 'text', 'name' => 'מחלקה'],
            ['id' => 'invoice', 'type' => 'files', 'name' => 'חשבונית', 'multiple' => true],
            ['id' => 'other', 'type' => 'files', 'name' => 'נוסף'],
            ['id' => 'signature', 'type' => 'signature', 'name' => 'חתימה'],
            ['id' => 'upload_url', 'type' => 'url', 'file_upload' => true, 'name' => 'קובץ'],
            ['id' => 'external', 'type' => 'url', 'name' => 'אתר'],
        ],
    ]);
    // Even an accidentally expired test token cannot reach Google's SDK transport.
    $provider = OAuthProvider::factory()->for($user)->create(['refresh_token' => '']);
    $integration = FormIntegration::factory()->for($form)->for($provider, 'provider')->create([
        'integration_id' => 'google_drive',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => $settings + ['root_folder_name' => 'קבלות'],
    ]);

    return [$form, $integration, $provider, $user];
}

function receiptRegister(object $form, array $answers, ?FormSubmission $submission = null): Delivery
{
    $submission ??= $form->submissions()->create(['status' => FormSubmission::STATUS_COMPLETED, 'data' => $answers]);
    $ids = app(DriveDeliveryRegistrar::class)->register($form, $answers, $submission->id, false, false);

    return Delivery::findOrFail(array_values($ids)[0]);
}

function receiptSheetsSource(object $form, FormIntegration $drive, array $data = [], array $attributes = []): FormIntegration
{
    return FormIntegration::withoutEvents(fn () => FormIntegration::factory()->for($form)->create($attributes + [
        'integration_id' => 'google_sheets_v2',
        'status' => FormIntegration::STATUS_ACTIVE,
        'oauth_id' => $drive->oauth_id,
        'data' => $data + ['attachment_link_mode' => 'drive_file', 'drive_integration_id' => $drive->id],
    ]));
}

function receiptStore(object $form, string $name, string $body = 'synthetic invoice'): void
{
    Storage::put(FileUploadPathService::getFileUploadPath($form->id, $name), $body);
}

function receiptDrain(Delivery $delivery): Delivery
{
    for ($i = 0; $i < 30; $i++) {
        if (app(DriveDeliveryProcessor::class)->advance($delivery->id) !== 0) {
            return $delivery->fresh();
        }
    }
    throw new RuntimeException('Synthetic Drive delivery did not settle within its bounded steps.');
}

function receiptNextAttempt(object $test, Delivery $delivery): void
{
    $test->travelTo($delivery->fresh()->next_attempt_at->copy()->addSecond());
}

beforeEach(function () {
    config(['google_drive.enabled' => true, 'google_drive.delivery_receipts_enabled' => true]);
    config(['filesystems.default' => 'drive-receipts-tests']);
    Storage::fake('drive-receipts-tests');
    Queue::fake();
    Mail::fake();
    $this->remoteDrive = (new DriveDeliveryFake())->install();
});

it('leaves legacy uploads intact with receipts disabled', function () {
    config(['google_drive.delivery_receipts_enabled' => false]);
    [$form, $integration] = receiptFixture($this);
    receiptStore($form, 'invoice.pdf');
    $answers = ['invoice' => ['invoice.pdf']];
    $submission = $form->submissions()->create(['status' => 'completed', 'data' => $answers]);
    expect(app(DriveDeliveryRegistrar::class)->register($form, $answers, $submission->id, false, false))->toBe([]);

    (new GoogleDriveIntegration(new FormSubmitted($form, $answers), $integration, FormIntegration::getIntegration('google_drive')))->handle();

    expect(Delivery::count())->toBe(0)
        ->and($this->remoteDrive->uploads)->toHaveCount(1)
        ->and($this->remoteDrive->uploads[0]['metadata'])->not->toHaveKey('id')
        ->and($this->remoteDrive->generated)->toBe([]);
});

it('retains adopted source snapshots without depending on deployment or consumer gates', function (
    bool $driveEnabled,
    bool $receiptsEnabled,
    string $mode,
    string $rawId,
    string $status,
) {
    [$form, $integration, $provider] = receiptFixture($this, ['folder_path' => 'Original']);
    receiptSheetsSource($form, $integration, [
        'attachment_link_mode' => $mode, 'drive_integration_id' => (string) $integration->id,
    ], ['integration_id' => $rawId, 'status' => $status]);
    receiptSheetsSource($form, $integration, [
        'attachment_link_mode' => $mode, 'drive_integration_id' => (string) $integration->id,
    ], ['integration_id' => $rawId, 'status' => $status]);
    $unreferenced = FormIntegration::factory()->for($form)->for($provider, 'provider')->create([
        'integration_id' => 'google_drive', 'status' => FormIntegration::STATUS_ACTIVE,
    ]);
    config([
        'google_drive.enabled' => $driveEnabled,
        'google_drive.delivery_receipts_enabled' => $receiptsEnabled,
        'sheets.receipts_enabled' => false,
        'sheets.column_removal_enabled' => false,
        'sheets.drive_links_enabled' => false,
        'sheets.compatible_workers' => false,
    ]);

    $answers = ['invoice' => ['a.pdf', 'https://outside.test/external.pdf', 'b.pdf', 'a.pdf'], 'department' => 'Original'];
    $delivery = receiptRegister($form, $answers);
    $registrar = app(DriveDeliveryRegistrar::class);
    $same = $registrar->register($form, $answers + ['submission_id' => $delivery->form_submission_id], $delivery->form_submission_id, true, false);
    $changed = $registrar->register($form, array_replace($answers, ['department' => 'Edited']), $delivery->form_submission_id, true, false);

    expect($same)->toBe([$integration->id => $delivery->id])
        ->and($changed[$integration->id])->not->toBe($delivery->id)
        ->and(Delivery::count())->toBe(2)
        ->and(Delivery::where('form_integration_id', $unreferenced->id)->exists())->toBeFalse()
        ->and($delivery->source_hash)->toBe(DriveDeliveryRegistrar::sourceHash($answers))
        ->and($delivery->oauth_id)->toBe($provider->id)
        ->and($delivery->account_hash)->toBe(DriveDeliveryGuard::accountHash($provider))
        ->and($delivery->payload['answers']['invoice'])->toBe($answers['invoice'])
        ->and($delivery->payload['schema']['properties'])->toBe($form->properties)
        ->and($delivery->settings['folder_path'])->toBe('Original')
        ->and($delivery->manifest[0]['source_indexes'])->toBe([0, 2, 3])
        ->and($delivery->manifest[0]['file_keys'][0])->toBe($delivery->manifest[0]['file_keys'][2])
        ->and($delivery->files()->count())->toBe(2)
        ->and(receiptDrain($delivery)->state)->toBe(Delivery::STATE_BLOCKED)
        ->and($delivery->fresh()->error_code)->toBe('drive_delivery_disabled')
        ->and($delivery->files()->whereNotNull('google_file_id')->exists())->toBeFalse()
        ->and(app(DriveDeliveryResultResolver::class)->resolve($delivery)->status)->toBe(DriveDeliveryOutcome::UNAVAILABLE)
        ->and(app(DriveDeliveryRecovery::class)->recover()['dispatched'])->toBe(0);
    Http::assertNothingSent();
    Mail::assertNothingSent();
})->with([
    'file, receipts off' => [true, false, 'drive_file', 'google_sheets_v2', 'active'],
    'folder, receipts off' => [true, false, 'drive_folder', 'google_sheets_v2', 'active'],
    'file, Drive off' => [false, true, 'drive_file', 'google_sheets_v2', 'active'],
    'folder, both off' => [false, false, 'drive_folder', 'google_sheets_v2', 'active'],
    'legacy Sheets discriminator' => [true, false, 'drive_file', 'google_sheets', 'active'],
    'paused adopted consumer' => [true, false, 'drive_file', 'google_sheets_v2', 'inactive'],
]);

it('does not adopt default, malformed, deleted or non-Sheets policies while gated', function (string $case) {
    [$form, $integration] = receiptFixture($this);
    $sheet = receiptSheetsSource($form, $integration);
    $data = (array) $sheet->data;
    match ($case) {
        'formy' => $data['attachment_link_mode'] = 'formy',
        'missing mode' => $data['attachment_link_mode'] = null,
        'unknown mode' => $data['attachment_link_mode'] = 'drive',
        'missing source' => $data['drive_integration_id'] = null,
        'boolean source' => $data['drive_integration_id'] = true,
        'array source' => $data['drive_integration_id'] = [$integration->id],
        'fractional source' => $data['drive_integration_id'] = $integration->id . '.0',
        'wrong source type' => $data['drive_integration_id'] = $sheet->id,
        'non-Sheets' => $sheet->integration_id = 'webhook',
        'deleted' => $sheet->delete(),
    };
    $sheet->data = $data;
    $sheet->saveQuietly();
    config(['google_drive.delivery_receipts_enabled' => false]);
    $answers = [
        'invoice' => ['a.pdf'],
        'attachment_link_mode' => 'drive_file',
        'drive_integration_id' => $integration->id,
    ];
    $submission = $form->submissions()->create(['status' => FormSubmission::STATUS_COMPLETED, 'data' => $answers]);

    expect(app(DriveDeliveryRegistrar::class)->register($form, $answers, $submission->id, false, false))->toBe([])
        ->and(Delivery::count())->toBe(0);
    Http::assertNothingSent();
})->with([
    'formy', 'missing mode', 'unknown mode', 'missing source', 'boolean source',
    'array source', 'fractional source', 'wrong source type', 'non-Sheets', 'deleted',
]);

it('does not adopt a Drive source or Sheets consumer from another form', function (bool $foreignConsumer) {
    [$form, $integration] = receiptFixture($this);
    [$otherForm, $otherDrive] = receiptFixture($this);
    receiptSheetsSource($foreignConsumer ? $otherForm : $form, $foreignConsumer ? $integration : $otherDrive);
    config(['google_drive.delivery_receipts_enabled' => false]);
    $answers = ['invoice' => ['a.pdf']];
    $submission = $form->submissions()->create(['status' => FormSubmission::STATUS_COMPLETED, 'data' => $answers]);

    expect(app(DriveDeliveryRegistrar::class)->register($form, $answers, $submission->id, false, false))->toBe([])
        ->and(Delivery::count())->toBe(0);
    Http::assertNothingSent();
})->with(['foreign source' => [false], 'foreign consumer' => [true]]);

it('binds immutable sources, schema, settings and account without provider requests', function () {
    [$form, $integration, $provider] = receiptFixture($this, ['folder_path' => '2026']);
    $answers = ['invoice' => ['invoice.pdf'], 'department' => 'Finance'];
    $delivery = receiptRegister($form, $answers);
    $integration->update(['data' => ['root_folder_name' => 'New settings']]);
    $form->update(['title' => 'Changed', 'properties' => []]);

    expect($delivery->form_id)->toBe($form->id)
        ->and($delivery->workspace_id)->toBe($form->workspace_id)
        ->and($delivery->oauth_id)->toBe($provider->id)
        ->and($delivery->account_hash)->toBe(DriveDeliveryGuard::accountHash($provider))
        ->and($delivery->settings['folder_path'])->toBe('2026')
        ->and($delivery->payload['answers']['department'])->toBe('Finance')
        ->and($delivery->payload['schema']['properties'])->toHaveCount(6)
        ->and($delivery->toArray())->not->toHaveKeys(['payload', 'settings', 'manifest', 'account_hash']);
    Http::assertNothingSent();
});

it('keeps ordered field manifests while deduplicating stored objects rather than names or contents', function () {
    [$form] = receiptFixture($this);
    $delivery = receiptRegister($form, [
        'invoice' => ['two.pdf', 'https://outside.test/a.pdf', 'one%20invoice.pdf', 'two.pdf'],
        'other' => ['one invoice.pdf', 'distinct-uuid.pdf'],
        'signature' => 'data:image/png;base64,AAAA',
        'upload_url' => ['signed.png'],
        'external' => 'not-an-upload.pdf',
    ]);
    $files = $delivery->files()->get();
    expect($files->pluck('name')->all())->toBe(['two.pdf', 'one invoice.pdf', 'distinct-uuid.pdf', 'signed.png'])
        ->and(array_column($delivery->manifest, 'field_id'))->toBe(['invoice', 'other', 'signature', 'upload_url'])
        ->and($delivery->manifest[0]['file_keys'])->toBe([$files[0]->file_key, $files[1]->file_key, $files[0]->file_key])
        ->and($delivery->manifest[0]['source_indexes'])->toBe([0, 2, 3])
        ->and($delivery->manifest[1]['file_keys'])->toBe([$files[1]->file_key, $files[2]->file_key])
        ->and($delivery->manifest[2]['file_keys'])->toBe([]);
    Http::assertNothingSent();
});

it('rejects a foreign submission and never finds a receipt through a different binding', function () {
    [$form, $integration] = receiptFixture($this);
    [$foreign, $otherIntegration] = receiptFixture($this);
    $delivery = receiptRegister($form, ['invoice' => ['invoice.pdf']]);
    $registrar = app(DriveDeliveryRegistrar::class);

    expect(fn () => $registrar->register($foreign, [], $delivery->form_submission_id, false, false))
        ->toThrow(InvalidArgumentException::class);
    expect($registrar->findForSnapshot($form, ['invoice' => ['invoice.pdf']], $delivery->form_submission_id, $integration->id)?->id)->toBe($delivery->id)
        ->and($registrar->findForSnapshot($foreign, ['invoice' => ['invoice.pdf']], $delivery->form_submission_id, $integration->id))->toBeNull()
        ->and($registrar->findForSnapshot($form, ['invoice' => ['invoice.pdf']], $delivery->form_submission_id, $otherIntegration->id))->toBeNull()
        ->and($registrar->findForSnapshot($form, ['invoice' => ['changed.pdf']], $delivery->form_submission_id, $integration->id))->toBeNull();
});

it('deduplicates source retries but preserves completed-response edits as distinct snapshots', function () {
    [$form, $integration] = receiptFixture($this);
    $first = receiptRegister($form, ['department' => 'A', 'invoice' => ['a.pdf', 'b.pdf']]);
    $registrar = app(DriveDeliveryRegistrar::class);
    $same = $registrar->register($form, [
        'invoice' => ['a.pdf', 'b.pdf'], 'submission_id' => $first->form_submission_id, 'department' => 'A',
    ], $first->form_submission_id, true, false);
    $changed = $registrar->register($form, [
        'invoice' => ['b.pdf', 'a.pdf'], 'department' => 'A',
    ], $first->form_submission_id, true, false);

    expect($same)->toBe([$integration->id => $first->id])
        ->and($changed[$integration->id])->not->toBe($first->id)
        ->and(Delivery::count())->toBe(2)
        ->and($first->fresh()->payload['answers']['invoice'])->toBe(['a.pdf', 'b.pdf']);
});

it('distinguishes empty uploads and condition skips without any Google requests', function () {
    [$form, $integration] = receiptFixture($this);
    $empty = receiptRegister($form, ['invoice' => [], 'upload_url' => 'https://outside.test/file.pdf']);
    expect(receiptDrain($empty)->state)->toBe(Delivery::STATE_NO_FILES)
        ->and(app(DriveDeliveryResultResolver::class)->resolve($empty)->status)->toBe(DriveDeliveryOutcome::READY)
        ->and(app(DriveDeliveryResultResolver::class)->resolve($empty)->filesByField['invoice'])->toBe([]);

    $integration->update(['logic' => [
        'conditions' => ['operatorIdentifier' => 'and', 'children' => [[
            'identifier' => 'department',
            'value' => ['operator' => 'equals', 'property_meta' => ['id' => 'department', 'type' => 'text'], 'value' => 'Other'],
        ]]],
    ]]);
    $skipped = receiptRegister($form, ['invoice' => ['invoice.pdf'], 'department' => 'Finance']);
    $integration->update(['logic' => []]);
    expect(receiptDrain($skipped)->state)->toBe(Delivery::STATE_SKIPPED)
        ->and(app(DriveDeliveryResultResolver::class)->resolve($skipped)->status)->toBe(DriveDeliveryOutcome::UNAVAILABLE)
        ->and($skipped->fresh()->error_code)->toBe('conditions_not_met');
    Http::assertNothingSent();
});

it('registers after processing and before Sheets, dispatches only completed responses, and supplies server context', function (bool $suspendedAdoption) {
    [$form, $integration] = receiptFixture($this);
    $form->update(['enable_partial_submissions' => true]);
    expect($form->enable_partial_submissions)->toBeTrue()
        ->and($form->hasFeature('partial_submissions'))->toBeTrue();
    if ($suspendedAdoption) {
        receiptSheetsSource($form, $integration);
        config([
            'google_drive.enabled' => false,
            'google_drive.delivery_receipts_enabled' => false,
            'sheets.receipts_enabled' => false,
            'sheets.drive_links_enabled' => false,
            'sheets.compatible_workers' => false,
        ]);
    }
    Event::fake([FormSubmitted::class]);
    $sheets = Mockery::mock(SheetsDeliveryRegistrar::class);
    $sheets->shouldReceive('register')->twice()->andReturnUsing(function ($form, $answers, $id, $wasCompleted, $partial) use ($integration) {
        expect(Delivery::where('form_submission_id', $id)->count())->toBe($partial ? 0 : 1);
        if (!$partial) {
            expect(app(DriveDeliveryRegistrar::class)->findForSnapshot($form, $answers, $id, $integration->id))->not->toBeNull();
        }
        return [];
    });
    app()->instance(SheetsDeliveryRegistrar::class, $sheets);
    $uuid = (string) Str::uuid();
    $name = 'invoice_' . $uuid . '.txt';
    Storage::put(FileUploadPathService::getTmpFileUploadPath($uuid, $form, 'invoice'), 'synthetic invoice');
    $partial = new StoreFormSubmissionJob($form, ['department' => 'A', 'invoice' => [$name], 'is_partial' => true]);
    $partial->handle();
    $partialRow = $partial->committedSubmission();
    expect($partialRow->status)->toBe(FormSubmission::STATUS_PARTIAL)
        ->and(Str::isUuid($partialRow->public_id))->toBeTrue()
        ->and($partialRow->submission_revision)->toBeGreaterThan(0);
    Queue::assertNotPushed(DeliverDriveSubmissionJob::class);
    Event::assertNotDispatched(FormSubmitted::class);

    $completed = new StoreFormSubmissionJob($form, [
        'department' => 'A', 'invoice' => [$name], 'submission_id' => $partialRow->public_id,
        'expected_form_revision' => $form->definition_revision,
        'expected_submission_revision' => $partialRow->submission_revision,
        'deliveryContext' => ['drive_delivery_ids' => [$integration->id => 999]],
    ]);
    $completed->handle();
    expect($completed->committedSubmission()->id)->toBe($partialRow->id);
    $delivery = Delivery::sole();
    expect($delivery->payload['answers']['invoice'])->toBe([$name])
        ->and($delivery->payload['answers'])->not->toHaveKey('deliveryContext');
    Queue::assertPushed(DeliverDriveSubmissionJob::class, fn ($job) => $job->deliveryId === $delivery->id && $job->afterCommit === true);
    Event::assertDispatched(FormSubmitted::class, fn ($event) => $event->deliveryContext === [
        'version' => 1, 'drive_delivery_ids' => [$integration->id => $delivery->id],
    ]);
    Http::assertNothingSent();
})->with(['normal rollout' => [false], 'suspended adoption' => [true]]);

it('rolls delivery registration back with the submission transaction', function () {
    [$form] = receiptFixture($this);
    expect(fn () => DB::transaction(function () use ($form) {
        receiptRegister($form, ['invoice' => ['invoice.pdf']]);
        throw new RuntimeException('synthetic rollback');
    }))->toThrow(RuntimeException::class);
    expect(Delivery::count())->toBe(0)->and(DeliveryFile::count())->toBe(0);
});

it('persists generated IDs before bytes and returns every ordered verified copy to multiple readers', function () {
    [$form] = receiptFixture($this);
    receiptStore($form, 'a.pdf', 'same body');
    receiptStore($form, 'b.pdf', 'same body');
    $delivery = receiptRegister($form, ['invoice' => ['b.pdf', 'a.pdf', 'b.pdf'], 'other' => ['a.pdf']]);
    $this->remoteDrive->onUpload = function ($id, $metadata, $body) use ($delivery) {
        $file = DeliveryFile::where('google_file_id', $id)->sole();
        expect($file->state)->toBe(DeliveryFile::STATE_UPLOADING)
            ->and($file->identity_marker)->toBe($metadata['appProperties']['formy_upload'])
            ->and($metadata['appProperties']['formy_account'])->toBe($delivery->account_hash)
            ->and($body)->toBe('same body');
        return null;
    };
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_SUCCEEDED);
    $resolver = app(DriveDeliveryResultResolver::class);
    $result = $resolver->resolve($delivery);
    expect($result->status)->toBe('ready')
        ->and(array_column($result->filesByField['invoice'], 'id'))->toBe(['generated-1', 'generated-2', 'generated-1'])
        ->and(array_column($result->filesByField['invoice'], 'source_key'))->toBe($delivery->manifest[0]['file_keys'])
        ->and($result->filesByField['invoice'][0]['source_key'])->not->toBe($result->filesByField['invoice'][1]['source_key'])
        ->and($result->filesByField['other'][0]['source_key'])->toBe($result->filesByField['invoice'][1]['source_key'])
        ->and($result->filesByField['other'][0]['folder_link'])->toBe('https://drive.google.com/drive/folders/folder-1')
        ->and($resolver->resolve($delivery)->filesByField)->toBe($result->filesByField)
        ->and($result->sourceIndexesByField['invoice'])->toBe([0, 1, 2])
        ->and($this->remoteDrive->uploads)->toHaveCount(2)
        ->and($this->remoteDrive->generated)->toHaveCount(2);
    receiptDrain($delivery);
    expect($this->remoteDrive->uploads)->toHaveCount(2)
        ->and($delivery->fresh()->formIntegration->events()->count())->toBe(1)
        ->and($delivery->fresh()->submission->data['invoice'])->toBe(['b.pdf', 'a.pdf', 'b.pdf']);
});

it('records the actual routed folder from frozen answers and settings without overwriting owner edits', function () {
    [$form, $integration] = receiptFixture($this, [
        'folder_path' => '<span mention="true" mention-field-id="department">Department</span>/2026',
    ]);
    receiptStore($form, 'a.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf'], 'department' => 'Finance']);
    $integration->update(['data' => ['root_folder_name' => 'New root', 'folder_path' => 'New path', 'unrelated' => 'keep']]);
    $form->update(['properties' => [], 'title' => 'New form name']);
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_SUCCEEDED)
        ->and(array_column($this->remoteDrive->folders, 'name'))->toBe(['קבלות', 'Finance', '2026'])
        ->and($delivery->files()->sole()->folder_id)->toBe('folder-3')
        ->and((array) $integration->fresh()->data)->toBe(['root_folder_name' => 'New root', 'folder_path' => 'New path', 'unrelated' => 'keep']);
});

it('does not retry a Drive folder create after an unacknowledged response', function () {
    [$form] = receiptFixture($this, ['folder_path' => 'Finance']);
    receiptStore($form, 'invoice.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['invoice.pdf']]);
    $folderCreates = 0;
    $this->remoteDrive->onFolder = function () use (&$folderCreates) {
        $folderCreates++;
        if ($folderCreates === 2) {
            throw new RuntimeException('Drive folder create was retried after an ambiguous first response.');
        }
        throw new ConnectionException('Synthetic folder create acknowledgement was lost.');
    };

    $first = receiptDrain($delivery);

    expect($first->state)->toBe(Delivery::STATE_PENDING)
        ->and($first->error_code)->toBe('drive_transport_unavailable')
        ->and($this->remoteDrive->folders)->toHaveCount(1);

    $this->remoteDrive->onFolder = null;
    receiptNextAttempt($this, $delivery);

    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_SUCCEEDED)
        ->and(array_column($this->remoteDrive->folders, 'name'))->toBe(['קבלות', 'Finance'])
        ->and($delivery->files()->sole()->folder_id)->toBe('folder-2');
});

it('does not create a duplicate Drive folder after the folder-resolution lock times out', function () {
    [$form, $integration, $provider] = receiptFixture($this, [
        'root_folder_id' => 'existing-root',
        'root_folder_resolved_name' => 'קבלות',
        'folder_path' => 'Finance',
    ]);
    $this->remoteDrive->folders['existing-root'] = [
        'id' => 'existing-root',
        'name' => 'קבלות',
        'parents' => ['root'],
        'mimeType' => 'application/vnd.google-apps.folder',
        'trashed' => false,
    ];
    receiptStore($form, 'invoice.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['invoice.pdf']]);
    $lockKey = 'google-drive-folder-' . md5($provider->id . '|existing-root|Finance') . '-lock';
    $lock = Cache::lock($lockKey, 60);
    expect($lock->get())->toBeTrue();
    $this->remoteDrive->onFolder = function ($id) {
        $this->remoteDrive->folders['holder-folder'] = $this->remoteDrive->folders[$id] + ['id' => 'holder-folder'];
    };

    try {
        $first = receiptDrain($delivery);
    } finally {
        $this->remoteDrive->onFolder = null;
        $lock->release();
    }

    expect($first->state)->toBe(Delivery::STATE_PENDING)
        ->and($first->error_code)->toBe('drive_transport_unavailable')
        ->and(collect($this->remoteDrive->folders)->where('name', 'Finance')->count())->toBe(0);

    $this->remoteDrive->folders['holder-folder'] = [
        'id' => 'holder-folder',
        'name' => 'Finance',
        'parents' => ['existing-root'],
        'mimeType' => 'application/vnd.google-apps.folder',
        'trashed' => false,
    ];
    receiptNextAttempt($this, $delivery);

    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_SUCCEEDED)
        ->and(collect($this->remoteDrive->folders)->where('name', 'Finance')->count())->toBe(1)
        ->and($delivery->files()->sole()->folder_id)->toBe('holder-folder');
});

it('does not overwrite settings edited during root resolution', function () {
    [$form, $integration] = receiptFixture($this);
    receiptStore($form, 'a.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    $this->remoteDrive->onFolder = function () use ($integration) {
        $integration->update(['data' => ['root_folder_name' => 'Owner edit', 'root_folder_id' => 'owner-root']]);
    };
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_SUCCEEDED)
        ->and($integration->fresh()->data->root_folder_name)->toBe('Owner edit')
        ->and($integration->fresh()->data->root_folder_id)->toBe('owner-root')
        ->and($delivery->files()->sole()->folder_id)->toBe('folder-1');
});

it('uses the root when routing is withheld and preserves its actual link', function () {
    [$form] = receiptFixture($this, ['folder_path' => 'Not available/2026'], 'lite');
    receiptStore($form, 'a.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_SUCCEEDED)
        ->and($delivery->fresh()->destination['routing_withheld'])->toBeTrue()
        ->and($delivery->files()->sole()->folder_link)->toBe(DriveClient::folderLink('folder-1'))
        ->and($this->remoteDrive->folders)->toHaveCount(1);
});

it('retains a renamed or moved usable root by its ID', function () {
    [$form] = receiptFixture($this, ['root_folder_id' => 'moved-root', 'root_folder_resolved_name' => 'קבלות']);
    $this->remoteDrive->folders['moved-root'] = [
        'id' => 'moved-root', 'name' => 'Renamed', 'parents' => ['shared-parent'],
        'mimeType' => 'application/vnd.google-apps.folder', 'trashed' => false,
    ];
    receiptStore($form, 'a.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_SUCCEEDED)
        ->and($delivery->files()->sole()->folder_id)->toBe('moved-root')
        ->and($this->remoteDrive->folders)->toHaveCount(1);
});

it('holds a changed OAuth binding until the exact original account is restored', function () {
    [$form, $integration, $provider, $user] = receiptFixture($this);
    receiptStore($form, 'a.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    $other = OAuthProvider::factory()->for($user)->create(['provider_user_id' => 'other-google', 'refresh_token' => '']);
    $integration->update(['oauth_id' => $other->id]);
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_BLOCKED)
        ->and($delivery->fresh()->error_code)->toBe('drive_account_changed')
        ->and(app(DriveDeliveryResultResolver::class)->resolve($delivery)->status)->toBe('unavailable');
    Http::assertNothingSent();
    expect(app(DriveDeliveryRecovery::class)->retry($delivery))->toBeFalse();
    $integration->update(['oauth_id' => $provider->id]);
    expect(app(DriveDeliveryRecovery::class)->recover()['resumed'])->toBe(1);
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_SUCCEEDED);
});

it('rejects a changed identity on the same OAuth row and a foreign workspace account', function () {
    [$form, , $provider] = receiptFixture($this);
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    $originalSubject = $provider->provider_user_id;
    expect(fn () => $provider->update(['provider_user_id' => 'changed-subject']))
        ->toThrow(LogicException::class, 'Native OAuth identity and authentication provenance require their canonical writer.')
        ->and($provider->fresh()->provider_user_id)->toBe($originalSubject);
    // Out-of-band legacy corruption control, not a supported native account reassignment.
    expect(DB::table('oauth_providers')->where('id', $provider->id)
        ->where('provider_user_id', $originalSubject)
        ->update(['provider_user_id' => 'changed-subject']))->toBe(1);
    expect(receiptDrain($delivery)->error_code)->toBe('drive_account_changed');

    [$foreign, $integration] = receiptFixture($this);
    $integration->update(['oauth_id' => $provider->id]);
    $blocked = receiptRegister($foreign, ['invoice' => ['a.pdf']]);
    expect($blocked->state)->toBe(Delivery::STATE_BLOCKED)
        ->and($blocked->error_code)->toBe('drive_account_not_in_workspace');
    Http::assertNothingSent();
});

it('keeps gate-off owned events out of legacy Drive without suppressing another integration', function () {
    [$form, $integration] = receiptFixture($this);
    $answers = ['invoice' => ['a.pdf']];
    $delivery = receiptRegister($form, $answers);
    $answers['submission_id'] = $delivery->form_submission_id;
    config(['google_drive.delivery_receipts_enabled' => false]);
    $event = new FormSubmitted($form, $answers, [], ['version' => 1, 'drive_delivery_ids' => [$integration->id => $delivery->id]]);
    $other = FormIntegration::factory()->for($form)->create(['integration_id' => 'webhook', 'status' => 'inactive']);
    $registrar = app(DriveDeliveryRegistrar::class);
    expect($registrar->ownsEvent($event, $other))->toBeFalse()
        ->and($registrar->ownsEvent(new FormSubmitted($form, $answers), $integration))->toBeTrue();
    (new NotifyFormSubmission())->handle($event);
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_BLOCKED)
        ->and($delivery->fresh()->error_code)->toBe('drive_delivery_disabled');
    Http::assertNothingSent();
});

it('owns new suspended responses in Notify and recovers the original snapshot after re-enabling', function (bool $withContext) {
    [$form, $integration, $provider] = receiptFixture($this);
    receiptSheetsSource($form, $integration);
    $unreferenced = FormIntegration::factory()->for($form)->for($provider, 'provider')->create([
        'integration_id' => 'google_drive', 'status' => FormIntegration::STATUS_ACTIVE,
    ]);
    $email = FormIntegration::factory()->for($form)->create(['integration_id' => 'email', 'status' => 'active']);
    config(['google_drive.delivery_receipts_enabled' => false, 'sheets.drive_links_enabled' => false]);
    receiptStore($form, 'original.pdf');
    $answers = ['invoice' => ['original.pdf'], 'department' => 'Original'];
    $delivery = receiptRegister($form, $answers);
    $answers['submission_id'] = $delivery->form_submission_id;
    $context = $withContext ? ['version' => 1, 'drive_delivery_ids' => [$integration->id => $delivery->id]] : [];
    $event = new FormSubmitted($form, $answers, [], $context);
    app()->instance('drive.test.notification_ids', []);
    $listener = new class () extends NotifyFormSubmission {
        public static function getIntegrationHandler(FormSubmitted $event, FormIntegration $formIntegration): AbstractIntegrationHandler
        {
            app()->instance('drive.test.notification_ids', [...app('drive.test.notification_ids'), $formIntegration->id]);

            return new class ($event, $formIntegration, []) extends AbstractIntegrationHandler {
                public static function getValidationRules(?\App\Models\Forms\Form $form): array
                {
                    return [];
                }

                public function handle(): void
                {
                }
            };
        }
    };
    $listener->handle($event);

    expect(app('drive.test.notification_ids'))->not->toContain($integration->id)
        ->and(app('drive.test.notification_ids'))->toContain($unreferenced->id, $email->id)
        ->and(receiptDrain($delivery)->state)->toBe(Delivery::STATE_BLOCKED)
        ->and(app(DriveDeliveryRecovery::class)->recover()['resumed'])->toBe(0);
    Http::assertNothingSent();
    Mail::assertNothingSent();

    $form->update(['properties' => []]);
    $integration->update(['data' => ['root_folder_name' => 'Owner edit']]);
    $delivery->submission->update(['data' => ['invoice' => ['later.pdf'], 'department' => 'Edited']]);
    config(['google_drive.delivery_receipts_enabled' => true]);

    expect(app(DriveDeliveryRecovery::class)->recover()['resumed'])->toBe(1)
        ->and(receiptDrain($delivery)->state)->toBe(Delivery::STATE_SUCCEEDED)
        ->and($this->remoteDrive->uploads)->toHaveCount(1)
        ->and($this->remoteDrive->uploads[0]['metadata']['name'])->toBe('original.pdf')
        ->and($delivery->fresh()->payload['answers'])->toBe($answers)
        ->and($integration->fresh()->data->root_folder_name)->toBe('Owner edit')
        ->and(app(DriveDeliveryRegistrar::class)->findForSnapshot($form, $answers, $delivery->form_submission_id, $integration->id)->id)->toBe($delivery->id);
    Queue::assertPushed(DeliverDriveSubmissionJob::class, fn ($job) => $job->deliveryId === $delivery->id);
    (new DeliverDriveSubmissionJob($delivery->id))->handle(app(DriveDeliveryProcessor::class));
    expect($this->remoteDrive->uploads)->toHaveCount(1);
    Mail::assertNothingSent();
})->with(['server context' => [true], 'old queued event without context' => [false]]);

it('default-initializes event context when old queued data is unserialized', function () {
    [$form] = receiptFixture($this);
    $event = new FormSubmitted($form, []);
    $serialized = $event->__serialize();
    unset($serialized['deliveryContext']);
    $old = (new ReflectionClass(FormSubmitted::class))->newInstanceWithoutConstructor();
    $old->__unserialize($serialized);
    expect($old->deliveryContext)->toBe([])->and($old->meta)->toBe([]);
});

it('never reports missing files or a partial delivery as a ready result', function () {
    [$form] = receiptFixture($this);
    receiptStore($form, 'present.pdf');
    $missing = receiptRegister($form, ['invoice' => ['missing.pdf']]);
    expect(receiptDrain($missing)->state)->toBe(Delivery::STATE_MISSING_FILES)
        ->and($this->remoteDrive->generated)->toBe([]);
    $partial = receiptRegister($form, ['invoice' => ['present.pdf', 'missing.pdf']]);
    expect(receiptDrain($partial)->state)->toBe(Delivery::STATE_PARTIAL)
        ->and(app(DriveDeliveryResultResolver::class)->resolve($partial)->status)->toBe('unavailable')
        ->and(app(DriveDeliveryResultResolver::class)->resolve($partial)->filesByField)->toBe([]);
    expect($partial->fresh()->formIntegration->events()->latest('id')->first()->status)->toBe(FormIntegrationsEvent::STATUS_ERROR);
    receiptStore($form, 'missing.pdf');
    expect(app(DriveDeliveryRecovery::class)->retry($partial))->toBeTrue();
    expect(receiptDrain($partial)->state)->toBe(Delivery::STATE_SUCCEEDED)
        ->and($this->remoteDrive->uploads)->toHaveCount(2);
});

it('retains an explicit partial failure while other files continue', function () {
    [$form] = receiptFixture($this);
    receiptStore($form, 'a.pdf');
    receiptStore($form, 'b.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf', 'b.pdf']]);
    $this->remoteDrive->onUpload = fn ($id) => $id === 'generated-1' ? Http::response(['error' => 'secret provider body'], 403) : null;
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_PARTIAL)
        ->and($delivery->files()->first()->error_code)->toBe('drive_http_403')
        ->and($delivery->files()->first()->error_message)->not->toContain('secret provider body')
        ->and($this->remoteDrive->uploads)->toHaveCount(2);
});

it('takes only one live claim and fences stale workers after lease expiry', function () {
    [$form] = receiptFixture($this);
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    $token = $delivery->claim();
    expect($token)->not->toBeNull()
        ->and($delivery->fresh()->claim())->toBeNull()
        ->and($delivery->fresh()->attempts)->toBe(1);
    app(DriveDeliveryRecovery::class)->recover();
    expect($delivery->fresh()->state)->toBe(Delivery::STATE_PROCESSING);
    $this->travel(301)->seconds();
    expect(app(DriveDeliveryRecovery::class)->recover()['expired'])->toBe(1)
        ->and($delivery->updateOwned($token, ['state' => Delivery::STATE_SUCCEEDED]))->toBeFalse()
        ->and($delivery->fresh()->state)->toBe(Delivery::STATE_UNCERTAIN)
        ->and(app(DriveDeliveryResultResolver::class)->resolve($delivery)->status)->toBe('pending');
    Http::assertNothingSent();
});

it('verifies an upload after a lost acknowledgement without sending it again', function () {
    [$form] = receiptFixture($this);
    receiptStore($form, 'a.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    $this->remoteDrive->onUpload = fn () => throw new ConnectionException('synthetic lost acknowledgement');
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_UNCERTAIN)
        ->and($delivery->files()->sole()->state)->toBe(DeliveryFile::STATE_UNCERTAIN)
        ->and($delivery->files()->sole()->verified_at)->toBeNull();
    receiptDrain($delivery);
    expect($this->remoteDrive->uploads)->toHaveCount(1);
    receiptNextAttempt($this, $delivery);
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_SUCCEEDED)
        ->and($this->remoteDrive->uploads)->toHaveCount(1)
        ->and($this->remoteDrive->generated)->toHaveCount(1);
});

it('reuses a persisted ID and a fresh complete stream after an unsent transport failure', function () {
    [$form] = receiptFixture($this);
    receiptStore($form, 'a.pdf', 'full synthetic body');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    $this->remoteDrive->persistUploads = false;
    $this->remoteDrive->onUpload = fn () => throw new ConnectionException('synthetic dropped request');
    receiptDrain($delivery);
    $this->remoteDrive->persistUploads = true;
    $this->remoteDrive->onUpload = null;
    receiptNextAttempt($this, $delivery);
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_SUCCEEDED)
        ->and(array_column($this->remoteDrive->uploads, 'id'))->toBe(['generated-1', 'generated-1'])
        ->and(array_column($this->remoteDrive->uploads, 'body'))->toBe(['full synthetic body', 'full synthetic body'])
        ->and($this->remoteDrive->generated)->toHaveCount(1);
});

it('requires independently verified identity, account and destination after a 409', function (string $mutation) {
    [$form] = receiptFixture($this);
    receiptStore($form, 'a.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    $this->remoteDrive->onUpload = function ($id) use ($mutation) {
        match ($mutation) {
            'marker' => $this->remoteDrive->files[$id]['appProperties']['formy_upload'] = 'foreign',
            'account' => $this->remoteDrive->files[$id]['appProperties']['formy_account'] = 'foreign',
            'destination' => $this->remoteDrive->files[$id]['parents'] = ['foreign-folder'],
            'checksum' => $this->remoteDrive->files[$id]['md5Checksum'] = md5('foreign'),
            'trashed' => $this->remoteDrive->files[$id]['trashed'] = true,
            default => null,
        };
        return Http::response([], 409);
    };
    $result = receiptDrain($delivery);
    expect($result->state)->toBe($mutation === 'none' ? Delivery::STATE_SUCCEEDED : Delivery::STATE_FAILED)
        ->and($this->remoteDrive->generated)->toHaveCount(1)
        ->and($this->remoteDrive->uploads)->toHaveCount(1);
    if ($mutation !== 'none') {
        expect($result->error_code)->toBe('drive_receipt_mismatch')
            ->and(app(DriveDeliveryResultResolver::class)->resolve($result)->status)->toBe('unavailable');
    }
})->with(['none', 'marker', 'account', 'destination', 'checksum', 'trashed']);

it('does not count a malformed acknowledgement as delivery even when Google may have committed', function () {
    [$form] = receiptFixture($this);
    receiptStore($form, 'a.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    $this->remoteDrive->onUpload = fn () => Http::response([]);
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_UNCERTAIN)
        ->and($delivery->files()->sole()->verified_at)->toBeNull();
    receiptNextAttempt($this, $delivery);
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_SUCCEEDED)
        ->and($this->remoteDrive->uploads)->toHaveCount(1);
});

it('bounds uncertain retries without replacing IDs or silently falling back', function () {
    [$form, $integration] = receiptFixture($this);
    receiptStore($form, 'a.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    $this->remoteDrive->persistUploads = false;
    $this->remoteDrive->onUpload = fn () => Http::response([], 409);
    for ($i = 0; $i < 4; $i++) {
        receiptDrain($delivery);
        if ($delivery->fresh()->next_attempt_at !== null) {
            receiptNextAttempt($this, $delivery);
        }
    }
    expect($delivery->fresh()->state)->toBe(Delivery::STATE_UNCERTAIN)
        ->and($delivery->fresh()->next_attempt_at)->toBeNull()
        ->and($this->remoteDrive->uploads)->toHaveCount(4)
        ->and(array_unique(array_column($this->remoteDrive->uploads, 'id')))->toBe(['generated-1'])
        ->and(app(DriveDeliveryResultResolver::class)->resolve($delivery)->status)->toBe('unavailable');
    (new GoogleDriveIntegration(
        new FormSubmitted($form, ['invoice' => ['a.pdf'], 'submission_id' => $delivery->form_submission_id]),
        $integration,
        FormIntegration::getIntegration('google_drive'),
    ))->handle();
    expect($this->remoteDrive->uploads)->toHaveCount(4);
});

it('recovers remote success followed by local receipt failure using only a verified GET', function () {
    [$form] = receiptFixture($this);
    receiptStore($form, 'a.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    $armed = true;
    Event::listen('eloquent.updating: ' . DeliveryFile::class, function ($file) use (&$armed) {
        if ($armed && $file->state === DeliveryFile::STATE_VERIFIED) {
            $armed = false;
            throw new RuntimeException('synthetic local receipt failure');
        }
    });
    expect(fn () => receiptDrain($delivery))->toThrow(RuntimeException::class, 'synthetic local receipt failure');
    expect($delivery->fresh()->state)->toBe(Delivery::STATE_PROCESSING)
        ->and($delivery->files()->sole()->state)->toBe(DeliveryFile::STATE_UPLOADING)
        ->and($this->remoteDrive->uploads)->toHaveCount(1);
    $this->travel(301)->seconds();
    app(DriveDeliveryRecovery::class)->recover();
    receiptNextAttempt($this, $delivery);
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_SUCCEEDED)
        ->and($this->remoteDrive->uploads)->toHaveCount(1);
});

it('will not send changed storage bytes under an already prepared upload identity', function () {
    [$form] = receiptFixture($this);
    receiptStore($form, 'a.pdf', 'original');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    $this->remoteDrive->persistUploads = false;
    $this->remoteDrive->onUpload = fn () => throw new ConnectionException('synthetic lost request');
    receiptDrain($delivery);
    receiptStore($form, 'a.pdf', 'changed');
    receiptNextAttempt($this, $delivery);
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_UNCERTAIN)
        ->and($delivery->fresh()->error_code)->toBe('drive_source_changed')
        ->and($delivery->fresh()->next_attempt_at)->toBeNull()
        ->and($this->remoteDrive->uploads)->toHaveCount(1);
});

it('redispatches lost registrations and keeps a dry-run read-only on the monitored scheduler', function () {
    [$form] = receiptFixture($this);
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    $delivery->update(['created_at' => now()->subMinutes(3)]);
    $this->artisan('drive:recover-deliveries --dry-run')->assertSuccessful();
    Queue::assertNotPushed(DeliverDriveSubmissionJob::class);
    expect($delivery->fresh()->state)->toBe(Delivery::STATE_PENDING);
    $this->artisan('drive:recover-deliveries')->assertSuccessful();
    Queue::assertPushed(DeliverDriveSubmissionJob::class, fn ($job) => $job->deliveryId === $delivery->id);
    $event = collect(app(Schedule::class)->events())->first(fn ($event) => str_contains($event->command ?? '', 'drive:recover-deliveries'));
    expect($event)->not->toBeNull()->and($event->expression)->toBe('*/5 * * * *')->and($event->withoutOverlapping)->toBeTrue();
    Http::assertNothingSent();
});

it('rotates a bounded blocked recovery scan past expired snapshots without refreshing their evidence', function (bool $alreadyChecked) {
    [$form] = receiptFixture($this);
    $rejected = [];
    for ($index = 0; $index < 101; $index++) {
        $delivery = receiptRegister($form, ['invoice' => ['expired.pdf'], 'department' => (string) $index]);
        $delivery->update([
            'state' => Delivery::STATE_BLOCKED,
            'payload' => null,
            'payload_cleared_at' => now()->subDays(15),
            'updated_at' => now()->subDays(30),
            'error_code' => 'drive_snapshot_unavailable',
            'event_fingerprint' => hash('sha256', 'recorded-' . $index),
            'attempts' => 2,
            'retry_count' => 3,
        ]);
        $rejected[] = $delivery->id;
    }
    $valid = receiptRegister($form, ['invoice' => ['valid.pdf'], 'department' => 'Recoverable']);
    $valid->update(['state' => Delivery::STATE_BLOCKED, 'error_code' => 'drive_delivery_disabled']);
    DB::table('drive_submission_deliveries')->whereIn('id', [...$rejected, $valid->id])->update([
        'recovery_checked_at' => $alreadyChecked ? now()->subHour() : null,
    ]);
    $snapshot = fn () => DB::table('drive_submission_deliveries')->whereIn('id', $rejected)->orderBy('id')->get()
        ->map(fn ($row) => Arr::except((array) $row, ['recovery_checked_at']))->all();
    $before = $snapshot();
    $allBefore = DB::table('drive_submission_deliveries')->orderBy('id')->get()->toJson();
    $recovery = app(DriveDeliveryRecovery::class);

    expect($recovery->recover(100, true)['resumed'])->toBe(0)
        ->and(DB::table('drive_submission_deliveries')->orderBy('id')->get()->toJson())->toBe($allBefore);
    Queue::assertNotPushed(DeliverDriveSubmissionJob::class);
    expect($recovery->recover()['resumed'])->toBe(0)->and($snapshot())->toBe($before);
    Queue::assertNotPushed(DeliverDriveSubmissionJob::class);
    expect($recovery->recover()['resumed'])->toBe(1)
        ->and($snapshot())->toBe($before)
        ->and($valid->fresh()->state)->toBe(Delivery::STATE_PENDING)
        ->and($valid->fresh()->getRawOriginal('recovery_checked_at'))->not->toBeNull()
        ->and(Delivery::whereIn('id', $rejected)->whereNull('recovery_checked_at')->count())->toBe(0);
    Queue::assertPushed(DeliverDriveSubmissionJob::class, 1);
    Queue::assertPushed(DeliverDriveSubmissionJob::class, fn ($job) => $job->deliveryId === $valid->id);
    Http::assertNothingSent();
    Mail::assertNothingSent();
})->with(['never examined' => [false], 'previously examined' => [true]]);

it('retains verified evidence after frozen answers expire and does not replay it', function () {
    [$form] = receiptFixture($this);
    receiptStore($form, 'a.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    receiptDrain($delivery);
    $delivery->update(['updated_at' => now()->subDays(15)]);
    expect(app(DriveDeliveryRecovery::class)->recover()['cleared'])->toBe(1)
        ->and($delivery->fresh()->payload)->toBeNull()
        ->and(app(DriveDeliveryResultResolver::class)->resolve($delivery)->status)->toBe('ready')
        ->and(app(DriveDeliveryRecovery::class)->retry($delivery))->toBeFalse();
    receiptDrain($delivery);
    expect($this->remoteDrive->uploads)->toHaveCount(1);
});

it('refuses unreadable snapshots and provider metadata without publishing links', function () {
    [$form] = receiptFixture($this);
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    $delivery->update(['payload_version' => 99]);
    expect(receiptDrain($delivery)->error_code)->toBe('drive_payload_version_unsupported')
        ->and(app(DriveDeliveryResultResolver::class)->resolve($delivery)->status)->toBe('unavailable');
    Http::assertNothingSent();
    expect(DriveClient::validFileLink('https://evil.test/file/d/abc/view', 'abc'))->toBeFalse()
        ->and(DriveClient::validFileLink('https://drive.google.com/file/d/other/view', 'abc'))->toBeFalse()
        ->and(DriveClient::validFileLink('https://drive.google.com@evil.test/file/d/abc/view', 'abc'))->toBeFalse();
});

it('rechecks routing entitlement before the first upload and freezes the resulting destination', function () {
    [$form, , , $user] = receiptFixture($this, ['folder_path' => 'Paid routing']);
    receiptStore($form, 'a.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    config(['pricing.test.lite.product_id' => 'prod_test_lite']);
    $user->subscriptions()->first()->items()->update(['product_id' => 'prod_test_lite']);
    $user->flush();

    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_SUCCEEDED)
        ->and($delivery->fresh()->destination['routing_withheld'])->toBeTrue()
        ->and($delivery->files()->sole()->folder_id)->toBe('folder-1')
        ->and($this->remoteDrive->folders)->toHaveCount(1);
});

it('blocks paused, deleted and insufficiently scoped connections without external calls', function (string $change) {
    [$form, $integration, $provider] = receiptFixture($this);
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    match ($change) {
        'paused' => $integration->update(['status' => FormIntegration::STATUS_INACTIVE]),
        'deleted' => $integration->delete(),
        'scope' => $provider->update(['scopes' => ['openid']]),
    };
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_BLOCKED)
        ->and($delivery->fresh()->error_code)->toBe($change === 'scope' ? 'drive_scope_missing' : 'drive_integration_inactive')
        ->and(app(DriveDeliveryRecovery::class)->retry($delivery))->toBeFalse();
    Http::assertNothingSent();
})->with(['paused', 'deleted', 'scope']);

it('does not upload partial responses, including a stale partial after completion', function () {
    [$form] = receiptFixture($this);
    $partial = $form->submissions()->create(['status' => FormSubmission::STATUS_PARTIAL, 'data' => []]);
    $registrar = app(DriveDeliveryRegistrar::class);
    expect($registrar->register($form, [], $partial->id, false, true))->toBe([])
        ->and(fn () => $registrar->register($form, [], $partial->id, false, false))->toThrow(InvalidArgumentException::class);
    $partial->update(['status' => FormSubmission::STATUS_COMPLETED]);
    expect($registrar->register($form, [], $partial->id, true, true))->toBe([])
        ->and(Delivery::count())->toBe(0);
    Http::assertNothingSent();
});

it('suppresses duplicate jobs even while the winning job is sending bytes', function () {
    [$form] = receiptFixture($this);
    receiptStore($form, 'a.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    $this->remoteDrive->onUpload = function () use ($delivery) {
        (new DeliverDriveSubmissionJob($delivery->id))->handle(app(DriveDeliveryProcessor::class));
        return null;
    };
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_SUCCEEDED)
        ->and($this->remoteDrive->uploads)->toHaveCount(1);
    $job = new DeliverDriveSubmissionJob($delivery->id);
    $job->handle(app(DriveDeliveryProcessor::class));
    expect($job->tries)->toBe(1)->and($job->timeout)->toBe(240)->and($job->failOnTimeout)->toBeTrue()
        ->and($this->remoteDrive->uploads)->toHaveCount(1);
});

it('never accepts an expired worker receipt and lets recovery verify the existing copy', function () {
    [$form] = receiptFixture($this);
    receiptStore($form, 'a.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    $this->remoteDrive->onUpload = function () use ($delivery) {
        $delivery->fresh()->update(['lease_expires_at' => now()->subSecond()]);
        app(DriveDeliveryRecovery::class)->recover();
        return null;
    };
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_UNCERTAIN)
        ->and($delivery->files()->sole()->verified_at)->toBeNull()
        ->and($this->remoteDrive->uploads)->toHaveCount(1);
    receiptNextAttempt($this, $delivery);
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_SUCCEEDED)
        ->and($this->remoteDrive->uploads)->toHaveCount(1);
});

it('keeps a receipt-read failure uncertain even after a successful upload response', function () {
    [$form] = receiptFixture($this);
    receiptStore($form, 'a.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    $this->remoteDrive->onRead = fn () => Http::response([], 403);
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_UNCERTAIN)
        ->and($delivery->files()->sole()->verified_at)->toBeNull()
        ->and($delivery->files()->sole()->error_code)->toBe('drive_http_403');
    $this->remoteDrive->onRead = null;
    receiptNextAttempt($this, $delivery);
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_SUCCEEDED)
        ->and($this->remoteDrive->uploads)->toHaveCount(1);
});

it('can recover an already uploaded file even when its Formy storage has disappeared', function () {
    [$form] = receiptFixture($this);
    receiptStore($form, 'a.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    $this->remoteDrive->onUpload = fn () => throw new ConnectionException('synthetic lost acknowledgement');
    receiptDrain($delivery);
    Storage::delete(FileUploadPathService::getFileUploadPath($form->id, 'a.pdf'));
    receiptNextAttempt($this, $delivery);
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_SUCCEEDED)
        ->and($this->remoteDrive->uploads)->toHaveCount(1);
});

it('leaves no generated or uploaded identity after malformed generateIds metadata', function () {
    config(['google_drive.delivery_max_retries' => 0]);
    [$form] = receiptFixture($this);
    receiptStore($form, 'a.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    $this->remoteDrive->onGenerate = fn () => Http::response(['ids' => []]);
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_FAILED)
        ->and($delivery->fresh()->error_code)->toBe('drive_metadata_invalid')
        ->and($delivery->files()->sole()->google_file_id)->toBeNull()
        ->and($this->remoteDrive->uploads)->toBe([]);
});

it('does not publish malformed or missing file metadata as a verified outcome', function () {
    [$form] = receiptFixture($this);
    receiptStore($form, 'a.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    $this->remoteDrive->onRead = fn () => Http::response([]);
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_UNCERTAIN)
        ->and($delivery->files()->sole()->verified_at)->toBeNull()
        ->and(app(DriveDeliveryResultResolver::class)->resolve($delivery)->filesByField)->toBe([]);
});

it('retries only the missing member of a multi-file delivery after worker loss', function () {
    [$form] = receiptFixture($this);
    receiptStore($form, 'a.pdf');
    receiptStore($form, 'b.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf', 'b.pdf']]);
    $this->remoteDrive->onUpload = fn ($id) => $id === 'generated-2'
        ? throw new ConnectionException('synthetic second-file acknowledgement loss') : null;
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_UNCERTAIN)
        ->and($delivery->files()->first()->state)->toBe(DeliveryFile::STATE_VERIFIED);
    receiptNextAttempt($this, $delivery);
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_SUCCEEDED)
        ->and($this->remoteDrive->uploads)->toHaveCount(2)
        ->and($delivery->files()->whereNotNull('verified_at')->count())->toBe(2);
});

it('clears old unavailable payloads without changing file IDs or claiming a retry is possible', function () {
    [$form] = receiptFixture($this);
    $delivery = receiptRegister($form, ['invoice' => ['gone.pdf']]);
    receiptDrain($delivery);
    $delivery->update(['updated_at' => now()->subDays(15)]);
    app(DriveDeliveryRecovery::class)->recover();
    expect($delivery->fresh()->payload)->toBeNull()
        ->and(app(DriveDeliveryRecovery::class)->retry($delivery))->toBeFalse()
        ->and(app(DriveDeliveryResultResolver::class)->resolve($delivery)->status)->toBe('unavailable');
});

it('isolates a Drive ownership lookup failure without retrying unrelated notifications', function () {
    [$form] = receiptFixture($this);
    FormIntegration::factory()->for($form)->create(['integration_id' => 'email', 'status' => 'active']);
    $registrar = Mockery::mock(DriveDeliveryRegistrar::class);
    $registrar->shouldReceive('ownsEvent')->andReturnUsing(function ($event, $integration) {
        if ($integration->integration_id === 'google_drive') {
            throw new RuntimeException('synthetic receipt lookup failure');
        }
        return false;
    });
    app()->instance(DriveDeliveryRegistrar::class, $registrar);
    app()->instance('drive.test.notifications', 0);
    $listener = new class () extends NotifyFormSubmission {
        public static function getIntegrationHandler(FormSubmitted $event, FormIntegration $formIntegration): AbstractIntegrationHandler
        {
            return new class ($event, $formIntegration, []) extends AbstractIntegrationHandler {
                public static function getValidationRules(?\App\Models\Forms\Form $form): array
                {
                    return [];
                }

                public function handle(): void
                {
                    app()->instance('drive.test.notifications', app('drive.test.notifications') + 1);
                }
            };
        }
    };
    $listener->handle(new FormSubmitted($form, []));
    expect(app('drive.test.notifications'))->toBe(1);
    Http::assertNothingSent();
});

it('refuses an incomplete manifest instead of dropping a verified attachment from the projection', function () {
    [$form] = receiptFixture($this);
    receiptStore($form, 'a.pdf');
    $delivery = receiptRegister($form, ['invoice' => ['a.pdf']]);
    receiptDrain($delivery);
    $delivery->update(['manifest' => [['field_id' => 'invoice', 'file_keys' => [], 'source_indexes' => []]]]);
    $result = app(DriveDeliveryResultResolver::class)->resolve($delivery);
    expect($result->status)->toBe('unavailable')
        ->and($result->reason)->toBe('drive_receipt_invalid')
        ->and($result->filesByField)->toBe([]);
});

it('keeps an Office binary upload whose verified view link opens the relevant Google editor', function (string $extension, string $mime, string $editor) {
    [$form] = receiptFixture($this);
    receiptStore($form, 'office.' . $extension, 'synthetic Office binary bytes');
    $delivery = receiptRegister($form, ['invoice' => ['office.' . $extension]]);
    $url = null;
    $this->remoteDrive->onUpload = function ($id, $metadata) use ($mime, $editor, &$url) {
        $url = 'https://docs.google.com/' . $editor . '/d/' . $id . '/edit?usp=drivesdk&rtpof=true&sd=true';
        $this->remoteDrive->files[$id]['mimeType'] = $mime;
        $this->remoteDrive->files[$id]['webViewLink'] = $url;
        expect($metadata)->not->toHaveKey('mimeType');
        return Http::response(['id' => $id, 'webViewLink' => $url]);
    };

    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_SUCCEEDED)
        ->and($delivery->files()->sole()->file_link)->toBe($url)
        ->and($delivery->files()->sole()->attempts)->toBe(1)
        ->and($delivery->fresh()->retry_count)->toBe(0)
        ->and(app(DriveDeliveryResultResolver::class)->resolve($delivery)->filesByField['invoice'][0]['link'])->toBe($url);
    receiptDrain($delivery);
    expect($this->remoteDrive->uploads)->toHaveCount(1)->and($this->remoteDrive->generated)->toHaveCount(1);
})->with([
    'Word' => ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'document'],
    'Excel' => ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'spreadsheets'],
    'PowerPoint' => ['pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'presentation'],
]);

it('uses only verified identity for unfamiliar view URLs rather than retrying the successful upload', function (mixed $url) {
    [$form] = receiptFixture($this);
    receiptStore($form, 'office.docx');
    $delivery = receiptRegister($form, ['invoice' => ['office.docx']]);
    $this->remoteDrive->onUpload = function ($id) use ($url) {
        $this->remoteDrive->files[$id]['webViewLink'] = $url;
        $this->remoteDrive->files[$id]['resourceKey'] = 'synthetic-resource-key';
        return Http::response(['id' => $id, 'webViewLink' => $url]);
    };
    expect(DriveClient::validFileLink($url, 'generated-1'))->toBeFalse()
        ->and(receiptDrain($delivery)->state)->toBe(Delivery::STATE_SUCCEEDED)
        ->and($delivery->files()->sole()->file_link)->toBe('https://drive.google.com/file/d/generated-1/view?resourcekey=synthetic-resource-key')
        ->and($delivery->fresh()->next_attempt_at)->toBeNull()
        ->and($delivery->fresh()->retry_count)->toBe(0);

    // Subsequent provider unavailability must not turn an unfamiliar URL into
    // permission to upload the already verified object again.
    $this->remoteDrive->onRead = fn () => Http::response([], 404);
    receiptDrain($delivery);
    expect($this->remoteDrive->uploads)->toHaveCount(1)
        ->and($delivery->files()->sole()->attempts)->toBe(1)
        ->and(app(DriveDeliveryResultResolver::class)->resolve($delivery)->status)->toBe('ready');
    Http::assertSent(fn (Request $request) => $request->method() === 'GET'
        && str_contains($request->url(), '/files/generated-1')
        && str_contains((string) $request['fields'], 'resourceKey'));
})->with([
    'unknown Google routing' => 'https://docs.google.com/document/u/0/d/generated-1/edit',
    'foreign host' => 'https://evil.test/file/d/generated-1/view',
    'credentials' => 'https://user:password@docs.google.com/document/d/generated-1/edit',
    'unexpected port' => 'https://docs.google.com:8443/document/d/generated-1/edit',
    'different editor file' => 'https://docs.google.com/document/d/foreign/edit',
    'unknown path' => 'https://docs.google.com/document/d/generated-1/copy',
    'missing link' => null,
]);

it('never uses a canonical link to excuse an unverified file identity', function () {
    [$form] = receiptFixture($this);
    receiptStore($form, 'office.docx');
    $delivery = receiptRegister($form, ['invoice' => ['office.docx']]);
    $this->remoteDrive->onUpload = function ($id) {
        $url = 'https://docs.google.com/document/u/0/d/' . $id . '/edit';
        $this->remoteDrive->files[$id]['webViewLink'] = $url;
        $this->remoteDrive->files[$id]['appProperties']['formy_upload'] = 'foreign';
        return Http::response(['id' => $id, 'webViewLink' => $url]);
    };
    expect(receiptDrain($delivery)->state)->toBe(Delivery::STATE_FAILED)
        ->and($delivery->fresh()->error_code)->toBe('drive_receipt_mismatch')
        ->and($delivery->files()->sole()->file_link)->toBeNull()
        ->and(app(DriveDeliveryResultResolver::class)->resolve($delivery)->status)->toBe('unavailable')
        ->and($this->remoteDrive->uploads)->toHaveCount(1);
});
