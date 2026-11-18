<?php

use App\Events\Forms\FormSubmitted;
use App\Integrations\Google\Google;
use App\Integrations\Google\Sheets\SheetsLinkCell;
use App\Integrations\Google\Sheets\SheetsMetadataClient;
use App\Integrations\Google\Sheets\SheetsPreparationFailed;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Integrations\Handlers\GoogleSheetsIntegration;
use App\Jobs\Integrations\DeliverSheetsItemRowsJob;
use App\Jobs\Integrations\ResumeSheetsAfterDriveDeliveryJob;
use App\Models\Integration\DriveSubmissionDelivery;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsMetadataReservation;
use App\Models\Integration\SheetsSubmissionDelivery;
use App\Service\Integrations\Drive\DriveDeliveryProcessor;
use App\Service\Integrations\Drive\DriveDeliveryRegistrar;
use App\Service\Integrations\Drive\DriveDeliveryReporter;
use App\Service\Integrations\Sheets\SheetsAttachmentLinks;
use App\Service\Integrations\Sheets\SheetsAttachmentProjection;
use App\Service\Integrations\Sheets\SheetsColumnRemoval;
use App\Service\Integrations\Sheets\SheetsDeliveryRegistrar;
use App\Service\Integrations\Sheets\SheetsDeliveryResumer;
use App\Service\Integrations\Sheets\SheetsProtocol;
use App\Service\Integrations\Sheets\SheetsReceiptReconciler;
use App\Service\Integrations\Sheets\SheetsReceiptWriter;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DriveDeliveryFake;
use Tests\Helpers\SheetsProtocolFixture;

require_once __DIR__ . '/../../../../Helpers/SheetsProtocolFixture.php';

function sheetsDriveFixture(object $test, string $rowMode = 'items', bool $removed = false): array
{
    $fixture = new SheetsProtocolFixture($test, $removed);
    $fixture->integration->provider->update(['refresh_token' => '']);
    $fixture->form->update(['properties' => [
        ...$fixture->form->properties,
        ['id' => 'invoice', 'type' => 'files', 'name' => 'קבצים', 'multiple' => true],
        ['id' => 'optional', 'type' => 'files', 'name' => 'רשות'],
        ['id' => 'signature', 'type' => 'signature', 'name' => 'חתימה'],
        ['id' => 'upload_url', 'type' => 'url', 'file_upload' => true, 'name' => 'העלאה'],
    ]]);
    $fixture->integration->update(['data' => array_merge((array) $fixture->integration->data, [
        'row_mode' => $rowMode,
        'repeater_field_id' => $rowMode === 'items' ? 'lines' : null,
    ])]);
    $fixture->integration->setRelation('form', $fixture->form);
    if (!$removed) {
        $columns = (new Google($fixture->integration))->sheets()->currentColumns();
        $columns[] = ['id' => null, 'name' => 'הערה ידנית'];
        $fixture->client->headers = array_column($columns, 'name');
        $fixture->client->columnCount = count($columns);
        $fixture->integration->update(['data' => array_merge((array) $fixture->integration->data, ['columns' => $columns])]);
    }
    $drive = FormIntegration::factory()->for($fixture->form)->for($fixture->integration->provider, 'provider')->create([
        'integration_id' => 'google_drive', 'status' => 'active',
        'data' => ['root_folder_name' => 'קבצי בדיקה', 'folder_path' => '2026'],
    ]);
    $fixture->integration->update(app(SheetsAttachmentLinks::class)->protectSave($fixture->form, [
        'integration_id' => 'google_sheets',
        'data' => array_merge((array) $fixture->integration->data, [
            'attachment_link_mode' => 'drive_file', 'drive_integration_id' => $drive->id,
        ]),
    ], $fixture->integration));
    app(SheetsReceiptWriter::class)->syncLayout($fixture->integration->fresh());
    $fixture->integration->refresh();
    $fixture->client->batches = [];
    $fixture->client->snapshotCount = 0;

    return [$fixture, $drive];
}

function sheetsDriveRegister(SheetsProtocolFixture $fixture, array $files = ['one.pdf'], array $extra = []): array
{
    $answers = array_merge($fixture->answers(), ['invoice' => $files], $extra);
    $submission = $fixture->form->submissions()->create(['status' => 'completed', 'data' => $answers]);
    $driveIds = app(DriveDeliveryRegistrar::class)->register($fixture->form, $answers, $submission->id, false, false);
    app(SheetsDeliveryRegistrar::class)->register($fixture->form, $answers, $submission->id, false, false);

    return [
        SheetsSubmissionDelivery::where('form_submission_id', $submission->id)->firstOrFail(),
        DriveSubmissionDelivery::findOrFail(array_values($driveIds)[0]),
        $answers,
    ];
}

function sheetsDriveVerify(DriveSubmissionDelivery $receipt): void
{
    foreach ($receipt->files as $file) {
        Storage::disk($file->storage_disk)->put($file->storage_path, 'synthetic-' . $file->position);
    }
    for ($step = 0; $step < 30; $step++) {
        if (app(DriveDeliveryProcessor::class)->advance($receipt->id) !== 0) {
            expect($receipt->fresh()->state)->toBe('succeeded');

            return;
        }
    }
    throw new RuntimeException('Synthetic Drive receipt did not settle.');
}

function sheetsInvoiceCell(SheetsProtocolFixture $fixture): array
{
    $columns = json_decode(json_encode($fixture->integration->fresh()->data->columns), true);
    $index = array_search('invoice', array_column($columns, 'id'), true);
    foreach ($fixture->client->batches as $batch) {
        foreach ($batch as $request) {
            if (isset($request['appendCells'])) {
                return $request['appendCells']['rows'][0]['values'][$index];
            }
        }
    }
    throw new RuntimeException('No synthetic append was recorded.');
}

beforeEach(function () {
    config([
        'sheets.receipts_enabled' => true, 'sheets.compatible_workers' => true,
        'sheets.column_removal_enabled' => true, 'sheets.drive_links_enabled' => true,
        'google_drive.enabled' => true, 'google_drive.delivery_receipts_enabled' => true,
        'filesystems.default' => 'sheets-drive-projection-tests',
    ]);
    Storage::fake('sheets-drive-projection-tests');
    Queue::fake();
    Notification::fake();
    $this->driveRemote = (new DriveDeliveryFake())->install();
});

