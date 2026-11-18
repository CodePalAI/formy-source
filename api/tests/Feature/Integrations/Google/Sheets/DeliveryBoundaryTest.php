<?php

use App\Events\Forms\FormSubmitted;
use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Data\SpreadsheetTarget;
use App\Integrations\Handlers\GoogleDriveIntegration;
use App\Jobs\Integrations\DeliverSheetsItemRowsJob;
use App\Listeners\Forms\NotifyFormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use App\Models\OAuthProvider;
use App\Service\Storage\FileUploadPathService;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;

/**
 * The invoice arrives once, however many budget lines it is split into.
 *
 * This is the half of the customer's request that is easiest to break and
 * hardest to notice: the spreadsheet is supposed to gain a row per line item,
 * and everything else — the file in Drive, the email, the webhook — is supposed
 * to stay at exactly one. Three copies of a scanned invoice in a Drive folder
 * is not a cosmetic defect; it is the kind of mess a bookkeeper spends an
 * afternoon undoing, and they would reasonably stop using the feature.
 *
 * Nothing here tests the fan-out itself. It tests the boundary around it.
 */
beforeEach(function () {
    Queue::fake();
    Storage::fake();
    Http::preventStrayRequests();

    // Both are behind deployment flags that are off by default in tests.
    config(['google_drive.enabled' => true, 'morning.enabled' => true]);

    Http::fake([
        'https://www.googleapis.com/drive/v3/files*' => function (Request $request) {
            return $request->method() === 'GET'
                ? Http::response(['files' => []])
                : Http::response(['id' => 'folder-1']);
        },
        'https://www.googleapis.com/upload/drive/v3/files*' => Http::response([
            'id' => 'file-id',
            'webViewLink' => 'https://drive.google.com/file/d/file-id/view',
        ]),
        '*' => Http::response([], 200),
    ]);
});

/** A form that collects one file alongside a repeatable set of budget lines. */
function boundaryForm($test): array
{
    $user = $test->actingAsTierUser('pro');
    $workspace = $test->createUserWorkspace($user);
    $form = $test->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'supplier', 'name' => 'ספק', 'type' => 'text'],
            ['id' => 'invoice', 'name' => 'חשבונית', 'type' => 'files'],
            [
                'id' => 'lines',
                'name' => 'סעיפים תקציביים',
                'type' => 'repeater',
                'repeater' => ['fields' => [
                    ['id' => 'budget', 'name' => 'סעיף', 'type' => 'text'],
                    ['id' => 'amount', 'name' => 'סכום', 'type' => 'number'],
                ]],
            ],
        ],
    ]);

    // The upload has to exist on disk, or the handler skips it for a reason
    // that has nothing to do with what these tests are about.
    Storage::put(FileUploadPathService::getFileUploadPath($form->id, 'invoice-4471.pdf'), 'contents');

    return [$form->fresh(), OAuthProvider::factory()->for($user)->create()];
}

/** The customer's actual shape: one invoice, three budget lines. */
function splitInvoiceAnswers(): array
{
    return [
        'supplier' => 'מרכז החינוך',
        'invoice' => ['invoice-4471.pdf'],
        'lines' => [
            ['budget' => 'א', 'amount' => 100],
            ['budget' => 'ב', 'amount' => 100],
            ['budget' => 'ג', 'amount' => 100],
        ],
    ];
}

function boundaryUploadCount(): int
{
    return collect(Http::recorded())
        ->map(fn ($pair) => $pair[0])
        ->filter(fn (Request $request) => str_starts_with(
            $request->url(),
            'https://www.googleapis.com/upload/drive/v3/files',
        ))
        ->count();
}

function boundarySheetsIntegration($form, $provider, string $rowMode): FormIntegration
{
    return FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            'integration_id' => 'google_sheets',
            'status' => FormIntegration::STATUS_ACTIVE,
            'data' => SpreadsheetData::from([
                'url' => 'https://google.com',
                'spreadsheet_id' => 'sp_boundary',
                'row_mode' => $rowMode,
                'repeater_field_id' => $rowMode === SpreadsheetTarget::ROW_MODE_ITEMS ? 'lines' : null,
                'columns' => [],
            ]),
        ]);
}

