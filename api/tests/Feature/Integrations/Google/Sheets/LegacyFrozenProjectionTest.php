<?php

use App\Integrations\Google\Google;
use App\Integrations\Google\Sheets\SheetsPreparationFailed;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Jobs\Integrations\DeliverSheetsItemRowsJob;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsSubmissionDelivery;
use App\Models\OAuthProvider;
use App\Service\Integrations\Sheets\SheetsDeliveryAlerter;
use App\Service\Integrations\Sheets\SheetsDeliveryRegistrar;
use App\Service\Integrations\Sheets\SheetsDeliveryTelemetry;
use App\Service\Integrations\Sheets\SheetsItemRowWriter;
use Google\Client;
use GuzzleHttp\Client as GuzzleClient;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Promise\Create;
use GuzzleHttp\Psr7\Response;
use Illuminate\Support\Facades\Queue;
use Psr\Http\Message\RequestInterface;
use Tests\Helpers\SheetsProtocolFixture;

beforeEach(function () {
    Queue::fake();
    config(['sheets.receipts_enabled' => false, 'sheets.compatible_workers' => false]);
});

class LegacyFrozenSheet
{
    public array $headers;
    public array $rows = [];
    public array $requests = [];
    public bool $loseAppendResponse = false;
    public Form $form;
    public FormIntegration $integration;
    private Google $google;

    public function __construct(bool $sameIdChild = false)
    {
        $user = test()->createUser();
        $this->form = test()->createForm($user, test()->createUserWorkspace($user), [
            'language' => 'en',
            'properties' => [
                ['id' => 'amount', 'name' => 'Total', 'type' => 'number'],
                ['id' => 'supplier', 'name' => 'Supplier', 'type' => 'text'],
                [
                    'id' => 'lines', 'name' => 'Lines', 'type' => 'repeater',
                    'repeater' => ['fields' => [
                        ['id' => 'category', 'name' => 'Category', 'type' => 'text'],
                        ...($sameIdChild ? [['id' => 'amount', 'name' => 'Amount', 'type' => 'number']] : []),
                    ]],
                ],
                [
                    'id' => 'other', 'name' => 'Other lines', 'type' => 'repeater',
                    'repeater' => ['fields' => [['id' => 'amount', 'name' => 'Amount', 'type' => 'number']]],
                ],
            ],
        ]);
        $provider = OAuthProvider::factory()->for($user)->create();
        $this->integration = FormIntegration::factory()->for($this->form)->for($provider, 'provider')->create([
            'integration_id' => 'google_sheets',
            'status' => FormIntegration::STATUS_ACTIVE,
            'data' => [
                'mode' => 'existing', 'spreadsheet_id' => 'frozen-sheet',
                'url' => 'https://docs.google.com/spreadsheets/d/frozen-sheet/edit#gid=0',
                'sheet_id' => 0, 'sheet_name' => 'Live responses',
                'row_mode' => 'items', 'repeater_field_id' => 'lines',
                'setup_status' => 'ready',
            ],
        ]);
        $client = new Client();
        $client->setHttpClient(new GuzzleClient(['handler' => function (RequestInterface $request) {
            $this->requests[] = $request;
            $path = $request->getUri()->getPath();
            $body = json_decode((string) $request->getBody(), true);
            if ($request->getMethod() === 'GET') {
                $response = str_contains($path, '/values/')
                    ? ['values' => [$this->headers]]
                    : ['spreadsheetId' => 'frozen-sheet', 'sheets' => [
                        ['properties' => ['sheetId' => 0, 'title' => 'Live responses']],
                    ]];
            } elseif (str_ends_with($path, '/values:batchUpdate')) {
                expect($body['valueInputOption'])->toBe('RAW');
                foreach ($body['data'] as $range) {
                    preg_match('/!([A-Z]+)1$/', $range['range'], $matches);
                    $index = 0;
                    foreach (str_split($matches[1]) as $letter) {
                        $index = $index * 26 + ord($letter) - ord('A') + 1;
                    }
                    $this->headers[$index - 1] = $range['values'][0][0];
                }
                $response = [];
            } elseif (str_ends_with($path, ':append')) {
                expect(urldecode((string) $request->getUri()))->toContain("'Live responses'!")
                    ->and($request->getUri()->getQuery())->toContain('valueInputOption=RAW', 'insertDataOption=INSERT_ROWS');
                array_push($this->rows, ...$body['values']);
                if ($this->loseAppendResponse) {
                    throw new ConnectException('cURL error 28: Synthetic lost append acknowledgement', $request);
                }
                $response = ['updates' => ['updatedRows' => count($body['values'])]];
            } else {
                throw new LogicException('Unexpected synthetic Sheets request: ' . $request->getMethod() . ' ' . $path);
            }

            return Create::promiseFor(new Response(200, ['Content-Type' => 'application/json'], json_encode($response)));
        }]));
        $this->google = Mockery::mock(Google::class);
        $this->google->shouldReceive('getClient')->andReturn($client);
        $columns = [...$this->manager()->buildColumns(), ['id' => null, 'name' => 'Owner notes']];
        $this->headers = array_column($columns, 'name');
        $this->integration->update(['data' => array_merge((array) $this->integration->data, ['columns' => $columns])]);
    }