it('waits without a Sheets claim, freezes verified links, and appends exactly once in both row modes', function (string $mode, int $rows) {
    [$fixture] = sheetsDriveFixture($this, $mode);
    [$delivery, $drive, $answers] = sheetsDriveRegister($fixture);
    expect($delivery->payload['version'])->toBe(3)
        ->and($delivery->payload['attachments']['delivery_id'])->toBe($drive->id)
        ->and($delivery->payload['answers']['invoice'])->toBe(['one.pdf']);
    $fixture->deliver($delivery);
    expect($delivery->fresh()->state)->toBe('blocked')
        ->and($delivery->fresh()->error_code)->toBe(SheetsAttachmentProjection::WAITING)
        ->and($delivery->fresh()->attempts)->toBe(0)
        ->and($delivery->fresh()->claim_token)->toBeNull()
        ->and($delivery->fresh()->receipt_id)->toBeNull()
        ->and($delivery->fresh()->attachment_projection)->toBeNull()
        ->and($fixture->client->snapshotCount)->toBe(0)
        ->and(app(SheetsDeliveryResumer::class)->resumeSelfHealing())->toBe(0);
    Notification::assertNothingSent();

    sheetsDriveVerify($drive);
    $uploads = count($this->driveRemote->uploads);
    Queue::assertPushed(ResumeSheetsAfterDriveDeliveryJob::class, fn ($job) =>
        $job->driveDeliveryId === $drive->id && $job->afterCommit === true);
    $handoff = Queue::pushed(ResumeSheetsAfterDriveDeliveryJob::class)->sole();
    $handoff->handle(app(SheetsDeliveryResumer::class));
    $handoff->handle(app(SheetsDeliveryResumer::class));
    app(DriveDeliveryReporter::class)->record($drive->fresh());
    Queue::assertPushed(ResumeSheetsAfterDriveDeliveryJob::class, 1);
    Queue::assertPushed(DeliverSheetsItemRowsJob::class, 1);
    expect($delivery->fresh()->state)->toBe('pending')
        ->and(app(SheetsDeliveryResumer::class)->resumeSelfHealing())->toBe(0);
    $fixture->deliver($delivery->fresh());
    $fixture->deliver($delivery->fresh());
    $cell = sheetsInvoiceCell($fixture);
    expect($fixture->client->rows)->toHaveCount($rows)
        ->and($fixture->client->appendCount())->toBe(1)
        ->and($delivery->fresh()->state)->toBe('succeeded')
        ->and($cell['textFormatRuns'][0]['format']['link']['uri'])->toBe($drive->files()->first()->file_link)
        ->and($cell)->not->toHaveKey('userEnteredValue.formulaValue')
        ->and($delivery->fresh()->payload)->toBeNull()
        ->and($delivery->fresh()->attachment_projection)->toBeNull()
        ->and($delivery->submission->data['invoice'])->toBe($answers['invoice'])
        ->and(count($this->driveRemote->uploads))->toBe($uploads)->toBe(1);
})->with([['submission', 1], ['items', 3]]);

it('does not wake historical failures or another frozen Drive dependency', function (string $change) {
    [$fixture, $source] = sheetsDriveFixture($this);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    $fixture->deliver($delivery);
    sheetsDriveVerify($drive);
    $delivery->refresh();
    $other = $fixture->form->submissions()->create(['status' => 'completed', 'data' => []]);
    $payload = $delivery->payload;
    match ($change) {
        'delivery' => $payload['attachments']['delivery_id'] = $drive->id + 1,
        'integration' => $payload['attachments']['integration_id'] = $source->id + 1,
        'source_hash', 'account_hash' => $payload['attachments'][$change] = str_repeat('a', 64),
        'oauth_id' => $payload['attachments']['oauth_id'] = 'changed-oauth-id',
        default => null,
    };
    $delivery->update(['payload' => $payload]);
    match ($change) {
        'blocked' => $delivery->update(['error_code' => 'sheets_drive_files_unavailable']),
        'failed_safe', 'uncertain', 'processing', 'succeeded', 'pending', 'cancelled', 'skipped' =>
            $delivery->update(['state' => $change]),
        'permanent' => $delivery->update(['error_code' => 'authorization_lost']),
        'cleared' => $delivery->update(['payload' => null]),
        'attempts' => $delivery->update(['attempts' => SheetsDeliveryResumer::MAX_AUTO_ATTEMPTS]),
        'submission' => $delivery->update(['form_submission_id' => $other->id]),
        'submission_removed' => $delivery->submission->delete(),
        'submission_incomplete' => DB::table('form_submissions')->where('id', $delivery->submission->id)->update(['status' => 'partial']),
        'workspace' => $delivery->update(['workspace_id' => $this->createUserWorkspace($fixture->user)->id]),
        // Seed legacy drift; current model writes explicitly reject reparenting.
        'form' => DB::table('form_integrations')->where('id', $fixture->integration->id)->update([
            'form_id' => $this->createForm($fixture->user, $fixture->form->workspace)->id,
        ]),
        'form_workspace' => $fixture->form->update(['workspace_id' => $this->createUserWorkspace($fixture->user)->id]),
        default => null,
    };
    $before = $delivery->fresh()->getAttributes();

    (new ResumeSheetsAfterDriveDeliveryJob($drive->id))->handle(app(SheetsDeliveryResumer::class));

    expect($delivery->fresh()->getAttributes())->toBe($before)
        ->and($fixture->client->batches)->toBe([]);
    Queue::assertNotPushed(DeliverSheetsItemRowsJob::class);
})->with([
    'delivery', 'integration', 'source_hash', 'account_hash', 'oauth_id',
    'blocked', 'permanent', 'failed_safe', 'uncertain', 'processing', 'succeeded', 'pending', 'cancelled', 'skipped',
    'cleared', 'attempts', 'submission', 'submission_removed', 'submission_incomplete', 'workspace', 'form', 'form_workspace',
]);

