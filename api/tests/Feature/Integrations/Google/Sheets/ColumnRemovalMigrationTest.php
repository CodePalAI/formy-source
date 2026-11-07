<?php

use App\Integrations\Google\Sheets\SheetsPreparationFailed;
use App\Models\Integration\SheetsColumnMigration;
use App\Models\Integration\SheetsMetadataReservation;
use App\Models\Integration\FormIntegration;
use App\Service\Integrations\Sheets\SheetsColumnRemoval;
use App\Service\Integrations\Sheets\SheetsDeliveryRegistrar;
use App\Service\Integrations\Sheets\SheetsProtocol;
use App\Service\Integrations\Sheets\SheetsReceiptReconciler;
use Google\Service\Exception as GoogleServiceException;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\SheetsProtocolFixture;

require_once __DIR__ . '/../../../../Helpers/SheetsProtocolFixture.php';

beforeEach(function () {
    Queue::fake();
    Notification::fake();
    config(['sheets.receipts_enabled' => true, 'sheets.column_removal_enabled' => true, 'sheets.compatible_workers' => true]);
});

function migrateSyntheticColumns(SheetsProtocolFixture $fixture): SheetsColumnMigration
{
    $removal = app(SheetsColumnRemoval::class);
    $preflight = $removal->preflight($fixture->integration->fresh());

    return $removal->remove($fixture->integration->fresh(), $fixture->user->id, $preflight['confirmation']);
}

it('physically removes only the two columns in the same file and gid-zero tab', function () {
    $fixture = new SheetsProtocolFixture($this, false);
    $existing = $fixture->delivery();
    $existing->update(['state' => 'succeeded', 'confirmed_rows' => 3]);
    $existing->clearPayload();
    $fixture->client->rows = [
        ['date', $existing->response_ref, 1, 'old business', 300, 'א', 100, -100, '=CUSTOM()'],
        ['date', $existing->response_ref, 2, 'old business', 300, 'ב', 100, -100, 'manual note'],
        ['date', $existing->response_ref, 3, 'old business', 300, 'ג', 100, -100, ''],
    ];
    $fixture->client->formats[8] = ['backgroundColor' => ['red' => 0.3]];
    $pending = $fixture->delivery();
    $frozen = $pending->payload['answers'];
    $migration = migrateSyntheticColumns($fixture);
    $integration = $fixture->integration->fresh();

    expect($migration->state)->toBe('completed')
        ->and($integration->data->spreadsheet_id)->toBe('synthetic-only')
        ->and($integration->data->sheet_id)->toBe(0)
        ->and($integration->data->technical_columns_removed)->toBeTrue()
        ->and($integration->data->show_technical_columns)->toBeFalse()
        ->and($integration->getRawOriginal('integration_id'))->toBe(SheetsProtocol::INTEGRATION_ID)
        ->and($integration->integration_id)->toBe('google_sheets')
        ->and($fixture->client->headers)->not->toContain('מזהה תגובה', 'מספר פריט')
        ->and($fixture->client->rows[0])->toBe(['date', 'old business', 300, 'א', 100, -100, '=CUSTOM()'])
        ->and($fixture->client->formats[6])->toBe(['backgroundColor' => ['red' => 0.3]])
        ->and($fixture->client->appendCount())->toBe(0)
        ->and($fixture->client->removalCount())->toBe(1)
        ->and($pending->fresh()->payload['answers'])->toBe($frozen)
        ->and($pending->fresh()->payload['version'])->toBe(2)
        ->and($existing->fresh()->state)->toBe('succeeded');

    $fixture->deliver($pending->fresh());
    $fixture->deliver($existing->fresh());
    expect($fixture->client->rows)->toHaveCount(6)
        ->and($fixture->client->appendCount())->toBe(1)
        ->and($pending->fresh()->state)->toBe('succeeded');
});