    public function manager(): SpreadsheetManager
    {
        return new SpreadsheetManager($this->google, $this->integration->fresh());
    }

    public function register(array $answers = []): SheetsSubmissionDelivery
    {
        $answers = array_replace([
            'amount' => '100', 'supplier' => '=1+1',
            'lines' => [['category' => 'A'], ['category' => 'B']],
            'other' => [['amount' => '999']],
        ], $answers);
        $form = $this->form->fresh();
        $submission = $form->submissions()->create([
            'status' => FormSubmission::STATUS_COMPLETED, 'data' => $answers, 'completed_at' => now(),
        ]);
        $ids = app(SheetsDeliveryRegistrar::class)->register($form, $answers, $submission->id, false, false);

        return SheetsSubmissionDelivery::findOrFail($ids[0]);
    }

    public function moveAmount(): void
    {
        $properties = $this->form->fresh()->properties;
        $amount = array_shift($properties);
        $properties[0]['name'] = 'Current supplier';
        $properties[1]['repeater']['fields'][] = array_replace($amount, ['name' => 'Current amount']);
        $this->form->update([
            'properties' => $properties,
            'removed_properties' => [...($this->form->removed_properties ?? []), $amount],
        ]);
    }

    public function run(SheetsSubmissionDelivery $delivery): SheetsSubmissionDelivery
    {
        $writer = new class ($this) extends SheetsItemRowWriter {
            public function __construct(private LegacyFrozenSheet $sheet)
            {
            }
            protected function manager(FormIntegration $integration): SpreadsheetManager
            {
                return $this->sheet->manager();
            }
        };
        (new DeliverSheetsItemRowsJob($delivery->id))->handle(
            $writer,
            app(SheetsDeliveryTelemetry::class),
            app(SheetsDeliveryAlerter::class)
        );

        return $delivery->fresh();
    }

    public function index(string $id): int
    {
        foreach ($this->integration->fresh()->data->columns as $index => $column) {
            $column = (array) $column;
            if (($column['id'] ?? $column['retired_id'] ?? null) === $id) {
                return $index;
            }
        }
        throw new LogicException('Missing synthetic column: ' . $id);
    }
}