it('wakes each exact linked Sheets connection without replaying another response', function () {
    [$fixture] = sheetsDriveFixture($this);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    $fixture->deliver($delivery);
    $otherConnection = $fixture->integration->replicate();
    $otherConnection->save();
    $linked = $delivery->fresh()->replicate();
    $linked->form_integration_id = $otherConnection->id;
    $linked->save();
    [$unrelated] = sheetsDriveRegister($fixture, ['other.pdf']);
    $fixture->deliver($unrelated);
    sheetsDriveVerify($drive);

    expect(app(SheetsDeliveryResumer::class)->resumeForDriveDelivery($drive->id))->toBe(2)
        ->and($linked->fresh()->state)->toBe('pending')
        ->and($delivery->fresh()->state)->toBe('pending')
        ->and($unrelated->fresh()->state)->toBe('blocked');
    Queue::assertPushed(DeliverSheetsItemRowsJob::class, 2);
});

it('leaves Sheets waits parked behind paused, removed or fenced connections and disabled gates', function (string $gate) {
    [$fixture] = sheetsDriveFixture($this);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    $fixture->deliver($delivery);
    sheetsDriveVerify($drive);
    match ($gate) {
        'paused' => $fixture->integration->update(['status' => 'inactive']),
        'removed' => $fixture->integration->delete(),
        'form_removed' => $fixture->form->delete(),
        'fenced' => $fixture->integration->update(['data' => array_merge((array) $fixture->integration->data, [
            'column_migration_state' => 'sending',
        ])]),
        'suspended' => config(['formy.sheets_item_rows.delivery_suspended' => true]),
        default => config([$gate => false]),
    };

    expect(app(SheetsDeliveryResumer::class)->resumeForDriveDelivery($drive->id))->toBe(0)
        ->and($delivery->fresh()->state)->toBe('blocked')
        ->and($delivery->fresh()->error_code)->toBe(SheetsAttachmentProjection::WAITING)
        ->and($fixture->client->batches)->toBe([]);
    Queue::assertNotPushed(DeliverSheetsItemRowsJob::class);
})->with([
    'paused', 'removed', 'form_removed', 'fenced', 'suspended',
    'sheets.drive_links_enabled', 'sheets.receipts_enabled', 'sheets.compatible_workers',
    'google_drive.enabled', 'google_drive.delivery_receipts_enabled',
]);

it('surfaces a settled Drive failure without a Sheets claim, write or repeat wake-up', function (string $state) {
    [$fixture] = sheetsDriveFixture($this);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    $fixture->deliver($delivery);
    $drive->update(['state' => $state, 'error_code' => 'synthetic-terminal-failure', 'next_attempt_at' => null]);
    app(DriveDeliveryReporter::class)->record($drive);
    $handoff = Queue::pushed(ResumeSheetsAfterDriveDeliveryJob::class)->sole();
    $handoff->handle(app(SheetsDeliveryResumer::class));
    $fixture->deliver($delivery->fresh());
    $handoff->handle(app(SheetsDeliveryResumer::class));

    expect($delivery->fresh()->error_code)->toBe('sheets_drive_files_unavailable')
        ->and($delivery->fresh()->state)->toBe('blocked')
        ->and($delivery->fresh()->attempts)->toBe(0)
        ->and($delivery->fresh()->receipt_id)->toBeNull()
        ->and($fixture->client->batches)->toBe([])
        ->and($drive->fresh()->state)->toBe($state)
        ->and($this->driveRemote->uploads)->toBe([]);
    Queue::assertPushed(DeliverSheetsItemRowsJob::class, 1);
    Http::assertNothingSent();
})->with(['failed', 'partial', 'missing_files', 'blocked', 'uncertain', 'cancelled', 'skipped']);

it('does not hand off while Drive is still waiting or has a scheduled uncertain retry', function (string $state) {
    [$fixture] = sheetsDriveFixture($this);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    $fixture->deliver($delivery);
    $drive->update(['state' => $state, 'next_attempt_at' => now()->addMinute()]);
    app(DriveDeliveryReporter::class)->record($drive);

    expect(app(SheetsDeliveryResumer::class)->resumeForDriveDelivery($drive->id))->toBe(0)
        ->and($delivery->fresh()->error_code)->toBe(SheetsAttachmentProjection::WAITING);
    Queue::assertNotPushed(ResumeSheetsAfterDriveDeliveryJob::class);
    Queue::assertNotPushed(DeliverSheetsItemRowsJob::class);
})->with(['pending', 'processing', 'uncertain']);

it('rechecks changed Drive access around the handoff without redirecting or sending', function (string $change, string $reason, string $timing) {
    [$fixture, $source] = sheetsDriveFixture($this);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    $fixture->deliver($delivery);
    sheetsDriveVerify($drive);
    if ($timing === 'after') {
        expect(app(SheetsDeliveryResumer::class)->resumeForDriveDelivery($drive->id))->toBe(1);
    }
    match ($change) {
        'paused' => $source->update(['status' => 'inactive']),
        'removed' => $source->delete(),
        'account' => DB::table('oauth_providers')->where('id', $source->oauth_id)->update(['provider_user_id' => 'different-account']),
    };
    if ($timing === 'before') {
        expect(app(SheetsDeliveryResumer::class)->resumeForDriveDelivery($drive->id))->toBe(1);
    }
    $fixture->deliver($delivery->fresh());

    expect($delivery->fresh()->error_code)->toBe($reason)
        ->and($delivery->fresh()->state)->toBe('blocked')
        ->and($delivery->fresh()->attempts)->toBe(0)
        ->and($delivery->fresh()->attachment_projection)->toBeNull()
        ->and($fixture->client->batches)->toBe([])
        ->and(app(SheetsDeliveryResumer::class)->resumeForDriveDelivery($drive->id))->toBe(0);
})->with([
    ['paused', 'sheets_drive_source_unavailable'],
    ['removed', 'sheets_drive_source_unavailable'],
    ['account', 'sheets_drive_account_changed'],
])->with(['before', 'after']);

