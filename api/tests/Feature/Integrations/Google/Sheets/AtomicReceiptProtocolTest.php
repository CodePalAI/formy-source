<?php

use App\Integrations\Google\Sheets\SheetsMetadataClient;
use App\Integrations\Google\Sheets\SheetsPreparationFailed;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsMetadataReservation;
use App\Models\Integration\SheetsSubmissionDelivery;
use App\Notifications\Integrations\SheetsDeliveryFailingNotification;
use App\Notifications\Integrations\SheetsRowsUncertainNotification;
use App\Service\Integrations\Sheets\SheetsProtocol;
use App\Service\Integrations\Sheets\SheetsReceiptReconciler;
use App\Service\Integrations\Sheets\SheetsReceiptWriter;
use Google\Service\Exception as GoogleServiceException;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\SheetsGridFake;
use Tests\Helpers\SheetsProtocolFixture;

require_once __DIR__ . '/../../../../Helpers/SheetsProtocolFixture.php';

class SheetsCleanupClientRouter extends SheetsReceiptWriter
{
    public array $requestedIntegrationIds = [];

    public function __construct(private array $clients)
    {
    }

    public function client(FormIntegration $integration): SheetsMetadataClient
    {
        $this->requestedIntegrationIds[] = $integration->id;

        return $this->clients[$integration->id];
    }
}

function sheetsCleanupBacklog(object $test, int $healthyCount = 1): array
{
    $fixture = new SheetsProtocolFixture($test);
    $healthy = $fixture->integration->replicate();
    $healthy->data = array_merge((array) $healthy->data, [
        'spreadsheet_id' => 'synthetic-cleanup-healthy', 'columns' => [], 'column_ownership' => [],
    ]);
    $healthy->save();
    $healthyGrid = new SheetsGridFake([]);
    $receipts = [];
    foreach ([[$fixture->integration, $fixture->client, 26], [$healthy, $healthyGrid, $healthyCount]] as [$integration, $grid, $count]) {
        $group = [];
        for ($index = 0; $index < $count; $index++) {
            $receipt = SheetsProtocol::reserve($integration, 'layout', 2);
            $receipt->update([
                'state' => 'committed', 'sender_token' => 'confirmed-sender-' . $receipt->id,
                'request_hash' => hash('sha256', 'confirmed-request-' . $receipt->id),
                'projection' => ['columns' => [], 'column_ownership' => []],
                'sent_at' => now()->subDays(32), 'confirmed_at' => now()->subDays(31),
                'created_at' => now()->subDays(32), 'updated_at' => now()->subDays(30),
            ]);
            $grid->metadata[$receipt->metadata_id] = $receipt->metadata();
            $group[] = $receipt->id;
        }
        $receipts[] = $group;
    }
    $router = new SheetsCleanupClientRouter([
        $fixture->integration->id => $fixture->client, $healthy->id => $healthyGrid,
    ]);
    app()->instance(SheetsReceiptWriter::class, $router);

    return [$fixture, $healthy, $healthyGrid, $receipts[0], $receipts[1], $router];
}

function sheetsCleanupProof(array $ids): array
{
    return DB::table('sheets_metadata_reservations')->whereIn('id', $ids)->orderBy('id')->get()
        ->map(fn ($row) => Arr::except((array) $row, ['cleanup_checked_at']))->all();
}

beforeEach(function () {
    Queue::fake();
    Notification::fake();
    config(['sheets.receipts_enabled' => true, 'sheets.column_removal_enabled' => true, 'sheets.compatible_workers' => true]);
});

it('atomically appends three typed business rows and one explicit sheet-level receipt', function () {
    $fixture = new SheetsProtocolFixture($this);
    $delivery = $fixture->delivery();
    $fixture->deliver($delivery);
    $receipt = SheetsMetadataReservation::findOrFail($delivery->fresh()->receipt_id);
    $batch = $fixture->client->batches[0];

    expect($fixture->client->rows)->toHaveCount(3)
        ->and($fixture->client->appendCount())->toBe(1)
        ->and($delivery->fresh()->state)->toBe('succeeded')
        ->and($delivery->fresh()->payload)->toBeNull()
        ->and($receipt->metadata_id)->toBeGreaterThan(0)->toBeLessThanOrEqual(2147483647)
        ->and($receipt->request_hash)->toBe($delivery->fresh()->request_hash)
        ->and($batch)->toHaveCount(2)
        ->and($batch[0]['appendCells']['sheetId'])->toBe(0)
        ->and($batch[0]['appendCells']['rows'][0]['values'][1])->toBe(['userEnteredValue' => ['stringValue' => '=1+1']])
        ->and($batch[0]['appendCells']['rows'][0]['values'][2])->toBe(['userEnteredValue' => ['numberValue' => 300]])
        ->and($batch[0]['appendCells']['rows'][0]['values'][5])->toBe(['userEnteredValue' => ['numberValue' => -100]])
        ->and($batch[1]['createDeveloperMetadata']['developerMetadata']['location'])->toBe(['sheetId' => 0])
        ->and(json_encode($batch[1]))->not->toContain('supplier', '=1+1', 'R-');
});