it('projects an unchanged queued v1 snapshot through the real writer and literal append transport', function () {
    $sheet = new LegacyFrozenSheet(true);
    $delivery = $sheet->register(['lines' => [['category' => 'A', 'amount' => '4'], ['category' => 'B', 'amount' => '5']]]);
    expect($delivery->protocol_version)->toBe(1)->and($delivery->payload['schema']['properties'])->toBe($sheet->form->properties);
    $result = $sheet->run($delivery);
    expect($result->state)->toBe('succeeded')
        ->and(array_column($sheet->rows, $sheet->index('amount')))->toBe([100, 100])
        ->and(array_column($sheet->rows, $sheet->index('repeater:lines:amount')))->toBe([4, 5])
        ->and(array_column($sheet->rows, $sheet->index('supplier')))->toBe(['=1+1', '=1+1'])
        ->and(array_column($sheet->rows, $sheet->index('other')))->each->toContain('999');
});

it('preserves queued v1 root values in the original historical column after a root moves into a repeater', function (string $layout) {
    $sheet = new LegacyFrozenSheet();
    $delivery = $sheet->register();
    $snapshot = $delivery->payload;
    $sheet->moveAmount();
    if ($layout === 'mixed-protocol-workers') {
        config(['sheets.receipts_enabled' => true, 'sheets.compatible_workers' => true]);
    }
    if ($layout === 'reordered') {
        $index = $sheet->index('amount');
        $last = array_key_last($sheet->headers);
        [$sheet->headers[$index], $sheet->headers[$last]] = [$sheet->headers[$last], $sheet->headers[$index]];
    } elseif ($layout === 'reconciled') {
        $sheet->manager()->syncHeaders();
    }
    $originalIndex = array_search('Total', $sheet->headers, true);
    $notesIndex = array_search('Owner notes', $sheet->headers, true);
    $result = $sheet->run($delivery);
    expect($result->state)->toBe('succeeded')->and($result->confirmed_rows)->toBe(2)
        ->and(array_column($sheet->rows, $originalIndex))->toBe([100, 100])
        ->and(array_column($sheet->rows, $sheet->index('repeater:lines:amount')))->toBe(['', ''])
        ->and(array_column($sheet->rows, $notesIndex))->toBe([null, null])
        ->and(array_column($sheet->rows, $sheet->index('supplier')))->toBe(['=1+1', '=1+1'])
        ->and($sheet->headers[$sheet->index('supplier')])->toBe('Current supplier')
        ->and($sheet->headers[$originalIndex])->toBe('Total')
        ->and((array) $sheet->integration->fresh()->data->columns[$originalIndex])->toBe([
            'id' => null, 'name' => 'Total', 'retired_id' => 'amount',
        ])
        ->and($sheet->form->fresh()->properties[0]['id'])->toBe('supplier')
        ->and($snapshot['schema']['properties'][0]['id'])->toBe('amount');
    $requests = count($sheet->requests);
    $sheet->run($delivery);
    expect($sheet->requests)->toHaveCount($requests)->and($sheet->rows)->toHaveCount(2);

    $fresh = $sheet->register(['amount' => null, 'lines' => [['category' => 'C', 'amount' => '7']]]);
    $sheet->run($fresh);
    expect($sheet->rows[2][$originalIndex])->toBeNull()
        ->and($sheet->rows[2][$sheet->index('repeater:lines:amount')])->toBe(7);
    foreach ($sheet->requests as $request) {
        expect($request->getUri()->getPath())->toStartWith('/v4/spreadsheets/frozen-sheet');
    }
})->with(['unreconciled', 'reconciled', 'reordered', 'mixed-protocol-workers']);

it('blocks queued v1 answers when historical column ownership cannot be proved instead of guessing by title', function (string $change) {
    $sheet = new LegacyFrozenSheet();
    $delivery = $sheet->register();
    $snapshot = $delivery->payload;
    $sheet->moveAmount();
    if ($change === 'missing') {
        $sheet->headers[$sheet->index('amount')] = 'Unrelated owner column';
    } else {
        $sheet->headers[array_key_last($sheet->headers)] = 'Total';
    }
    $result = $sheet->run($delivery);
    expect($result->state)->toBe('blocked')->and($result->error_code)->toBe('legacy_payload_unprojectable')
        ->and($result->payload)->toBe($snapshot)->and($sheet->rows)->toBe([])
        ->and($result->confirmed_rows)->toBeNull();
})->with(['missing', 'duplicate']);