it('preserves one-shot receipt fences during the Drive handoff', function (string $state, bool $sent) {
    [$fixture] = sheetsDriveFixture($this);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    $fixture->deliver($delivery);
    sheetsDriveVerify($drive);
    $receipt = SheetsProtocol::reserve($fixture->integration, 'delivery', $delivery->layout_generation, $delivery->id);
    $receipt->update(['state' => $state, 'sent_at' => $sent ? now() : null]);
    $delivery->update(['receipt_id' => $receipt->id]);

    expect(app(SheetsDeliveryResumer::class)->resumeForDriveDelivery($drive->id))->toBe(0)
        ->and($delivery->fresh()->state)->toBe('blocked')
        ->and($receipt->fresh()->state)->toBe($state)
        ->and($fixture->client->appendCount())->toBe(0);
    Queue::assertNotPushed(DeliverSheetsItemRowsJob::class);
})->with([['sending', true], ['committed', true], ['cleaned', true], ['reserved', true]]);

it('rechecks the waiting cause after candidate selection when a competing worker moves it on', function (string $winner) {
    [$fixture] = sheetsDriveFixture($this);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    $fixture->deliver($delivery);
    sheetsDriveVerify($drive);
    Event::listen('eloquent.retrieved: ' . SheetsSubmissionDelivery::class, function ($candidate) use ($delivery, $winner) {
        if ($candidate->id !== $delivery->id || array_key_exists('state', $candidate->getAttributes())) {
            return;
        }
        if ($winner === 'sweep') {
            expect(app(SheetsDeliveryResumer::class)->resumeSelfHealing())->toBe(1);
        } else {
            SheetsSubmissionDelivery::whereKey($delivery->id)->update([
                'state' => $winner, 'error_code' => 'authorization_lost',
            ]);
        }
    });

    expect(app(SheetsDeliveryResumer::class)->resumeForDriveDelivery($drive->id))->toBe(0);
    if ($winner === 'sweep') {
        Queue::assertPushed(DeliverSheetsItemRowsJob::class, 1);
        $fixture->deliver($delivery->fresh());
        $fixture->deliver($delivery->fresh());
        expect($fixture->client->appendCount())->toBe(1);
    } else {
        Queue::assertNotPushed(DeliverSheetsItemRowsJob::class);
        expect($delivery->fresh()->state)->toBe($winner)
            ->and($delivery->fresh()->error_code)->toBe('authorization_lost');
    }
})->with(['sweep', 'blocked', 'failed_safe', 'uncertain']);

it('defers the Drive handoff until commit and discards a rolled-back terminal report', function () {
    [$fixture] = sheetsDriveFixture($this);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    $fixture->deliver($delivery);
    sheetsDriveVerify($drive);
    $drive->refresh()->update(['state' => 'pending', 'event_fingerprint' => null]);
    config(['queue.default' => 'sync']);
    Queue::fake([DeliverSheetsItemRowsJob::class]);

    DB::beginTransaction();
    app(DriveDeliveryProcessor::class)->advance($drive->id);
    expect($drive->fresh()->state)->toBe('succeeded')
        ->and($delivery->fresh()->state)->toBe('blocked');
    Queue::assertNotPushed(DeliverSheetsItemRowsJob::class);
    DB::rollBack();
    expect($drive->fresh()->event_fingerprint)->toBeNull()
        ->and($drive->fresh()->state)->toBe('pending')
        ->and($delivery->fresh()->state)->toBe('blocked');
    Queue::assertNotPushed(DeliverSheetsItemRowsJob::class);

    DB::beginTransaction();
    app(DriveDeliveryProcessor::class)->advance($drive->id);
    expect($delivery->fresh()->state)->toBe('blocked');
    DB::commit();

    expect($drive->fresh()->event_fingerprint)->not->toBeNull()
        ->and($drive->fresh()->state)->toBe('succeeded')
        ->and($delivery->fresh()->state)->toBe('pending');
    Queue::assertPushed(DeliverSheetsItemRowsJob::class, 1);
});

it('dispatches the Sheets sender only after the requeue commits', function () {
    [$fixture] = sheetsDriveFixture($this);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    $fixture->deliver($delivery);
    sheetsDriveVerify($drive);
    config(['queue.default' => 'sync']);
    Queue::fake()->except([DeliverSheetsItemRowsJob::class]);

    DB::beginTransaction();
    expect(app(SheetsDeliveryResumer::class)->resumeForDriveDelivery($drive->id))->toBe(1)
        ->and($delivery->fresh()->state)->toBe('pending')
        ->and($fixture->client->appendCount())->toBe(0);
    DB::rollBack();
    expect($delivery->fresh()->state)->toBe('blocked')
        ->and($fixture->client->appendCount())->toBe(0);

    DB::beginTransaction();
    expect(app(SheetsDeliveryResumer::class)->resumeForDriveDelivery($drive->id))->toBe(1)
        ->and($fixture->client->appendCount())->toBe(0);
    DB::commit();
    expect($delivery->fresh()->state)->toBe('succeeded')
        ->and($fixture->client->appendCount())->toBe(1);
});

it('keeps the periodic sweep as a fallback when the terminal handoff runs before Sheets parks', function () {
    [$fixture] = sheetsDriveFixture($this);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    sheetsDriveVerify($drive);
    expect(app(SheetsDeliveryResumer::class)->resumeForDriveDelivery($drive->id))->toBe(0);
    $delivery->update(['state' => 'blocked', 'error_code' => SheetsAttachmentProjection::WAITING]);

    expect(app(SheetsDeliveryResumer::class)->resumeSelfHealing())->toBe(1);
    $fixture->deliver($delivery->fresh());
    expect($delivery->fresh()->state)->toBe('succeeded')
        ->and($fixture->client->appendCount())->toBe(1);
});

it('preserves mixed external URLs, repeated references and individually linked attachments', function (string $mode) {
    [$fixture] = sheetsDriveFixture($this, $mode);
    [$delivery, $drive] = sheetsDriveRegister($fixture, ['two.pdf', 'https://external.test/file.pdf', 'one.pdf', 'two.pdf']);
    sheetsDriveVerify($drive);
    $files = $drive->files()->get();
    $fixture->deliver($delivery);
    $cell = sheetsInvoiceCell($fixture);
    expect($cell['userEnteredValue']['stringValue'])->toBe(implode("\n", [
        $files[0]->file_link, 'https://external.test/file.pdf', $files[1]->file_link, $files[0]->file_link,
    ]))->and(collect($cell['textFormatRuns'])->filter(fn ($run) => data_get($run, 'format.link') !== null))->toHaveCount(4)
        ->and($this->driveRemote->uploads)->toHaveCount(2);
})->with(['submission', 'items']);

