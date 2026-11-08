<?php

use App\Models\Integration\FormIntegration;
use App\Service\Forms\FormIntegrationDuplicator;
use App\Service\Integrations\Sheets\SheetsReceiptWriter;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\SheetsProtocolFixture;

require_once __DIR__ . '/../../../../Helpers/SheetsProtocolFixture.php';

function sheetsLinkSettingsFixture(object $test): array
{
    $fixture = new SheetsProtocolFixture($test, false);
    $test->actingAs($fixture->user);
    $source = FormIntegration::factory()->for($fixture->form)->for($fixture->integration->provider, 'provider')->create([
        'integration_id' => 'google_drive', 'status' => 'active',
        'data' => ['root_folder_name' => 'קבלות', 'folder_path' => '2026'],
    ]);

    return [$fixture, $source];
}

function sheetsLinkSave(object $test, SheetsProtocolFixture $fixture, array $data)
{
    return $test->putJson("/open/forms/{$fixture->form->id}/integrations/{$fixture->integration->id}", [
        'integration_id' => 'google_sheets', 'status' => 'active',
        'oauth_id' => $fixture->integration->oauth_id, 'data' => $data,
    ]);
}

beforeEach(function () {
    config([
        'sheets.receipts_enabled' => true, 'sheets.compatible_workers' => true, 'sheets.drive_links_enabled' => true,
        'google_drive.enabled' => true, 'google_drive.delivery_receipts_enabled' => true,
    ]);
    Queue::fake();
    Notification::fake();
    Http::preventStrayRequests();
});

it('persists an explicit source and adopts the same file/tab without deleting or rewriting columns', function (string $mode) {
    [$fixture, $source] = sheetsLinkSettingsFixture($this);
    $before = (array) $fixture->integration->data;
    $headers = $fixture->client->headers;
    $fixture->client->rows = [array_fill(0, count($headers), 'historical-value')];
    sheetsLinkSave($this, $fixture, [
        'attachment_link_mode' => $mode, 'drive_integration_id' => $source->id,
    ])->assertOk()->assertJsonPath('form_integration.data.attachment_link_mode', $mode)
        ->assertJsonPath('form_integration.data.drive_integration_id', $source->id)
        ->assertJsonPath('form_integration.sheets_capabilities.drive_links', true);
    $current = $fixture->integration->fresh();
    expect($current->getRawOriginal('integration_id'))->toBe('google_sheets_v2')
        ->and($current->data->spreadsheet_id)->toBe($before['spreadsheet_id'])
        ->and($current->data->sheet_id)->toBe(0)
        ->and($current->data->row_mode)->toBe('items')
        ->and($current->data->technical_columns_removed)->toBeFalse()
        ->and($current->data->protocol_setup_state)->toBe('pending');

    app(SheetsReceiptWriter::class)->syncLayout($current);
    expect($fixture->client->headers)->toBe($headers)
        ->and($fixture->client->rows)->toBe([array_fill(0, count($headers), 'historical-value')])
        ->and(json_encode($fixture->client->batches))->not->toContain('deleteDimension', 'appendCells', 'formulaValue')
        ->and($current->fresh()->data->protocol_setup_state)->toBe('ready');
    $this->getJson("/open/forms/{$fixture->form->id}/integrations")
        ->assertOk()->assertJsonFragment(['attachment_link_mode' => $mode, 'drive_integration_id' => $source->id]);
})->with(['drive_file', 'drive_folder']);

it('requires explicit selection even when there are several eligible sources', function () {
    [$fixture, $source] = sheetsLinkSettingsFixture($this);
    $second = $source->replicate();
    $second->save();
    sheetsLinkSave($this, $fixture, ['attachment_link_mode' => 'drive_file'])
        ->assertUnprocessable()->assertJsonValidationErrors('data.drive_integration_id');
    $response = $this->getJson("/open/forms/{$fixture->form->id}/integrations/google-sheets/link-options")->assertOk();
    expect($response->json('sources'))->toHaveCount(2)
        ->and($response->json('sources.0.account_label'))->toBe($source->provider->email)
        ->and($response->json('sources.0.folder_label'))->toBe('קבלות');
});