it('blocks a v1 envelope without immutable schema before contacting the provider', function () {
    $sheet = new LegacyFrozenSheet();
    $delivery = $sheet->register();
    $payload = $delivery->payload;
    unset($payload['schema']);
    $delivery->update(['payload' => $payload]);
    $result = $sheet->run($delivery);
    expect($result->state)->toBe('blocked')->and($result->error_code)->toBe('legacy_payload_unprojectable')
        ->and($result->payload)->toBe($payload)->and($sheet->requests)->toBe([])->and($sheet->rows)->toBe([]);
});

it('keeps a projected v1 append uncertain and never replays it after a lost acknowledgement', function () {
    $sheet = new LegacyFrozenSheet();
    $delivery = $sheet->register();
    $sheet->moveAmount();
    $sheet->loseAppendResponse = true;
    $result = $sheet->run($delivery);
    expect($result->state)->toBe('uncertain')
        ->and(array_column($sheet->rows, $sheet->index('amount')))->toBe([100, 100]);
    $requests = count($sheet->requests);
    $sheet->run($delivery);
    expect($sheet->requests)->toHaveCount($requests)->and($sheet->rows)->toHaveCount(2)
        ->and($result->fresh()->state)->toBe('uncertain');
});

it('uses frozen numeric types while retaining the current header names for queued v1 answers', function () {
    $sheet = new LegacyFrozenSheet(true);
    $delivery = $sheet->register(['lines' => [['category' => 'A', 'amount' => '0'], ['category' => 'B', 'amount' => '-5']]]);
    $properties = $sheet->form->properties;
    $properties[0] = array_replace($properties[0], ['type' => 'text', 'name' => 'Current total']);
    $properties[2]['repeater']['fields'][1] = ['id' => 'amount', 'name' => 'Current child', 'type' => 'text'];
    $sheet->form->update(['properties' => $properties]);
    $result = $sheet->run($delivery);
    expect($result->state)->toBe('succeeded')
        ->and(array_column($sheet->rows, $sheet->index('amount')))->toBe([100, 100])
        ->and(array_column($sheet->rows, $sheet->index('repeater:lines:amount')))->toBe([0, -5])
        ->and($sheet->headers[$sheet->index('amount')])->toBe('Current total')
        ->and($sheet->headers[$sheet->index('repeater:lines:amount')])->toBe('Lines: Current child');
});

it('keeps a removed child column historical instead of assigning it to a new same-title field', function () {
    $sheet = new LegacyFrozenSheet(true);
    $delivery = $sheet->register(['lines' => [['category' => 'A', 'amount' => '4'], ['category' => 'B', 'amount' => '5']]]);
    $originalIndex = $sheet->index('repeater:lines:amount');
    $properties = $sheet->form->properties;
    $removed = array_pop($properties[2]['repeater']['fields']);
    $properties[2]['repeater']['removed_fields'] = [$removed];
    $properties[2]['repeater']['fields'][] = array_replace($removed, ['id' => 'new-amount']);
    $sheet->form->update(['properties' => $properties]);
    $result = $sheet->run($delivery);
    expect($result->state)->toBe('succeeded')
        ->and(array_column($sheet->rows, $originalIndex))->toBe([4, 5])
        ->and(array_column($sheet->rows, $sheet->index('repeater:lines:new-amount')))->toBe(['', ''])
        ->and($sheet->headers[$originalIndex])->toBe('Lines: Amount');
    $properties[1]['name'] = 'Renamed supplier';
    $sheet->form->update(['properties' => $properties]);
    $fresh = $sheet->run($sheet->register(['lines' => [['category' => 'C', 'new-amount' => '7']]]));
    expect($fresh->state)->toBe('succeeded')
        ->and($sheet->rows[2][$originalIndex])->toBeNull()
        ->and($sheet->rows[2][$sheet->index('repeater:lines:new-amount')])->toBe(7);
});