it('fences claims while still registering first completions during removal', function () {
    $fixture = new SheetsProtocolFixture($this, false);
    $before = $fixture->delivery();
    $during = null;
    $fixture->client->beforeBatch = function () use ($fixture, $before, &$during) {
        expect($before->fresh()->claim())->toBeNull();
        $during = $fixture->delivery();
        expect($during->protocol_version)->toBe(2)->and($during->claim())->toBeNull();
    };
    $migration = migrateSyntheticColumns($fixture);
    expect($migration->state)->toBe('completed')
        ->and($during)->not->toBeNull()
        ->and($during->fresh()->layout_generation)->toBe(2)
        ->and($before->fresh()->layout_generation)->toBe(2);
});

it('defers legacy uncertainty without dropping its evidence or replaying responses', function () {
    $fixture = new SheetsProtocolFixture($this, false);
    $uncertain = $fixture->delivery();
    $uncertain->update(['state' => 'uncertain']);
    $uncertain->clearPayload();
    $pending = $fixture->delivery();
    $migration = migrateSyntheticColumns($fixture);

    expect($migration->state)->toBe('deferred')
        ->and($migration->error_code)->toBe('legacy_delivery_unsettled')
        ->and($fixture->client->batches)->toBe([])
        ->and($pending->fresh()->claim())->toBeNull()
        ->and($uncertain->fresh()->requeue())->toBeFalse();
    app(SheetsColumnRemoval::class)->cancel($fixture->integration->fresh());
    expect($fixture->integration->fresh()->getRawOriginal('integration_id'))->toBe('google_sheets')
        ->and($pending->fresh()->claim())->not->toBeNull()
        ->and($uncertain->fresh()->state)->toBe('uncertain');
});

it('defers old unprojectable envelopes rather than applying the current form schema', function () {
    $fixture = new SheetsProtocolFixture($this, false);
    $delivery = $fixture->delivery();
    $payload = $delivery->payload;
    unset($payload['schema']);
    $delivery->update(['payload' => $payload]);
    $migration = migrateSyntheticColumns($fixture);

    expect($migration->state)->toBe('deferred')
        ->and($migration->error_code)->toBe('legacy_payload_unprojectable')
        ->and($fixture->client->batches)->toBe([])
        ->and($delivery->fresh()->payload)->toBe($payload);
});

it('recovers remote success after a lost acknowledgement without another delete request', function () {
    $fixture = new SheetsProtocolFixture($this, false);
    $fixture->client->afterCommitFailure = new RuntimeException('Synthetic migration acknowledgement lost');
    $migration = migrateSyntheticColumns($fixture);
    expect($migration->state)->toBe('uncertain')
        ->and($fixture->integration->fresh()->data->technical_columns_removed)->toBeFalse()
        ->and($fixture->client->removalCount())->toBe(1);

    $recovered = app(SheetsColumnRemoval::class)->recover($fixture->integration->fresh());
    expect($recovered->state)->toBe('completed')
        ->and($fixture->integration->fresh()->data->technical_columns_removed)->toBeTrue()
        ->and($fixture->client->removalCount())->toBe(1);
    expect(app(SheetsReceiptReconciler::class)->cleanup())->toBe(1);
});

it('leaves a missing migration marker uncertain and refuses cancellation or redispatch', function () {
    $fixture = new SheetsProtocolFixture($this, false);
    $fixture->client->beforeCommitFailure = new RuntimeException('Synthetic in-flight request');
    $migration = migrateSyntheticColumns($fixture);
    $removal = app(SheetsColumnRemoval::class);
    expect($migration->state)->toBe('uncertain')
        ->and($removal->recover($fixture->integration->fresh())->error_code)->toBe('migration_marker_absent');
    expect(fn () => $removal->cancel($fixture->integration->fresh()))->toThrow(SheetsPreparationFailed::class)
        ->and(fn () => migrateSyntheticColumns($fixture))->toThrow(SheetsPreparationFailed::class)
        ->and($fixture->client->removalCount())->toBe(1)
        ->and(app(SheetsReceiptReconciler::class)->cleanup())->toBe(0);
});