it('uses only verified containing folders and deduplicates only those folder links', function (string $mode) {
    [$fixture] = sheetsDriveFixture($this, $mode);
    $fixture->integration->update(['data' => array_merge((array) $fixture->integration->data, ['attachment_link_mode' => 'drive_folder'])]);
    [$delivery, $drive] = sheetsDriveRegister($fixture, ['one.pdf', 'https://external.test/not-copied', 'two.pdf']);
    sheetsDriveVerify($drive);
    $originalFolder = $drive->files()->first()->folder_link;
    $drive->formIntegration->update(['data' => ['root_folder_name' => 'Changed future root', 'root_folder_id' => 'not-the-receipt']]);
    $fixture->deliver($delivery);
    expect(sheetsInvoiceCell($fixture)['userEnteredValue']['stringValue'])
        ->toBe($originalFolder . "\nhttps://external.test/not-copied")
        ->not->toContain('not-the-receipt');
})->with(['submission', 'items']);

it('does not wait for empty optional uploads or claim external URLs as Drive copies', function (string $mode) {
    [$fixture, $source] = sheetsDriveFixture($this, $mode);
    [$delivery, $drive] = sheetsDriveRegister($fixture, [], [
        'upload_url' => ['https://external.test/a.pdf'], 'signature' => 'data:image/png;base64,AAAA',
    ]);
    $source->update(['status' => 'inactive']);
    $fixture->deliver($delivery);
    expect($drive->state)->toBe('no_files')
        ->and($delivery->fresh()->state)->toBe('succeeded')
        ->and(sheetsInvoiceCell($fixture)['userEnteredValue']['stringValue'])->toBe('')
        ->and($this->driveRemote->uploads)->toBe([]);
    Http::assertNothingSent();
})->with(['submission', 'items']);

it('never writes partial or unavailable outcomes and never falls back to Formy URLs', function (string $state) {
    [$fixture] = sheetsDriveFixture($this);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    $drive->update(['state' => $state, 'error_code' => 'synthetic-unavailable']);
    $fixture->deliver($delivery);
    expect($delivery->fresh()->error_code)->toBe('sheets_drive_files_unavailable')
        ->and($delivery->fresh()->attempts)->toBe(0)
        ->and($delivery->fresh()->payload['answers']['invoice'])->toBe(['one.pdf'])
        ->and($delivery->fresh()->attachment_projection)->toBeNull()
        ->and($fixture->client->batches)->toBe([])
        ->and($this->driveRemote->uploads)->toBe([]);
})->with(['skipped', 'missing_files', 'partial', 'failed', 'blocked', 'uncertain']);

it('pins the original Drive delivery instead of selecting a later edited response', function () {
    [$fixture, $source] = sheetsDriveFixture($this);
    [$delivery, $drive, $answers] = sheetsDriveRegister($fixture);
    $changed = array_merge($answers, ['invoice' => ['edited.pdf']]);
    $ids = app(DriveDeliveryRegistrar::class)->register($fixture->form, $changed, $delivery->form_submission_id, true, false);
    sheetsDriveVerify(DriveSubmissionDelivery::findOrFail($ids[$source->id]));
    $fixture->deliver($delivery);
    expect($delivery->fresh()->error_code)->toBe(SheetsAttachmentProjection::WAITING)
        ->and($delivery->fresh()->payload['attachments']['delivery_id'])->toBe($drive->id)
        ->and($fixture->client->batches)->toBe([]);
});

it('freezes a correct projection once across a pre-claim crash and later policy/schema edits', function () {
    [$fixture] = sheetsDriveFixture($this, 'submission');
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    sheetsDriveVerify($drive);
    expect(app(SheetsAttachmentProjection::class)->prepare($delivery))->toBeTrue();
    $prepared = $delivery->fresh()->attachment_projection;
    $fixture->integration->update(['data' => array_merge((array) $fixture->integration->data, ['attachment_link_mode' => 'formy'])]);
    $fixture->form->update(['properties' => [['id' => 'other', 'type' => 'text', 'name' => 'Changed schema']]]);
    expect(app(SheetsAttachmentProjection::class)->prepare($delivery->fresh()))->toBeTrue()
        ->and($delivery->fresh()->attachment_projection)->toBe($prepared);
    $fixture->deliver($delivery->fresh());
    expect($delivery->fresh()->state)->toBe('succeeded')
        ->and(sheetsInvoiceCell($fixture)['userEnteredValue']['stringValue'])->toBe($drive->files()->first()->file_link);
});

it('holds prepared work when any compatibility gate is disabled, then safely resumes', function (string $flag) {
    [$fixture] = sheetsDriveFixture($this, 'submission');
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    sheetsDriveVerify($drive);
    expect(app(SheetsAttachmentProjection::class)->prepare($delivery))->toBeTrue();
    config([$flag => false]);
    $fixture->deliver($delivery);
    expect($delivery->fresh()->error_code)->toBe(SheetsAttachmentProjection::DISABLED)
        ->and($fixture->client->batches)->toBe([])
        ->and(app(SheetsDeliveryResumer::class)->resumeSelfHealing())->toBe(0);
    config([$flag => true]);
    expect(app(SheetsDeliveryResumer::class)->resumeSelfHealing())->toBe(1);
    $fixture->deliver($delivery->fresh());
    expect($delivery->fresh()->state)->toBe('succeeded')->and($fixture->client->appendCount())->toBe(1);
})->with(['sheets.drive_links_enabled', 'sheets.receipts_enabled', 'sheets.compatible_workers', 'google_drive.enabled', 'google_drive.delivery_receipts_enabled']);