it('does not dispatch twice after duplicate jobs or a second sender invocation', function () {
    $fixture = new SheetsProtocolFixture($this);
    $delivery = $fixture->delivery();
    $fixture->client->beforeBatch = function () use ($fixture, $delivery) {
        $fixture->deliver($delivery);
        expect(app(SheetsReceiptWriter::class)->write($delivery->fresh())->errorCode)->toBe('sheets_sender_busy');
    };
    $fixture->deliver($delivery);
    $fixture->deliver($delivery);

    expect($fixture->client->appendCount())->toBe(1)->and($fixture->client->rows)->toHaveCount(3);
});

it('confirms a lost acknowledgement read-only after payload purge and never resends', function () {
    $fixture = new SheetsProtocolFixture($this);
    $delivery = $fixture->delivery();
    $fixture->client->afterCommitFailure = new RuntimeException('Synthetic lost response');
    $fixture->deliver($delivery);
    $delivery->refresh();

    expect($delivery->state)->toBe('uncertain')->and($delivery->payload)->toBeNull()
        ->and($delivery->requeue())->toBeFalse();
    $reconciler = app(SheetsReceiptReconciler::class);
    expect($reconciler->cleanup())->toBe(0)
        ->and($reconciler->recheck($delivery))->toBeTrue()
        ->and($fixture->client->batches)->toHaveCount(1)
        ->and($delivery->fresh()->state)->toBe('succeeded');
    expect($reconciler->cleanup())->toBe(1)
        ->and(SheetsMetadataReservation::findOrFail($delivery->receipt_id)->state)->toBe('cleaned');
    $fixture->deliver($delivery);
    expect($fixture->client->appendCount())->toBe(1);
});

it('never treats an absent marker after an ambiguous dispatch as permission to resend', function () {
    $fixture = new SheetsProtocolFixture($this);
    $delivery = $fixture->delivery();
    $fixture->client->beforeCommitFailure = new RuntimeException('Synthetic timeout before observed commit');
    $fixture->deliver($delivery);
    $delivery->refresh();

    expect($delivery->state)->toBe('uncertain')
        ->and(app(SheetsReceiptReconciler::class)->recheck($delivery))->toBeFalse()
        ->and($delivery->requeue())->toBeFalse()
        ->and(app(SheetsReceiptReconciler::class)->cleanup())->toBe(0);
    $fixture->deliver($delivery);
    expect($fixture->client->rows)->toBe([])->and($fixture->client->appendCount())->toBe(1);
});

it('rejects unrelated explicit ID collisions atomically and allocates a fresh ID only after rejection', function () {
    $fixture = new SheetsProtocolFixture($this);
    $delivery = $fixture->delivery();
    $fixture->client->beforeBatch = function ($grid, $requests) {
        $metadata = end($requests)['createDeveloperMetadata']['developerMetadata'];
        $metadata['metadataValue'] = 'unrelated-opaque-owner';
        $grid->metadata[$metadata['metadataId']] = $metadata;
    };
    $fixture->deliver($delivery);
    $delivery->refresh();
    $first = $delivery->receipt_id;
    $firstMarker = SheetsMetadataReservation::findOrFail($first)->metadata_id;
    expect($delivery->state)->toBe('blocked')->and($fixture->client->rows)->toBe([])
        ->and(SheetsMetadataReservation::findOrFail($first)->state)->toBe('rejected')
        ->and(app(SheetsReceiptReconciler::class)->recheck($delivery))->toBeFalse()
        ->and($delivery->requeue())->toBeTrue();
    $fixture->deliver($delivery->fresh());
    expect($delivery->fresh()->state)->toBe('succeeded')
        ->and($delivery->fresh()->receipt_id)->not->toBe($first)
        ->and($fixture->client->metadata[$firstMarker]['metadataValue'])->toBe('unrelated-opaque-owner')
        ->and($fixture->client->rows)->toHaveCount(3);
});