it('allows a fresh explicit confirmation after a definitive atomic rejection', function () {
    $fixture = new SheetsProtocolFixture($this, false);
    $fixture->client->beforeCommitFailure = new GoogleServiceException('Synthetic rejected delete', 400);
    $migration = migrateSyntheticColumns($fixture);
    $firstReceipt = $migration->receipt_id;
    expect($migration->state)->toBe('deferred')
        ->and(SheetsMetadataReservation::findOrFail($firstReceipt)->state)->toBe('rejected')
        ->and($fixture->client->headers)->toContain('מזהה תגובה', 'מספר פריט');
    $retry = migrateSyntheticColumns($fixture);
    expect($retry->state)->toBe('completed')->and($retry->receipt_id)->not->toBe($firstReceipt);
});

it('stops when a collaborator changes structure after confirmation', function () {
    $fixture = new SheetsProtocolFixture($this, false);
    $removal = app(SheetsColumnRemoval::class);
    $preflight = $removal->preflight($fixture->integration);
    $fixture->client->headers[3] = 'Collaborator edit';
    expect(fn () => $removal->remove($fixture->integration, $fixture->user->id, $preflight['confirmation']))
        ->toThrow(SheetsPreparationFailed::class)
        ->and($fixture->client->batches)->toBe([]);
});

it('requires review when a collaborator edits after remote deletion but before local activation', function () {
    $fixture = new SheetsProtocolFixture($this, false);
    $fixture->client->afterCommit = fn ($grid) => $grid->headers[1] = 'Collaborator rename';
    $migration = migrateSyntheticColumns($fixture);

    expect($migration->state)->toBe('review')
        ->and($fixture->integration->fresh()->data->technical_columns_removed)->toBeFalse()
        ->and($fixture->client->removalCount())->toBe(1);
    app(SheetsColumnRemoval::class)->recover($fixture->integration->fresh());
    expect($fixture->client->removalCount())->toBe(1);
});

it('never repairs a manually deleted tracking column', function () {
    $fixture = new SheetsProtocolFixture($this, false);
    array_splice($fixture->client->headers, 1, 1);
    expect(fn () => migrateSyntheticColumns($fixture))->toThrow(SheetsPreparationFailed::class)
        ->and($fixture->client->batches)->toBe([]);
});

it('refuses custom values or formulas in the positively identified tracking columns', function () {
    $fixture = new SheetsProtocolFixture($this, false);
    $fixture->client->rows[] = ['date', '=MANUAL()', 1, 'untouched'];
    expect(fn () => migrateSyntheticColumns($fixture))->toThrow(SheetsPreparationFailed::class)
        ->and($fixture->client->batches)->toBe([]);
});

it('does not replay edits or auto-convert existing connections when gates are enabled', function () {
    $fixture = new SheetsProtocolFixture($this, false);
    $delivery = $fixture->delivery();
    $registrar = app(SheetsDeliveryRegistrar::class);
    expect($registrar->register($fixture->form, $fixture->answers(), $delivery->form_submission_id, true, false))->toBe([])
        ->and($fixture->integration->fresh()->getRawOriginal('integration_id'))->toBe('google_sheets')
        ->and(SheetsColumnMigration::count())->toBe(0)
        ->and($fixture->client->batches)->toBe([]);
});

it('gates destructive endpoints and enforces form ownership before reading Google', function () {
    $fixture = new SheetsProtocolFixture($this, false);
    $route = '/open/forms/' . $fixture->form->id . '/integrations/' . $fixture->integration->id . '/sheets-columns';
    $this->actingAs($fixture->user);
    config(['sheets.column_removal_enabled' => false]);
    $this->getJson($route . '/preflight')->assertStatus(409)->assertJsonPath('code', 'column_removal_unavailable');
    $this->actingAs($this->createUser());
    $this->getJson($route . '/preflight')->assertForbidden();
    expect($fixture->client->snapshotCount)->toBe(0);
});