it('rejects foreign-form, foreign-workspace and inactive Drive bindings', function (string $kind) {
    [$fixture, $source] = sheetsLinkSettingsFixture($this);
    if ($kind === 'inactive') {
        $source->update(['status' => 'inactive']);
    } else {
        $owner = $kind === 'workspace' ? $this->createUser() : $fixture->user;
        $workspace = $kind === 'workspace' ? $this->createUserWorkspace($owner) : $fixture->form->workspace;
        $foreign = $this->createForm($owner, $workspace);
        $source = $source->replicate();
        $source->form_id = $foreign->id;
        $source->save();
    }
    sheetsLinkSave($this, $fixture, [
        'attachment_link_mode' => 'drive_file', 'drive_integration_id' => $source->id,
    ])->assertUnprocessable()->assertJsonValidationErrors('data.drive_integration_id');
    expect($fixture->integration->fresh()->getRawOriginal('integration_id'))->toBe('google_sheets');
})->with(['form', 'workspace', 'inactive']);

it('does not expose the private source inventory to another tenant', function () {
    [$fixture] = sheetsLinkSettingsFixture($this);
    $this->actingAs($this->createUser());
    $this->getJson("/open/forms/{$fixture->form->id}/integrations/google-sheets/link-options")->assertForbidden();
});

it('keeps default Formy settings valid while rejecting new Drive choices when disabled', function () {
    [$fixture, $source] = sheetsLinkSettingsFixture($this);
    config(['sheets.drive_links_enabled' => false]);
    sheetsLinkSave($this, $fixture, ['attachment_link_mode' => 'formy'])->assertOk();
    sheetsLinkSave($this, $fixture, [
        'attachment_link_mode' => 'drive_file', 'drive_integration_id' => $source->id,
    ])->assertUnprocessable()->assertJsonValidationErrors('data.attachment_link_mode');
    expect($fixture->integration->fresh()->getRawOriginal('integration_id'))->toBe('google_sheets');
});

it('preserves an adopted choice when an older client saves unrelated settings', function () {
    [$fixture, $source] = sheetsLinkSettingsFixture($this);
    sheetsLinkSave($this, $fixture, [
        'attachment_link_mode' => 'drive_folder', 'drive_integration_id' => $source->id,
    ])->assertOk();
    config(['sheets.drive_links_enabled' => false]);
    sheetsLinkSave($this, $fixture, ['item_header_style' => 'field'])->assertOk()
        ->assertJsonPath('form_integration.data.attachment_link_mode', 'drive_folder')
        ->assertJsonPath('form_integration.data.drive_integration_id', $source->id);
    expect($fixture->integration->fresh()->getRawOriginal('integration_id'))->toBe('google_sheets_v2');
});

it('defers adoption when a legacy delivery may already have appended', function () {
    [$fixture, $source] = sheetsLinkSettingsFixture($this);
    $delivery = $fixture->delivery();
    $delivery->update(['state' => 'uncertain']);
    sheetsLinkSave($this, $fixture, [
        'attachment_link_mode' => 'drive_file', 'drive_integration_id' => $source->id,
    ])->assertUnprocessable()->assertJsonValidationErrors('data.attachment_link_mode');
    expect($fixture->integration->fresh()->getRawOriginal('integration_id'))->toBe('google_sheets')
        ->and($fixture->client->batches)->toBe([]);
});

it('copies an opted-in connection inactive without the source binding or external destination', function () {
    [$fixture, $source] = sheetsLinkSettingsFixture($this);
    sheetsLinkSave($this, $fixture, [
        'attachment_link_mode' => 'drive_folder', 'drive_integration_id' => $source->id,
    ])->assertOk();
    $copy = $fixture->form->replicate();
    $copy->save();
    $result = app(FormIntegrationDuplicator::class)->duplicate($fixture->form, $copy);
    $copied = $copy->integrations()->where('integration_id', 'google_sheets_v2')->firstOrFail();
    expect($copied->status)->toBe('inactive')
        ->and($copied->oauth_id)->toBeNull()
        ->and($copied->data->attachment_link_mode)->toBe('drive_folder')
        ->and($copied->data->drive_integration_id)->toBeNull()
        ->and($copied->data->drive_source_needs_configuration)->toBeTrue()
        ->and((array) $copied->data)->not->toHaveKeys(['spreadsheet_id', 'sheet_id', 'url', 'columns', 'column_ownership'])
        ->and($result['deactivated'])->toContain('google_sheets')
        ->and($result['skipped'])->toContain('google_drive');
    $this->putJson("/open/forms/{$copy->id}/integrations/{$copied->id}/status", ['status' => 'active'])
        ->assertUnprocessable()->assertJsonValidationErrors('data.drive_integration_id');
    Http::assertNothingSent();
});