it('captures the exact future Drive dependency even if receipt collection is switched off after adoption', function (string $flag) {
    [$fixture] = sheetsDriveFixture($this, 'submission');
    config([$flag => false]);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    expect($delivery->payload['attachments']['delivery_id'])->toBe($drive->id)
        ->and($drive->payload['answers']['invoice'])->toBe(['one.pdf']);
    $fixture->deliver($delivery);
    expect($delivery->fresh()->error_code)->toBe(SheetsAttachmentProjection::DISABLED)
        ->and($fixture->client->batches)->toBe([]);
    config([$flag => true]);
    sheetsDriveVerify($drive);
    expect(app(SheetsDeliveryResumer::class)->resumeSelfHealing())->toBe(1);
    $fixture->deliver($delivery->fresh());
    expect($delivery->fresh()->state)->toBe('succeeded')
        ->and($fixture->client->appendCount())->toBe(1)
        ->and($this->driveRemote->uploads)->toHaveCount(1);
})->with(['google_drive.enabled', 'google_drive.delivery_receipts_enabled']);

it('checks the gate again after preparation and before consuming a send permission', function () {
    [$fixture] = sheetsDriveFixture($this);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    sheetsDriveVerify($drive);
    $fixture->client->onSnapshot = function ($grid, $count) {
        if ($count === 2) {
            config(['sheets.drive_links_enabled' => false]);
        }
    };
    $fixture->deliver($delivery);
    expect($delivery->fresh()->state)->toBe('blocked')
        ->and($delivery->fresh()->error_code)->toBe(SheetsAttachmentProjection::DISABLED)
        ->and($fixture->client->batches)->toBe([]);
});

it('confirms an ambiguous append read-only after projection purge without uploading or appending again', function () {
    [$fixture] = sheetsDriveFixture($this);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    sheetsDriveVerify($drive);
    $fixture->client->afterCommitFailure = new RuntimeException('Synthetic lost Sheets acknowledgement');
    $fixture->deliver($delivery);
    expect($delivery->fresh()->state)->toBe('uncertain')
        ->and($delivery->fresh()->attachment_projection)->toBeNull()
        ->and($delivery->fresh()->requeue())->toBeFalse()
        ->and(app(SheetsReceiptReconciler::class)->recheck($delivery->fresh()))->toBeTrue()
        ->and($fixture->client->appendCount())->toBe(1)
        ->and($this->driveRemote->uploads)->toHaveCount(1);
});

it('purges link projection data when a read-only checker confirms before the sender returns', function () {
    [$fixture] = sheetsDriveFixture($this);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    sheetsDriveVerify($drive);
    $fixture->client->afterCommit = function () use ($delivery) {
        expect(app(SheetsReceiptReconciler::class)->recheck($delivery->fresh()))->toBeTrue()
            ->and($delivery->fresh()->payload)->toBeNull()
            ->and($delivery->fresh()->attachment_projection)->toBeNull();
    };
    $fixture->deliver($delivery);
    expect($delivery->fresh()->state)->toBe('succeeded')->and($fixture->client->appendCount())->toBe(1);
});

it('surfaces a Drive failure that arrives after Sheets started waiting without repeatedly queueing it', function () {
    [$fixture] = sheetsDriveFixture($this, 'submission');
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    $fixture->deliver($delivery);
    expect($delivery->fresh()->error_code)->toBe(SheetsAttachmentProjection::WAITING);
    $drive->update(['state' => 'blocked', 'error_code' => 'source_missing']);
    expect(app(SheetsDeliveryResumer::class)->resumeSelfHealing())->toBe(1);
    $fixture->deliver($delivery->fresh());
    expect($delivery->fresh()->error_code)->toBe('sheets_drive_files_unavailable')
        ->and(app(SheetsDeliveryResumer::class)->resumeSelfHealing())->toBe(0)
        ->and($fixture->client->batches)->toBe([]);
    $drive->update(['state' => 'pending', 'error_code' => null]);
    expect(app(SheetsDeliveryResumer::class)->resumeSelfHealing())->toBe(1);
    $fixture->deliver($delivery->fresh());
    expect($delivery->fresh()->error_code)->toBe(SheetsAttachmentProjection::WAITING)
        ->and(app(SheetsDeliveryResumer::class)->resumeSelfHealing())->toBe(0);
    sheetsDriveVerify($drive);
    expect(app(SheetsDeliveryResumer::class)->resumeSelfHealing())->toBe(1);
    $fixture->deliver($delivery->fresh());
    expect($delivery->fresh()->state)->toBe('succeeded')
        ->and($fixture->client->appendCount())->toBe(1);
});

it('does not purge a frozen projection after another worker has resumed the same delivery', function () {
    [$fixture] = sheetsDriveFixture($this, 'submission');
    [$delivery] = sheetsDriveRegister($fixture);
    $delivery->update(['state' => 'blocked', 'error_code' => 'sheets_drive_files_unavailable']);
    SheetsSubmissionDelivery::whereKey($delivery->id)->update(['updated_at' => now()->subDays(30)]);
    $stale = $delivery->fresh();
    $delivery->update(['state' => 'processing', 'claim_token' => 'another-claim']);
    expect($stale->clearStalePayload(now()->subDays(14)))->toBeFalse()
        ->and($delivery->fresh()->payload)->not->toBeNull();
    $delivery->update(['state' => 'blocked', 'error_code' => 'sheets_drive_files_unavailable']);
    SheetsSubmissionDelivery::whereKey($delivery->id)->update(['updated_at' => now()->subDays(30)]);
    expect($delivery->fresh()->clearStalePayload(now()->subDays(14)))->toBeTrue()
        ->and($delivery->fresh()->payload)->toBeNull();
});

it('continues to deliver links with removed tracking columns and preserved manual columns', function () {
    [$fixture] = sheetsDriveFixture($this, 'items', true);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    sheetsDriveVerify($drive);
    $fixture->deliver($delivery);
    expect($delivery->fresh()->state)->toBe('succeeded')
        ->and($fixture->integration->fresh()->data->technical_columns_removed)->toBeTrue()
        ->and($fixture->client->headers)->toContain('הערה ידנית')->not->toContain('מזהה תגובה', 'מספר פריט')
        ->and($fixture->client->rows)->toHaveCount(3);
});