it('revokes a stale claim during preparation before the one-shot dispatch CAS', function () {
    $fixture = new SheetsProtocolFixture($this);
    $delivery = $fixture->delivery();
    $fixture->client->onSnapshot = function ($grid, $count) use ($delivery) {
        if ($count === 2) {
            SheetsSubmissionDelivery::whereKey($delivery->id)->update(['state' => 'uncertain', 'claim_token' => null]);
        }
    };
    $fixture->deliver($delivery);
    expect($fixture->client->batches)->toBe([])
        ->and($delivery->fresh()->state)->toBe('uncertain')
        ->and(SheetsMetadataReservation::findOrFail($delivery->fresh()->receipt_id)->state)->toBe('rejected');
});

it('can confirm and clean a committed marker while the sole sender is still awaiting its response', function () {
    $fixture = new SheetsProtocolFixture($this);
    $delivery = $fixture->delivery();
    $fixture->client->afterCommit = function ($grid) use ($delivery) {
        $failure = $grid->afterCommitFailure;
        $grid->afterCommitFailure = null;
        $reconciler = app(SheetsReceiptReconciler::class);
        expect($reconciler->recheck($delivery->fresh()))->toBeTrue()
            ->and($reconciler->cleanup())->toBe(1);
        $grid->afterCommitFailure = $failure;
    };
    $fixture->client->afterCommitFailure = new GoogleServiceException('Synthetic 503 after commit', 503);
    $fixture->deliver($delivery);
    expect($delivery->fresh()->state)->toBe('succeeded')
        ->and($fixture->client->appendCount())->toBe(1)
        ->and(SheetsMetadataReservation::findOrFail($delivery->fresh()->receipt_id)->state)->toBe('cleaned');
});

it('rechecks cleanup after a crash without erasing the durable receipt evidence', function () {
    $fixture = new SheetsProtocolFixture($this);
    $delivery = $fixture->delivery();
    $fixture->deliver($delivery);
    $id = $delivery->fresh()->receipt_id;
    $fixture->client->afterCommitFailure = new RuntimeException('Cleanup acknowledgement lost');
    $reconciler = app(SheetsReceiptReconciler::class);
    expect($reconciler->cleanup())->toBe(0)
        ->and(SheetsMetadataReservation::findOrFail($id)->state)->toBe('committed')
        ->and($reconciler->cleanup())->toBe(1)
        ->and(SheetsMetadataReservation::findOrFail($id)->request_hash)->not->toBeNull()
        ->and($delivery->fresh()->requeue())->toBeFalse();
});

it('rotates receipt cleanup past deleted connections without changing their durable evidence', function (bool $alreadyChecked) {
    [$fixture, $healthy, $healthyGrid, $skipped, $valid, $router] = sheetsCleanupBacklog($this, 100);
    $fixture->integration->delete();
    if ($alreadyChecked) {
        DB::table('sheets_metadata_reservations')->whereIn('id', [...$skipped, ...$valid])
            ->update(['cleanup_checked_at' => now()->subHour()]);
    }
    $proof = sheetsCleanupProof($skipped);
    $integrations = DB::table('form_integrations')->orderBy('id')->get()->toJson();
    $receipts = DB::table('sheets_metadata_reservations')->orderBy('id')->get()->toJson();
    $metadata = $fixture->client->metadata;
    $reconciler = app(SheetsReceiptReconciler::class);

    $this->artisan('sheets:recover-deliveries', ['--dry-run' => true])->assertSuccessful();
    expect(DB::table('sheets_metadata_reservations')->orderBy('id')->get()->toJson())->toBe($receipts)
        ->and($router->requestedIntegrationIds)->toBe([]);
    $queued = Queue::pushedJobs();
    SheetsProtocol::reserve($healthy, 'layout', 2);
    expect(fn () => SheetsProtocol::assertCapacity($healthy->data->spreadsheet_id, array_values($healthyGrid->metadata)))
        ->toThrow(SheetsPreparationFailed::class);
    expect($reconciler->cleanup())->toBe(0)
        ->and($router->requestedIntegrationIds)->toBe([])
        ->and(sheetsCleanupProof($skipped))->toBe($proof);

    $this->travel(1)->seconds();
    expect($reconciler->cleanup())->toBe(24)
        ->and(sheetsCleanupProof($skipped))->toBe($proof)
        ->and(DB::table('form_integrations')->orderBy('id')->get()->toJson())->toBe($integrations)
        ->and($fixture->client->metadata)->toBe($metadata)
        ->and($fixture->client->snapshotCount)->toBe(0)
        ->and($fixture->client->batches)->toBe([])
        ->and($router->requestedIntegrationIds)->toBe(array_fill(0, 24, $healthy->id))
        ->and(SheetsMetadataReservation::whereIn('id', $valid)->where('state', 'cleaned')->count())->toBe(24)
        ->and(SheetsMetadataReservation::whereIn('id', $skipped)->whereNull('cleanup_checked_at')->count())->toBe(0);
    SheetsProtocol::assertCapacity($healthy->data->spreadsheet_id, array_values($healthyGrid->metadata));
    expect($healthyGrid->appendCount())->toBe(0)->and(Queue::pushedJobs())->toBe($queued);
})->with(['never examined' => [false], 'previously examined' => [true]]);