it('requires the exact saved destination and formula acknowledgment on the owner endpoint', function () {
    $fixture = new SheetsProtocolFixture($this, false);
    $route = '/open/forms/' . $fixture->form->id . '/integrations/' . $fixture->integration->id . '/sheets-columns';
    $this->actingAs($fixture->user);
    $preflight = $this->getJson($route . '/preflight')->assertOk()->json('preflight');
    $confirmation = [
        'confirmation' => $preflight['confirmation'], 'spreadsheet_id' => $preflight['spreadsheet_id'],
        'sheet_id' => 0,
    ];
    $this->postJson($route . '/remove', $confirmation)->assertUnprocessable()->assertJsonValidationErrors('acknowledge_formulas');
    $this->postJson($route . '/remove', [...$confirmation, 'sheet_id' => 9, 'acknowledge_formulas' => true])->assertStatus(409);
    expect($fixture->client->batches)->toBe([]);
    $this->postJson($route . '/remove', [...$confirmation, 'acknowledge_formulas' => true])
        ->assertOk()->assertJsonPath('form_integration.data.technical_columns_removed', true)
        ->assertJsonPath('form_integration.integration_id', 'google_sheets');
    expect($fixture->client->removalCount())->toBe(1);
});

it('names the manageable shared connection without removing columns or changing paused connections', function ($status, $sheetId) {
    $fixture = new SheetsProtocolFixture($this, false);
    $otherForm = $this->createForm($fixture->user, $fixture->form->workspace, ['title' => 'Another connected form']);
    $other = $fixture->integration->replicate();
    $other->form_id = $otherForm->id;
    $other->status = $status;
    $other->data = [...(array) $other->data, 'sheet_id' => $sheetId];
    $other->save();
    $fixture->integration->update(['status' => 'inactive']);
    $this->actingAs($fixture->user);

    $this->getJson("/open/forms/{$fixture->form->id}/integrations/{$fixture->integration->id}/sheets-columns/preflight")
        ->assertStatus(409)->assertJsonPath('code', 'shared_tab')
        ->assertJsonPath('sharing_connections', [[
            'id' => $other->id,
            'form_slug' => $otherForm->slug,
            'form_title' => $otherForm->title,
            'status' => $status,
        ]]);
    expect($fixture->client->snapshotCount)->toBe(0)
        ->and($fixture->client->batches)->toBe([])
        ->and($fixture->integration->fresh()->status)->toBe('inactive')
        ->and($other->fresh()->status)->toBe($status)
        ->and(SheetsColumnMigration::count())->toBe(0);
})->with([
    'active, first tab' => ['active', 0],
    'paused, first tab' => ['inactive', 0],
    'legacy, unknown tab' => ['active', null],
]);

it('keeps the shared-tab guard but never reveals connections outside the workspace or management permission', function ($outsideWorkspace) {
    $fixture = new SheetsProtocolFixture($this, false);
    $otherUser = $outsideWorkspace ? $this->createUser() : $fixture->user;
    $workspace = $outsideWorkspace ? $this->createUserWorkspace($otherUser) : $fixture->form->workspace;
    $otherForm = $this->createForm($otherUser, $workspace, ['title' => 'Private connected form']);
    $other = $fixture->integration->replicate();
    $other->form_id = $otherForm->id;
    $other->save();
    if (!$outsideWorkspace) {
        \Illuminate\Support\Facades\Gate::before(function ($user, $ability, $arguments) use ($otherForm) {
            if ($ability === 'manageIntegrations' && ($arguments[0]->id ?? null) === $otherForm->id) {
                return false;
            }
        });
    }
    $this->actingAs($fixture->user);
    $response = $this->getJson("/open/forms/{$fixture->form->id}/integrations/{$fixture->integration->id}/sheets-columns/preflight")
        ->assertStatus(409)->assertJsonPath('code', 'shared_tab')
        ->assertJsonPath('sharing_connections', []);
    expect($response->getContent())->not->toContain('Private connected form', $otherForm->slug)
        ->and($fixture->client->snapshotCount)->toBe(0)
        ->and($fixture->client->batches)->toBe([]);
})->with([true, false]);