it('preserves the attachment envelope when removing retained tracking columns', function () {
    [$fixture] = sheetsDriveFixture($this);
    $ownership = json_decode(json_encode($fixture->integration->data->column_ownership), true);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    $removal = app(SheetsColumnRemoval::class);
    $confirmation = $removal->preflight($fixture->integration)['confirmation'];
    $migration = $removal->remove($fixture->integration, $fixture->user->id, $confirmation);
    expect($migration->state)->toBe('completed')
        ->and($delivery->fresh()->payload['version'])->toBe(3)
        ->and($delivery->fresh()->payload['attachments']['delivery_id'])->toBe($drive->id)
        ->and($migration->plan['created_columns'])->toBe([])
        ->and($fixture->integration->fresh()->data->column_ownership->invoice->reservation_id)->toBe($ownership['invoice']['reservation_id'])
        ->and(SheetsMetadataReservation::find($ownership['formy-response-ref']['reservation_id'])->state)->toBe('retired');
    sheetsDriveVerify($drive);
    $fixture->deliver($delivery->fresh());
    expect($delivery->fresh()->state)->toBe('succeeded');
});

it('removes tracking columns by permanent identity after a manual rename and reorder', function () {
    [$fixture] = sheetsDriveFixture($this);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    $count = count($fixture->client->headers);
    $columns = json_decode(json_encode($fixture->integration->data->columns), true);
    $columnIds = array_column($columns, 'id');
    $technicalIds = [SpreadsheetManager::RESPONSE_REF_COLUMN, SpreadsheetManager::ITEM_NUMBER_COLUMN];
    expect($fixture->client->columnCount)->toBe($count)
        ->and(array_column($columns, 'name'))->toBe($fixture->client->headers)
        ->and($columnIds[0])->toBe(SpreadsheetManager::SUBMITTED_AT_COLUMN);
    $removal = app(SheetsColumnRemoval::class);
    $expectedIndexes = array_map(
        function (string $id) use ($columnIds, $count): int {
            $index = array_search($id, $columnIds, true);
            expect($index)->toBeInt();

            return $count - 1 - $index;
        },
        $technicalIds
    );
    $fixture->client->headers = array_reverse($fixture->client->headers);
    foreach ($fixture->client->metadata as &$metadata) {
        if (isset($metadata['location']['dimensionRange'])) {
            $range = &$metadata['location']['dimensionRange'];
            $range['startIndex'] = $count - 1 - $range['startIndex'];
            $range['endIndex'] = $range['startIndex'] + 1;
        }
    }
    unset($range, $metadata);
    $invoiceOwner = SheetsMetadataReservation::findOrFail($fixture->integration->data->column_ownership->invoice->reservation_id);
    $invoiceIndex = $fixture->client->metadata[$invoiceOwner->metadata_id]['location']['dimensionRange']['startIndex'];
    $fixture->client->headers[$invoiceIndex] = 'קבצים — כותרת ידנית';
    $expectedHeaders = array_values(array_diff_key($fixture->client->headers, array_flip($expectedIndexes)));
    $expectedColumnIds = array_values(array_diff_key(array_reverse($columnIds), array_flip($expectedIndexes)));
    $preflight = $removal->preflight($fixture->integration);
    expect(array_column($preflight['technical'], 'id'))->toBe($technicalIds)
        ->and(array_column($preflight['technical'], 'index'))->toBe($expectedIndexes);
    $migration = $removal->remove($fixture->integration, $fixture->user->id, $preflight['confirmation']);
    $remainingColumns = json_decode(json_encode($fixture->integration->fresh()->data->columns), true);
    expect($migration->state)->toBe('completed')
        ->and($migration->plan['created_columns'])->toBe([])
        ->and($fixture->client->columnCount)->toBe($count - count($technicalIds))
        ->and($fixture->client->headers)->toBe($expectedHeaders)
        ->and(array_column($remainingColumns, 'id'))->toBe($expectedColumnIds)
        ->and(array_column($remainingColumns, 'id'))->toContain(SpreadsheetManager::SUBMITTED_AT_COLUMN)
        ->and($fixture->client->headers)->toContain('קבצים — כותרת ידנית', 'הערה ידנית');
    sheetsDriveVerify($drive);
    $fixture->deliver($delivery->fresh());
    expect($delivery->fresh()->state)->toBe('succeeded')
        ->and(sheetsInvoiceCell($fixture)['userEnteredValue']['stringValue'])->toContain('https://drive.google.com/')
        ->and($fixture->client->headers)->toContain('קבצים — כותרת ידנית');
});

it('preserves a retired attachment column and its waiting frozen response through removal', function () {
    [$fixture] = sheetsDriveFixture($this);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    $columns = json_decode(json_encode($fixture->integration->data->columns), true);
    foreach ($columns as &$column) {
        if (($column['id'] ?? null) === 'invoice') {
            $column['id'] = null;
            $column['retired_id'] = 'invoice';
        }
    }
    unset($column);
    $fixture->integration->update(['data' => array_merge((array) $fixture->integration->data, ['columns' => $columns])]);
    $fixture->form->update(['properties' => array_values(array_filter(
        $fixture->form->properties,
        fn ($field) => $field['id'] !== 'invoice'
    ))]);
    $ownerId = $fixture->integration->data->column_ownership->invoice->reservation_id;
    $removal = app(SheetsColumnRemoval::class);
    $confirmation = $removal->preflight($fixture->integration)['confirmation'];
    expect($removal->remove($fixture->integration, $fixture->user->id, $confirmation)->state)->toBe('completed')
        ->and($fixture->integration->fresh()->data->column_ownership->invoice->reservation_id)->toBe($ownerId);
    sheetsDriveVerify($drive);
    $fixture->deliver($delivery->fresh());
    expect($delivery->fresh()->state)->toBe('succeeded')
        ->and(sheetsInvoiceCell($fixture)['userEnteredValue']['stringValue'])->toContain('https://drive.google.com/');
});