it('rotates receipt cleanup past failed provider attempts while preserving commit and sender evidence', function (string $failure) {
    [$fixture, $healthy, $healthyGrid, $failed, $valid, $router] = sheetsCleanupBacklog($this);
    $fixture->client->onSnapshot = function ($grid) use ($failure): void {
        if ($failure === 'read') {
            throw new RuntimeException('Synthetic cleanup read failure');
        }
        $grid->beforeCommitFailure = new RuntimeException('Synthetic cleanup delete failure');
    };
    $proof = sheetsCleanupProof($failed);
    $metadata = $fixture->client->metadata;
    $integrations = DB::table('form_integrations')->orderBy('id')->get()->toJson();
    $queued = Queue::pushedJobs();
    $reconciler = app(SheetsReceiptReconciler::class);

    expect($reconciler->cleanup())->toBe(0)
        ->and($router->requestedIntegrationIds)->toBe(array_fill(0, 25, $fixture->integration->id))
        ->and(sheetsCleanupProof($failed))->toBe($proof);
    $this->travel(1)->seconds();
    expect($reconciler->cleanup())->toBe(1)
        ->and(sheetsCleanupProof($failed))->toBe($proof)
        ->and(DB::table('form_integrations')->orderBy('id')->get()->toJson())->toBe($integrations)
        ->and($fixture->client->metadata)->toBe($metadata)
        ->and($fixture->client->snapshotCount + $healthyGrid->snapshotCount)->toBe(50)
        ->and(SheetsMetadataReservation::findOrFail($valid[0])->state)->toBe('cleaned')
        ->and($fixture->client->appendCount())->toBe(0)
        ->and($healthyGrid->appendCount())->toBe(0);
    $lookup = $healthyGrid->batches[0][0]['deleteDeveloperMetadata']['dataFilter']['developerMetadataLookup'];
    $receipt = SheetsMetadataReservation::findOrFail($valid[0]);
    expect($lookup)->toBe([
        'metadataId' => $receipt->metadata_id, 'metadataKey' => $receipt->metadata_key,
        'metadataValue' => $receipt->metadata_value, 'visibility' => 'DOCUMENT',
        'metadataLocation' => ['sheetId' => 0], 'locationMatchingStrategy' => 'EXACT_LOCATION',
    ]);
    expect(Queue::pushedJobs())->toBe($queued);
})->with(['read', 'delete']);

it('bounds outstanding markers and counts Unicode characters rather than bytes', function () {
    $fixture = new SheetsProtocolFixture($this);
    $fixture->client->metadata[2147483647] = [
        'metadataId' => 2147483647, 'metadataKey' => 'x', 'metadataValue' => str_repeat('א', 20000),
        'location' => ['sheetId' => 0], 'visibility' => 'DOCUMENT',
    ];
    SheetsProtocol::assertCapacity('synthetic-only', array_values($fixture->client->metadata));
    $fixture->client->metadata[2147483647]['metadataValue'] = str_repeat('א', 30000);
    $delivery = $fixture->delivery();
    $fixture->deliver($delivery);
    expect($delivery->fresh()->error_code)->toBe('metadata_capacity')
        ->and($fixture->client->batches)->toBe([]);
    unset($fixture->client->metadata[2147483647]);
    config(['sheets.max_outstanding_markers' => 0]);
    $next = $fixture->delivery();
    $fixture->deliver($next);
    expect($next->fresh()->error_code)->toBe('metadata_capacity')->and($fixture->client->batches)->toBe([]);
});