it('uploads the invoice once, not once per budget line', function () {
    [$form, $provider] = boundaryForm($this);

    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            'integration_id' => 'google_drive',
            'status' => FormIntegration::STATUS_ACTIVE,
            'data' => ['root_folder_name' => 'קבצים'],
        ]);

    $handler = new GoogleDriveIntegration(
        new FormSubmitted($form, splitInvoiceAnswers()),
        $integration,
        FormIntegration::getIntegration('google_drive'),
    );

    $handler->handle();

    expect(boundaryUploadCount())->toBe(1);
});

it('does not treat a repeatable group as a place files could hide', function () {
    [$form, $provider] = boundaryForm($this);

    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            'integration_id' => 'google_drive',
            'status' => FormIntegration::STATUS_ACTIVE,
            'data' => ['root_folder_name' => 'קבצים'],
        ]);

    // Entries are maps, not filenames. Reading them as uploads would send
    // Drive a request for a file named `Array`.
    $handler = new GoogleDriveIntegration(
        new FormSubmitted($form, [
            'supplier' => 'ספק',
            'lines' => [['budget' => 'א'], ['budget' => 'ב']],
        ]),
        $integration,
        FormIntegration::getIntegration('google_drive'),
    );

    $handler->handle();

    expect(boundaryUploadCount())->toBe(0);
});

it('hands an item-row spreadsheet to its own runner and nothing else', function () {
    [$form, $provider] = boundaryForm($this);
    boundarySheetsIntegration($form, $provider, SpreadsheetTarget::ROW_MODE_ITEMS);

    (new NotifyFormSubmission())->handle(new FormSubmitted($form->fresh(), splitInvoiceAnswers()));

    // The generic listener re-runs every integration from scratch on retry.
    // For a connection that turns one response into three rows of money, one
    // retry is six rows, so it must not be reached from here at all.
    Http::assertNothingSent();
    expect(FormIntegrationsEvent::query()->count())->toBe(0);
});

it('still delivers a one-row-per-response spreadsheet the way it always has', function () {
    [$form, $provider] = boundaryForm($this);
    boundarySheetsIntegration($form, $provider, SpreadsheetTarget::ROW_MODE_SUBMISSION);

    (new NotifyFormSubmission())->handle(new FormSubmitted($form->fresh(), splitInvoiceAnswers()));

    // The split is opt-in per connection. An owner who never asked for it must
    // not have their delivery quietly rerouted through new machinery, so the
    // generic path still has to reach this connection and record what it did.
    expect(FormIntegrationsEvent::query()->count())->toBeGreaterThan(0);
});

it('runs Drive from the generic path even when a spreadsheet has its own runner', function () {
    [$form, $provider] = boundaryForm($this);
    boundarySheetsIntegration($form, $provider, SpreadsheetTarget::ROW_MODE_ITEMS);

    FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            'integration_id' => 'google_drive',
            'status' => FormIntegration::STATUS_ACTIVE,
            'data' => ['root_folder_name' => 'קבצים'],
        ]);

    (new NotifyFormSubmission())->handle(new FormSubmitted($form->fresh(), splitInvoiceAnswers()));

    // Taking the spreadsheet out of the generic path must not take the file
    // with it: the two answer different halves of the same submission.
    expect(boundaryUploadCount())->toBe(1);
});

it('leaves Drive alone when the delivery job runs', function () {
    [$form, $provider] = boundaryForm($this);
    boundarySheetsIntegration($form, $provider, SpreadsheetTarget::ROW_MODE_ITEMS);

    FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            'integration_id' => 'google_drive',
            'status' => FormIntegration::STATUS_ACTIVE,
            'data' => ['root_folder_name' => 'קבצים'],
        ]);

    // A delivery id that no longer exists — a row already settled and pruned,
    // or a message redelivered after the sweep cleaned up. Whatever the job
    // does with it, the file is not its business.
    (new DeliverSheetsItemRowsJob(0))->handle(
        app(\App\Service\Integrations\Sheets\SheetsItemRowWriter::class),
        app(\App\Service\Integrations\Sheets\SheetsDeliveryTelemetry::class),
        app(\App\Service\Integrations\Sheets\SheetsDeliveryAlerter::class),
    );

    expect(boundaryUploadCount())->toBe(0);
});

it('keeps an integration that owns its runner out of the generic path', function () {
    [$form, $provider] = boundaryForm($this);

    // Morning issues accounting documents, which cannot be un-issued. Its
    // exclusion predates the split and must survive it.
    expect(FormIntegration::getIntegration('morning')['dedicated_runner'] ?? false)->toBeTrue();
});