it('blocks an incomplete or invalid frozen v1 schema without sending a partial projection', function (string $change) {
    $sheet = new LegacyFrozenSheet();
    $delivery = $sheet->register();
    $payload = $delivery->payload;
    if ($change === 'missing-root') {
        array_shift($payload['schema']['properties']);
    } else {
        $payload['schema']['properties'][0] = 'invalid-field-definition';
    }
    $delivery->update(['payload' => $payload]);
    $result = $sheet->run($delivery);
    expect($result->state)->toBe('blocked')->and($result->error_code)->toBe('legacy_payload_unprojectable')
        ->and($result->payload)->toBe($payload)->and($sheet->requests)->toBe([])->and($sheet->rows)->toBe([]);
})->with(['missing-root', 'invalid-field']);

it('checks the frozen v1 row count before an append rather than declaring a partial write uncertain', function () {
    $sheet = new LegacyFrozenSheet();
    $delivery = $sheet->register();
    $delivery->update(['expected_rows' => 3]);
    $result = $sheet->run($delivery);
    expect($result->state)->toBe('blocked')->and($result->error_code)->toBe('payload_unreadable')
        ->and($sheet->requests)->toBe([])->and($sheet->rows)->toBe([]);
});

it('projects locked archived roots captured at completion without copying them into current items', function (string $amount) {
    $sheet = new LegacyFrozenSheet();
    $originalIndex = $sheet->index('amount');
    $sheet->moveAmount();
    $sheet->manager()->syncHeaders();
    $delivery = $sheet->register([
        'amount' => $amount,
        'lines' => [['category' => 'A', 'amount' => '7'], ['category' => 'B', 'amount' => '8']],
    ]);
    $snapshot = $delivery->payload;
    expect(array_column($snapshot['schema']['properties'], 'id'))->not->toContain('amount')
        ->and($snapshot['schema']['removed_properties'][0]['id'])->toBe('amount');
    $archive = $sheet->form->fresh()->removed_properties;
    $archive[0] = array_replace($archive[0], ['type' => 'text', 'name' => 'Later archive definition']);
    $sheet->form->update(['removed_properties' => $archive]);
    FormSubmission::findOrFail($delivery->form_submission_id)->update(['data' => ['amount' => '999']]);

    $result = $sheet->run($delivery);
    expect($result->state)->toBe('succeeded')
        ->and(array_column($sheet->rows, $originalIndex))->toBe([(int) $amount, (int) $amount])
        ->and(array_column($sheet->rows, $sheet->index('repeater:lines:amount')))->toBe([7, 8])
        ->and($sheet->headers[$originalIndex])->toBe('Total')
        ->and($sheet->integration->fresh()->data->columns[$originalIndex]->id)->toBeNull()
        ->and($sheet->headers)->not->toContain('Later archive definition')
        ->and($sheet->form->fresh()->properties[0]['id'])->toBe('supplier');
})->with(['100', '0']);

it('does not revive unanswered archives or override an active root with an older same-id definition', function () {
    $sheet = new LegacyFrozenSheet(true);
    $properties = $sheet->form->properties;
    $oldAmount = $properties[0];
    $properties[0]['type'] = 'text';
    $sheet->form->update([
        'properties' => $properties,
        'removed_properties' => [$oldAmount, ['id' => 'unused', 'type' => 'text', 'name' => 'Do not revive']],
    ]);
    $result = $sheet->run($sheet->register([
        'amount' => '00123', 'lines' => [['category' => 'A', 'amount' => '7'], ['category' => 'B', 'amount' => '8']],
    ]));
    expect($result->state)->toBe('succeeded')
        ->and(array_column($sheet->rows, $sheet->index('amount')))->toBe(['00123', '00123'])
        ->and(array_column($sheet->rows, $sheet->index('repeater:lines:amount')))->toBe([7, 8])
        ->and($sheet->headers)->not->toContain('Do not revive');
});