it('preserves a manually renamed and reordered business column by stable ownership', function () {
    $fixture = new SheetsProtocolFixture($this);
    [$fixture->client->headers[1], $fixture->client->headers[3]] = [$fixture->client->headers[3], 'כותרת ידנית'];
    foreach ($fixture->client->metadata as &$metadata) {
        $range = &$metadata['location']['dimensionRange'];
        $old = $range['startIndex'];
        if ($old === 1 || $old === 3) {
            $range['startIndex'] = $old === 1 ? 3 : 1;
            $range['endIndex'] = $range['startIndex'] + 1;
        }
    }
    unset($metadata, $range);
    $delivery = $fixture->delivery();
    $fixture->deliver($delivery);
    expect($delivery->fresh()->state)->toBe('succeeded')
        ->and($fixture->client->headers[3])->toBe('כותרת ידנית')
        ->and($fixture->client->rows[0][3])->toBe('=1+1')
        ->and($fixture->client->rows[0][1])->toBe('א');
});

it('blocks missing column ownership instead of adopting duplicate titles or stale indexes', function () {
    $fixture = new SheetsProtocolFixture($this);
    array_shift($fixture->client->metadata);
    $delivery = $fixture->delivery();
    $fixture->deliver($delivery);
    expect($delivery->fresh()->error_code)->toBe('column_ownership_changed')
        ->and($fixture->client->batches)->toBe([]);
});

it('uses the first-completion schema even if a question is subsequently renamed or removed', function () {
    $fixture = new SheetsProtocolFixture($this);
    $delivery = $fixture->delivery();
    $fixture->form->update(['properties' => [
        ['id' => 'unrelated', 'name' => 'חדש', 'type' => 'text'],
    ]]);
    $fixture->deliver($delivery);
    expect($delivery->fresh()->state)->toBe('succeeded')
        ->and($fixture->client->rows[0][1])->toBe('=1+1')
        ->and($fixture->client->rows[0][5])->toBe(-100);
});

it('encodes formula-looking text as stringValue and preserves explicit numeric zero', function () {
    expect(SheetsMetadataClient::cell('=SUM(A1:A3)'))->toBe(['userEnteredValue' => ['stringValue' => '=SUM(A1:A3)']])
        ->and(SheetsMetadataClient::cell(0))->toBe(['userEnteredValue' => ['numberValue' => 0]])
        ->and(SheetsMetadataClient::cell('0'))->toBe(['userEnteredValue' => ['stringValue' => '0']])
        ->and(SheetsMetadataClient::cell(null))->toBe([]);
});

it('refuses disabled and unknown protocols without falling back to the legacy append path', function () {
    $fixture = new SheetsProtocolFixture($this);
    config(['sheets.receipts_enabled' => false]);
    $disabled = $fixture->delivery();
    $fixture->deliver($disabled);
    expect($disabled->fresh()->error_code)->toBe('sheets_protocol_unavailable');
    config(['sheets.receipts_enabled' => true]);
    $unknown = $fixture->delivery();
    $unknown->update(['protocol_version' => 3]);
    $fixture->deliver($unknown);
    expect($unknown->fresh()->error_code)->toBe('sheets_protocol_unavailable')
        ->and($fixture->client->batches)->toBe([]);
});

it('allows an owner layout update while paused without sending held responses', function () {
    $fixture = new SheetsProtocolFixture($this);
    $delivery = $fixture->delivery();
    $fixture->integration->update(['status' => FormIntegration::STATUS_INACTIVE]);
    app(SheetsReceiptWriter::class)->syncLayout($fixture->integration->fresh());
    $fixture->deliver($delivery);
    expect($fixture->client->appendCount())->toBe(0)
        ->and($fixture->client->batches)->toHaveCount(1)
        ->and($delivery->fresh()->error_code)->toBe('connection_paused');
});