it('lets the owner explicitly configure a copied connection without reusing its original target or Drive binding', function () {
    [$fixture, $source] = sheetsLinkSettingsFixture($this);
    sheetsLinkSave($this, $fixture, [
        'attachment_link_mode' => 'drive_folder', 'drive_integration_id' => $source->id,
    ])->assertOk();
    $original = $fixture->integration->fresh()->getAttributes();
    $copy = $fixture->form->replicate();
    $copy->save();
    app(FormIntegrationDuplicator::class)->duplicate($fixture->form, $copy);
    $copied = $copy->integrations()->where('integration_id', 'google_sheets_v2')->firstOrFail();
    $this->getJson("/open/forms/{$copy->id}/integrations")->assertOk()
        ->assertJsonPath('0.sheets_capabilities.configure_copy', true);
    $newSource = $source->replicate();
    $newSource->form_id = $copy->id;
    $newSource->save();
    $this->putJson("/open/forms/{$copy->id}/integrations/{$copied->id}", [
        'integration_id' => 'google_sheets', 'status' => 'active',
        'oauth_id' => $fixture->integration->oauth_id,
        'data' => [
            'mode' => 'new', 'row_mode' => 'items', 'repeater_field_id' => 'lines',
            'attachment_link_mode' => 'drive_folder', 'drive_integration_id' => $newSource->id,
        ],
    ])->assertOk()->assertJsonPath('form_integration.sheets_capabilities.configure_copy', false)
        ->assertJsonPath('form_integration.data.drive_source_needs_configuration', false)
        ->assertJsonPath('form_integration.data.drive_integration_id', $newSource->id)
        ->assertJsonPath('form_integration.data.attachment_link_mode', 'drive_folder')
        ->assertJsonPath('form_integration.data.setup_status', 'pending');
    expect((int) $copied->fresh()->oauth_id)->toBe((int) $fixture->integration->oauth_id)
        ->and((array) $copied->fresh()->data)->not->toHaveKeys(['spreadsheet_id', 'sheet_id', 'url'])
        ->and($fixture->integration->fresh()->getAttributes())->toBe($original);
    Http::assertNothingSent();
});

it('does not unlock an existing destination using a client-supplied copy flag', function () {
    [$fixture] = sheetsLinkSettingsFixture($this);
    $before = (array) $fixture->integration->data;
    sheetsLinkSave($this, $fixture, [
        'drive_source_needs_configuration' => true, 'mode' => 'new', 'spreadsheet_id' => 'another-file',
    ])->assertOk()->assertJsonPath('form_integration.sheets_capabilities.configure_copy', false);
    expect($fixture->integration->fresh()->data->spreadsheet_id)->toBe($before['spreadsheet_id'])
        ->and($fixture->integration->fresh()->data->sheet_id)->toBe(0);
});

it('does not mutate any existing connection merely because the gate is enabled', function () {
    [$fixture] = sheetsLinkSettingsFixture($this);
    $before = $fixture->integration->fresh()->getAttributes();
    $this->getJson("/open/forms/{$fixture->form->id}/integrations/google-sheets/link-options")->assertOk();
    expect($fixture->integration->fresh()->getAttributes())->toBe($before)
        ->and($fixture->client->batches)->toBe([]);
});

it('rejects unsupported Google Tables before changing a working Formy connection', function () {
    [$fixture, $source] = sheetsLinkSettingsFixture($this);
    $fixture->client->tables = [['tableId' => 'synthetic-table']];
    $before = $fixture->integration->fresh()->getAttributes();
    sheetsLinkSave($this, $fixture, [
        'attachment_link_mode' => 'drive_file', 'drive_integration_id' => $source->id,
    ])->assertUnprocessable()->assertJsonValidationErrors('data.attachment_link_mode');
    expect($fixture->integration->fresh()->getAttributes())->toBe($before)
        ->and($fixture->client->batches)->toBe([]);
});