it('does not consult todays archive when the saved schema has no definition for a locked root', function () {
    $sheet = new LegacyFrozenSheet();
    $sheet->moveAmount();
    $delivery = $sheet->register();
    $payload = $delivery->payload;
    $payload['schema']['removed_properties'] = [];
    $delivery->update(['payload' => $payload]);
    $result = $sheet->run($delivery);
    expect($result->state)->toBe('blocked')->and($result->error_code)->toBe('legacy_payload_unprojectable')
        ->and($result->payload)->toBe($payload)->and($sheet->rows)->toBe([])->and($sheet->requests)->toBe([]);
});

it('projects archived roots through v2 ownership without renaming their historical headers', function () {
    config(['sheets.receipts_enabled' => true, 'sheets.compatible_workers' => true]);
    $fixture = new SheetsProtocolFixture($this);
    $properties = $fixture->form->properties;
    $total = $properties[1];
    unset($properties[1]);
    $total['name'] = 'Old archived definition';
    $fixture->form->update(['properties' => array_values($properties), 'removed_properties' => [$total]]);
    $fixture->client->headers[2] = 'Bookkeeper total';
    $owner = $fixture->integration->fresh()->data->column_ownership->total->reservation_id;
    $delivery = $fixture->delivery();

    $fixture->deliver($delivery);
    expect($delivery->fresh()->state)->toBe('succeeded')
        ->and(array_column($fixture->client->rows, 2))->toBe([300, 300, 300])
        ->and($fixture->client->headers[2])->toBe('Bookkeeper total')
        ->and($fixture->integration->fresh()->data->column_ownership->total->reservation_id)->toBe($owner)
        ->and($fixture->client->headers)->not->toContain('Old archived definition');
});

it('blocks an archived v2 answer without original column ownership instead of creating a historical header', function () {
    config(['sheets.receipts_enabled' => true, 'sheets.compatible_workers' => true]);
    $fixture = new SheetsProtocolFixture($this);
    $fixture->form->update(['removed_properties' => [['id' => 'unowned-old-root', 'type' => 'number', 'name' => 'Do not revive']]]);
    $delivery = $fixture->delivery([...$fixture->answers(), 'unowned-old-root' => 42]);
    $headers = $fixture->client->headers;
    $metadata = $fixture->client->metadata;
    $fixture->deliver($delivery);
    expect($delivery->fresh()->state)->toBe('blocked')
        ->and($delivery->fresh()->error_code)->toBe('column_ownership_changed')
        ->and($fixture->client->rows)->toBe([])->and($fixture->client->batches)->toBe([])
        ->and($fixture->client->headers)->toBe($headers)->and($fixture->client->metadata)->toBe($metadata);
});

it('does not fall back to Formy links for archived uploads absent from the frozen Drive projection', function () {
    $sheet = new LegacyFrozenSheet();
    $sheet->form->update(['removed_properties' => [['id' => 'old-upload', 'type' => 'files', 'name' => 'Archived file']]]);
    $delivery = $sheet->register(['old-upload' => ['https://files.example.test/original.pdf']]);
    $payload = $delivery->payload;
    $policy = ['version' => 1, 'mode' => 'drive_file', 'file_sources' => []];
    $payload['attachments'] = $policy;
    $delivery->forceFill([
        'payload' => $payload,
        'attachment_projection' => ['version' => 1, 'policy_hash' => hash('sha256', json_encode($policy)), 'cells' => []],
    ]);
    expect(fn () => $sheet->manager()->frozenRows($delivery))
        ->toThrow(SheetsPreparationFailed::class, 'archived upload');
    expect($sheet->requests)->toBe([])->and($sheet->rows)->toBe([]);
});