it('reclaims an abandoned pre-send claim but keeps an in-flight sender uncertain', function () {
    $fixture = new SheetsProtocolFixture($this);
    $delivery = $fixture->delivery();
    $payload = $delivery->payload;
    $fixture->client->onSnapshot = function ($grid, $count) use ($delivery) {
        if ($count !== 2) {
            return;
        }
        SheetsSubmissionDelivery::whereKey($delivery->id)->update(['claimed_at' => now()->subHour()]);
        Artisan::call('sheets:recover-deliveries');
    };
    $fixture->deliver($delivery);
    expect($fixture->client->batches)->toBe([])
        ->and($delivery->fresh()->state)->toBe('pending')
        ->and($delivery->fresh()->payload)->toBe($payload);
    $fixture->client->onSnapshot = null;
    $fixture->client->beforeBatch = function () use ($delivery) {
        SheetsSubmissionDelivery::whereKey($delivery->id)->update(['claimed_at' => now()->subHour()]);
        Artisan::call('sheets:recover-deliveries');
        expect($delivery->fresh()->state)->toBe('uncertain')
            ->and($delivery->fresh()->requeue())->toBeFalse();
    };
    $fixture->deliver($delivery->fresh());
    expect($fixture->client->appendCount())->toBe(1)
        ->and($delivery->fresh()->state)->toBe('uncertain');
    expect(app(SheetsReceiptReconciler::class)->recheck($delivery->fresh()))->toBeTrue();
});

it('gives a moved field new ownership without reusing its old top-level column', function () {
    $fixture = new SheetsProtocolFixture($this);
    $first = $fixture->delivery();
    $fixture->deliver($first);
    $original = $fixture->client->rows;
    $oldOwner = $fixture->integration->fresh()->data->column_ownership->supplier->reservation_id;
    $properties = $fixture->form->properties;
    $moved = array_shift($properties);
    $properties[1]['repeater']['fields'][] = $moved;
    $fixture->form->update(['properties' => $properties]);
    $answers = $fixture->answers();
    unset($answers['supplier']);
    foreach ($answers['lines'] as &$item) {
        $item['supplier'] = 'new scoped answer';
    }
    unset($item);
    $next = $fixture->delivery($answers);
    $fixture->deliver($next);
    $columns = json_decode(json_encode($fixture->integration->fresh()->data->columns), true);
    $newIndex = array_search('repeater:lines:supplier', array_column($columns, 'id'), true);
    expect($next->fresh()->state)->toBe('succeeded')
        ->and($newIndex)->toBeInt()->not->toBe(1)
        ->and(array_slice($fixture->client->rows, 0, 3))->toBe($original)
        ->and($fixture->client->rows[3][1])->toBeNull()
        ->and($fixture->client->rows[3][$newIndex])->toBe('new scoped answer')
        ->and($fixture->integration->fresh()->data->column_ownership->supplier->reservation_id)->toBe($oldOwner)
        ->and($fixture->integration->fresh()->data->column_ownership->{'repeater:lines:supplier'}->reservation_id)->not->toBe($oldOwner);
});

it('keeps sheet and spreadsheet metadata allowances independent and cleanup bounded', function () {
    $fixture = new SheetsProtocolFixture($this);
    $spreadsheetMarker = [
        'metadataId' => 2147483646, 'metadataKey' => 'x', 'metadataValue' => str_repeat('א', 29999),
        'location' => ['spreadsheet' => true], 'visibility' => 'DOCUMENT',
    ];
    SheetsProtocol::assertCapacity('synthetic-only', [...array_values($fixture->client->metadata), $spreadsheetMarker]);
    $sheetMarker = [...$spreadsheetMarker, 'metadataId' => 2147483647, 'location' => ['sheetId' => 0]];
    expect(fn () => SheetsProtocol::assertCapacity('synthetic-only', [...array_values($fixture->client->metadata), $sheetMarker]))
        ->toThrow(SheetsPreparationFailed::class);
    for ($index = 0; $index < 27; $index++) {
        $fixture->deliver($fixture->delivery());
    }
    expect(app(SheetsReceiptReconciler::class)->cleanup(100))->toBe(25)
        ->and(SheetsMetadataReservation::where('kind', 'delivery')->where('state', 'committed')->count())->toBe(2);
});