it('never uses matching titles to remove columns whose permanent ownership is missing', function () {
    [$fixture] = sheetsDriveFixture($this);
    $owner = SheetsMetadataReservation::findOrFail($fixture->integration->data->column_ownership->invoice->reservation_id);
    unset($fixture->client->metadata[$owner->metadata_id]);
    expect(fn () => app(SheetsColumnRemoval::class)->preflight($fixture->integration))
        ->toThrow(SheetsPreparationFailed::class, 'An owned column no longer matches');
    expect($fixture->client->batches)->toBe([]);
});

it('does not downgrade an already durable connection when column removal is cancelled', function () {
    [$fixture] = sheetsDriveFixture($this);
    [$delivery] = sheetsDriveRegister($fixture);
    $delivery->update(['state' => 'uncertain']);
    $removal = app(SheetsColumnRemoval::class);
    $confirmation = $removal->preflight($fixture->integration)['confirmation'];
    $migration = $removal->remove($fixture->integration, $fixture->user->id, $confirmation);
    expect($migration->state)->toBe('deferred');
    $removal->cancel($fixture->integration);
    expect($fixture->integration->fresh()->getRawOriginal('integration_id'))->toBe('google_sheets_v2')
        ->and($fixture->integration->fresh()->data->delivery_protocol)->toBe(2)
        ->and($delivery->fresh()->payload['version'])->toBe(3);
});

it('rejects mismatched file identities or source positions even when Drive reports ready', function (string $kind) {
    [$fixture] = sheetsDriveFixture($this);
    [$delivery, $drive] = sheetsDriveRegister($fixture, ['one.pdf', 'two.pdf']);
    sheetsDriveVerify($drive);
    $manifest = $drive->fresh()->manifest;
    if ($kind === 'positions') {
        $manifest[0]['source_indexes'] = [1, 0];
    } else {
        $manifest[0]['file_keys'] = array_reverse($manifest[0]['file_keys']);
    }
    $drive->update(['manifest' => $manifest]);
    $fixture->deliver($delivery);
    expect($delivery->fresh()->error_code)->toBe('sheets_drive_receipt_mismatch')
        ->and($fixture->client->batches)->toBe([]);
})->with(['positions', 'identity']);

it('never substitutes a foreign receipt or another Google account', function (string $change) {
    [$fixture, $source] = sheetsDriveFixture($this);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    sheetsDriveVerify($drive);
    if ($change === 'account') {
        $provider = \App\Models\OAuthProvider::factory()->for($fixture->user)->create(['refresh_token' => '']);
        $source->update(['oauth_id' => $provider->id]);
    } elseif ($change === 'receipt') {
        $drive->update(['source_hash' => str_repeat('a', 64)]);
    } else {
        $source->update(['status' => 'inactive']);
    }
    $fixture->deliver($delivery);
    expect($delivery->fresh()->state)->toBe('blocked')
        ->and($fixture->client->batches)->toBe([])
        ->and($delivery->fresh()->attachment_projection)->toBeNull()
        ->and($this->driveRemote->uploads)->toHaveCount(1);
})->with(['account', 'receipt', 'inactive']);

it('uses verified receipts after Drive answer payload retention has elapsed', function () {
    [$fixture] = sheetsDriveFixture($this, 'submission');
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    sheetsDriveVerify($drive);
    $drive->update(['payload' => null, 'payload_cleared_at' => now()]);
    $fixture->deliver($delivery);
    expect($delivery->fresh()->state)->toBe('succeeded')
        ->and(sheetsInvoiceCell($fixture)['userEnteredValue']['stringValue'])->toBe($drive->files()->first()->file_link);
});

it('leaves numeric and unsupplied cells aligned while repeating the same verified copy', function () {
    [$fixture] = sheetsDriveFixture($this);
    [$delivery, $drive] = sheetsDriveRegister($fixture);
    sheetsDriveVerify($drive);
    $fixture->deliver($delivery);
    $columns = json_decode(json_encode($fixture->integration->fresh()->data->columns), true);
    $ids = array_column($columns, 'id');
    foreach ($fixture->client->rows as $row) {
        expect($row[array_search('total', $ids, true)])->toBe(300)
            ->and($row[array_search('repeater:lines:report', $ids, true)])->toBe(-100)
            ->and($row[array_search('optional', $ids, true)])->toBe('')
            ->and($row[array_search(null, $ids, true)])->toBeNull();
    }
});

it('keeps ordinary adopted connections durable after the owner returns future links to Formy', function () {
    [$fixture] = sheetsDriveFixture($this, 'submission');
    $fixture->integration->update(app(SheetsAttachmentLinks::class)->protectSave($fixture->form, [
        'integration_id' => 'google_sheets', 'data' => array_merge((array) $fixture->integration->data, ['attachment_link_mode' => 'formy']),
    ], $fixture->integration));
    $delivery = $fixture->delivery();
    $fixture->deliver($delivery);
    expect($delivery->fresh()->state)->toBe('succeeded')
        ->and($fixture->client->rows)->toHaveCount(1)
        ->and($this->driveRemote->uploads)->toBe([]);
});

it('does not allow the generic notification handler to send an owned ordinary response', function () {
    [$fixture] = sheetsDriveFixture($this, 'submission');
    [$delivery, , $answers] = sheetsDriveRegister($fixture);
    (new GoogleSheetsIntegration(
        new FormSubmitted($fixture->form, [...$answers, 'submission_id' => $delivery->form_submission_id]),
        $fixture->integration,
        FormIntegration::getIntegration('google_sheets'),
    ))->handle();
    expect($fixture->client->batches)->toBe([]);
    Http::assertNothingSent();
});

it('uses UTF-16 link offsets and cannot interpret respondent arrays as CellData', function () {
    $cell = SheetsLinkCell::fromParts([
        ['text' => '📄 קובץ', 'uri' => 'https://example.test/first'],
        ['text' => 'שני', 'uri' => 'https://example.test/second'],
    ])->cell();
    expect($cell['textFormatRuns'][1]['startIndex'])->toBe(7)
        ->and($cell['textFormatRuns'][2]['startIndex'])->toBe(8);
    $untrusted = SheetsMetadataClient::cell(['userEnteredValue' => ['formulaValue' => '=1+1']]);
    expect($untrusted)->not->toHaveKey('userEnteredValue.formulaValue')
        ->and($untrusted['userEnteredValue'])->toHaveKey('stringValue');
});