it('does not report deleted connections or connections to another tab as sharing', function () {
    $fixture = new SheetsProtocolFixture($this, false);
    $deleted = $fixture->integration->replicate();
    $deleted->deleted_at = now();
    $deleted->save();
    $anotherTab = $fixture->integration->replicate();
    $anotherTab->data = [...(array) $anotherTab->data, 'sheet_id' => 7];
    $anotherTab->save();
    $this->actingAs($fixture->user);
    $this->getJson("/open/forms/{$fixture->form->id}/integrations/{$fixture->integration->id}/sheets-columns/preflight")->assertOk();
    expect($fixture->client->batches)->toBe([]);
});

it('fences stale migration preparation after an owner cancels and starts a new generation', function () {
    $fixture = new SheetsProtocolFixture($this, false);
    $removal = app(SheetsColumnRemoval::class);
    $fixture->client->onSnapshot = function ($grid, $count) use ($fixture, $removal) {
        if ($count !== 3) {
            return;
        }
        $grid->onSnapshot = null;
        $removal->cancel($fixture->integration->fresh());
        expect(migrateSyntheticColumns($fixture)->state)->toBe('completed');
    };
    $migration = migrateSyntheticColumns($fixture);
    expect($migration->state)->toBe('completed')
        ->and($migration->generation)->toBe(3)
        ->and($fixture->client->removalCount())->toBe(1)
        ->and($fixture->integration->fresh()->data->technical_columns_removed)->toBeTrue();
});

it('prevents duplicate requests while an earlier prepared migration still owns the operation', function () {
    $fixture = new SheetsProtocolFixture($this, false);
    $fixture->client->onSnapshot = function ($grid, $count) use ($fixture) {
        if ($count !== 4) {
            return;
        }
        $grid->onSnapshot = null;
        expect(fn () => migrateSyntheticColumns($fixture))->toThrow(SheetsPreparationFailed::class);
    };
    expect(migrateSyntheticColumns($fixture)->state)->toBe('completed')
        ->and($fixture->client->removalCount())->toBe(1);
});

it('preserves the version discriminator and removed layout across ordinary settings saves', function () {
    $fixture = new SheetsProtocolFixture($this);
    $this->actingAs($fixture->user);
    $route = '/open/forms/' . $fixture->form->id . '/integrations/' . $fixture->integration->id;
    $this->putJson($route, [
        'integration_id' => 'google_sheets', 'oauth_id' => $fixture->integration->oauth_id,
        'status' => 'active', 'data' => [
            'delivery_protocol' => 1, 'layout_generation' => 1, 'technical_columns_removed' => false,
            'column_ownership' => [], 'column_migration_state' => null,
        ],
    ])->assertOk();
    expect($fixture->integration->fresh()->getRawOriginal('integration_id'))->toBe(SheetsProtocol::INTEGRATION_ID)
        ->and($fixture->integration->fresh()->data->technical_columns_removed)->toBeTrue()
        ->and($fixture->integration->fresh()->data->delivery_protocol)->toBe(2)
        ->and((array) $fixture->integration->fresh()->data->column_ownership)->not->toBe([])
        ->and(FormIntegration::where('integration_id', 'google_sheets')->whereKey($fixture->integration->id)->exists())->toBeFalse()
        ->and($fixture->client->batches)->toBe([]);
    $this->putJson($route, [
        'integration_id' => 'google_sheets', 'status' => 'active', 'oauth_id' => $fixture->integration->oauth_id,
        'data' => ['show_technical_columns' => true],
    ])->assertUnprocessable()->assertJsonValidationErrors('data.show_technical_columns');
});