it('reserves the connection during preparation so a second worker cannot stage a stale column plan', function () {
    $fixture = new SheetsProtocolFixture($this);
    $first = $fixture->delivery();
    $second = $fixture->delivery();
    $fixture->client->onSnapshot = function ($grid, $count) use ($fixture, $second) {
        if ($count === 2) {
            $fixture->deliver($second);
            expect($second->fresh()->error_code)->toBe('sheets_sender_busy')
                ->and($second->fresh()->receipt_id)->toBeNull();
        }
    };
    $fixture->deliver($first);
    expect($first->fresh()->state)->toBe('succeeded')
        ->and($second->fresh()->requeue())->toBeTrue();
    $fixture->deliver($second->fresh());
    expect($second->fresh()->state)->toBe('succeeded')
        ->and($fixture->client->appendCount())->toBe(2)
        ->and($fixture->client->rows)->toHaveCount(6);
});

it('revokes a provably unsent layout preparation without a remote mutation or a stale sender escape', function () {
    $fixture = new SheetsProtocolFixture($this);
    $fixture->client->onSnapshot = function ($grid, $count) use ($fixture) {
        if ($count === 2) {
            app(SheetsReceiptReconciler::class)->recheckIntegration($fixture->integration->fresh());
        }
    };
    expect(fn () => app(SheetsReceiptWriter::class)->syncLayout($fixture->integration->fresh()))
        ->toThrow(SheetsPreparationFailed::class)
        ->and($fixture->client->batches)->toBe([])
        ->and($fixture->integration->fresh()->data->active_sender_receipt_id)->toBeNull()
        ->and(SheetsMetadataReservation::where('kind', 'layout')->firstOrFail()->state)->toBe('rejected');
    $fixture->client->onSnapshot = null;
    app(SheetsReceiptWriter::class)->syncLayout($fixture->integration->fresh());
    expect($fixture->client->batches)->toHaveCount(1);
});

it('does not mark newer settings ready while confirming an older in-flight batch', function () {
    $fixture = new SheetsProtocolFixture($this);
    $delivery = $fixture->delivery();
    $fixture->client->beforeBatch = function () use ($fixture) {
        $current = $fixture->integration->fresh();
        $current->update(['data' => array_merge((array) $current->data, [
            'item_header_style' => 'qualified', 'setup_status' => 'pending',
        ])]);
    };
    $fixture->deliver($delivery);
    expect($delivery->fresh()->state)->toBe('succeeded')
        ->and($fixture->integration->fresh()->data->item_header_style)->toBe('qualified')
        ->and($fixture->integration->fresh()->data->setup_status)->toBe('pending');
});

it('directs receipt-based notification recipients to read-only recheck, not removed columns', function (string $locale) {
    $fixture = new SheetsProtocolFixture($this);
    $delivery = $fixture->delivery();
    app()->setLocale($locale);
    $mail = (new SheetsRowsUncertainNotification($delivery))->toMail($fixture->user);
    $lines = implode("\n", $mail->introLines);
    expect($lines)->toContain(trans('integrations.sheets_delivery.uncertain.reference', ['rows' => 3]))
        ->toContain(trans('integrations.sheets_delivery.uncertain.action'))
        ->not->toContain(trans('messages.sheets_delivery.uncertain.reference', [
            'reference' => $delivery->response_ref, 'rows' => 3,
        ]));
    $failing = (new SheetsDeliveryFailingNotification($delivery))->toMail($fixture->user);
    expect(implode("\n", $failing->introLines))->toContain(trans('integrations.sheets_delivery.failing.action'));
})->with(['he', 'en']);

it('uses durable receipt state when a stale model tries to finish an in-flight sender as safely failed', function () {
    $fixture = new SheetsProtocolFixture($this);
    $delivery = $fixture->delivery();
    $fixture->client->beforeBatch = function () use ($delivery) {
        $stale = $delivery->fresh();
        $token = $stale->claim_token;
        $stale->receipt_id = null;
        expect($stale->finish($token, SheetsSubmissionDelivery::STATE_FAILED_SAFE))->toBeTrue()
            ->and($delivery->fresh()->state)->toBe('uncertain')
            ->and($delivery->fresh()->requeue())->toBeFalse();
    };
    $fixture->deliver($delivery);
    expect($delivery->fresh()->state)->toBe('uncertain')
        ->and($fixture->client->appendCount())->toBe(1)
        ->and(app(SheetsReceiptReconciler::class)->recheck($delivery->fresh()))->toBeTrue();
});
