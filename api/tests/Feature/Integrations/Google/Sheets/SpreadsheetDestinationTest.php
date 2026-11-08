<?php

use App\Events\Forms\FormSubmitted;
use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Google\Sheets\SpreadsheetDirectory;
use App\Integrations\Handlers\GoogleSheetsIntegration;
use App\Models\Integration\FormIntegration;
use App\Models\OAuthProvider;
use Illuminate\Support\Facades\Queue;

/**
 * Choosing where a Google Sheets integration writes.
 *
 * Formy holds the `drive.file` scope, which reaches only files the app itself
 * created — so "which spreadsheets may this form join" is a security question,
 * not just a convenience one, and the destination has to stay put once rows
 * have been written under its headers.
 *
 * Provisioning happens in a queued listener that talks to Google. Faking the
 * queue everywhere in this file is what keeps these tests about the destination
 * rules rather than about network access.
 */
beforeEach(fn () => Queue::fake());

function sheetsIntegration(object $test, $form, OAuthProvider $provider, string $spreadsheetId): FormIntegration
{
    return FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            'integration_id' => 'google_sheets',
            'data' => new SpreadsheetData(
                url: 'https://docs.google.com/spreadsheets/d/' . $spreadsheetId,
                spreadsheet_id: $spreadsheetId,
                columns: [],
                sheet_id: 0,
                sheet_name: 'Sheet1',
                mode: 'new',
            ),
        ]);
}

it('offers spreadsheets from the same workspace and the same Google account', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $otherAccount = OAuthProvider::factory()->for($user)->create();

    $source = $this->createForm($user, $workspace);
    sheetsIntegration($this, $source, $provider, 'sheet-in-reach');

    // Same workspace, different Google account: that account cannot open the
    // file, so offering it would produce an integration that saves and then
    // fails on every submission.
    $otherAccountForm = $this->createForm($user, $workspace);
    sheetsIntegration($this, $otherAccountForm, $otherAccount, 'sheet-other-account');

    // Another workspace entirely: a spreadsheet id is a capability, so it must
    // not even be listed.
    $otherWorkspace = $this->createUserWorkspace($user);
    $otherWorkspaceForm = $this->createForm($user, $otherWorkspace);
    sheetsIntegration($this, $otherWorkspaceForm, $provider, 'sheet-other-workspace');

    $target = $this->createForm($user, $workspace);

    $payload = $this->getJson(
        route('open.forms.integrations.google-sheets.destinations', $target) . '?oauth_id=' . $provider->id
    )->assertSuccessful()->json('spreadsheets');

    expect(collect($payload)->pluck('spreadsheet_id')->all())->toBe(['sheet-in-reach']);
});

it('names every form already feeding a spreadsheet, and offers it once', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();

    $first = $this->createForm($user, $workspace, ['title' => 'Registration']);
    $second = $this->createForm($user, $workspace, ['title' => 'Feedback']);
    sheetsIntegration($this, $first, $provider, 'shared-sheet');
    sheetsIntegration($this, $second, $provider, 'shared-sheet');

    $target = $this->createForm($user, $workspace);

    $payload = $this->getJson(
        route('open.forms.integrations.google-sheets.destinations', $target) . '?oauth_id=' . $provider->id
    )->assertSuccessful()->json('spreadsheets');

    expect($payload)->toHaveCount(1)
        ->and($payload[0]['spreadsheet_id'])->toBe('shared-sheet')
        ->and($payload[0]['spreadsheet_name'])->toBe('')
        ->and($payload[0]['form_titles'])->toBe(['Registration', 'Feedback']);
});

it('offers a previously connected file without restoring its deleted connections', function (string $integrationType) {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = $this->createForm($user, $workspace);
    $old = sheetsIntegration($this, $form, $provider, 'original-file');
    $old->forceFill(['integration_id' => $integrationType])->save();
    $old->delete();
    $second = sheetsIntegration($this, $form, $provider, 'original-file');
    $second->delete();

    $payload = $this->getJson(
        route('open.forms.integrations.google-sheets.destinations', $form) . '?oauth_id=' . $provider->id
    )->assertSuccessful()->json('spreadsheets');

    expect($payload)->toHaveCount(1)
        ->and($payload[0]['spreadsheet_id'])->toBe('original-file')
        ->and($old->fresh()->trashed())->toBeTrue()
        ->and($second->fresh()->trashed())->toBeTrue()
        ->and($form->integrations()->count())->toBe(0);
})->with(['google_sheets', \App\Service\Integrations\Sheets\SheetsProtocol::INTEGRATION_ID]);

it('keeps historical files scoped to the same account and workspace and a non-deleted form', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $otherProvider = OAuthProvider::factory()->for($user)->create();
    $target = $this->createForm($user, $workspace);

    sheetsIntegration($this, $target, $otherProvider, 'other-account')->delete();
    $otherWorkspace = $this->createUserWorkspace($user);
    $otherForm = $this->createForm($user, $otherWorkspace);
    sheetsIntegration($this, $otherForm, $provider, 'other-workspace')->delete();
    $deletedForm = $this->createForm($user, $workspace);
    sheetsIntegration($this, $deletedForm, $provider, 'deleted-form')->delete();
    $deletedForm->delete();

    $this->getJson(
        route('open.forms.integrations.google-sheets.destinations', $target) . '?oauth_id=' . $provider->id
    )->assertSuccessful()->assertJsonPath('spreadsheets', []);
});

it('creates an explicitly selected new item tab in a historical file without reviving old deliveries', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = $this->createForm($user, $workspace, ['properties' => [
        ['id' => 'items', 'name' => 'Items', 'type' => 'repeater', 'repeater' => [
            'fields' => [['id' => 'name', 'name' => 'Name', 'type' => 'text']],
        ]],
    ]]);
    $old = sheetsIntegration($this, $form, $provider, 'original-file');
    $old->delete();

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'google_sheets',
        'oauth_id' => $provider->id,
        'data' => [
            'mode' => 'existing',
            'spreadsheet_id' => 'original-file',
            'sheet_id' => null,
            'row_mode' => 'items',
            'repeater_field_id' => 'items',
        ],
    ])->assertSuccessful();

    $created = $form->integrations()->sole();
    expect($created->id)->not->toBe($old->id)
        ->and($old->fresh()->trashed())->toBeTrue()
        ->and($created->data->spreadsheet_id)->toBe('original-file')
        ->and($created->data->sheet_id ?? null)->toBeNull()
        ->and($created->data->setup_status)->toBe('pending')
        ->and($created->data->columns ?? null)->toBeNull();

    Queue::assertNotPushed(\App\Jobs\Integrations\DeliverSheetsItemRowsJob::class);
});

it('exposes the latest saved spreadsheet filename without replacing its form context', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();

    foreach ([
        ['Registration', 'Annual budget 2026', 1],
        ['Feedback', 'Original filename', 5],
        ['Legacy form', '', 0],
    ] as [$formTitle, $filename, $minutesAgo]) {
        $source = $this->createForm($user, $workspace, ['title' => $formTitle]);
        $integration = sheetsIntegration($this, $source, $provider, 'shared-sheet');
        $integration->forceFill([
            'data' => array_merge((array) $integration->data, ['spreadsheet_name' => $filename]),
            'updated_at' => now()->subMinutes($minutesAgo),
        ])->save();
    }

    $target = $this->createForm($user, $workspace);
    $payload = $this->getJson(
        route('open.forms.integrations.google-sheets.destinations', $target) . '?oauth_id=' . $provider->id
    )->assertSuccessful()->json('spreadsheets');

    expect($payload)->toHaveCount(1)
        ->and($payload[0]['spreadsheet_name'])->toBe('Annual budget 2026')
        ->and($payload[0]['form_titles'])->toBe(['Registration', 'Feedback', 'Legacy form']);
});

it('refuses to list the tabs of a spreadsheet outside the directory', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = $this->createForm($user, $workspace);

    // Without this the endpoint would be an oracle: probe an arbitrary id and
    // learn whether this account can reach it.
    $this->getJson(
        route('open.forms.integrations.google-sheets.sheets', [$form, 'somebody-elses-sheet'])
        . '?oauth_id=' . $provider->id
    )->assertStatus(422)->assertJsonValidationErrors('spreadsheet_id');
});

it('will not let a form point at a spreadsheet it was never offered', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'google_sheets',
        'logic' => null,
        'oauth_id' => $provider->id,
        'data' => [
            'mode' => 'existing',
            'spreadsheet_id' => 'never-offered',
            'sheet_id' => null,
        ],
    ])->assertStatus(422)->assertJsonValidationErrors('data.spreadsheet_id');
});

it('accepts a spreadsheet the workspace already uses, without provisioning it inline', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();

    $source = $this->createForm($user, $workspace);
    sheetsIntegration($this, $source, $provider, 'joinable-sheet');

    $target = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $target), [
        'status' => 'active',
        'integration_id' => 'google_sheets',
        'logic' => null,
        'oauth_id' => $provider->id,
        'data' => [
            'mode' => 'existing',
            'spreadsheet_id' => 'joinable-sheet',
            'sheet_id' => 12345,
        ],
    ])->assertSuccessful();

    $stored = FormIntegration::where('form_id', $target->id)->sole();

    expect($stored->data->mode)->toBe('existing')
        ->and($stored->data->spreadsheet_id)->toBe('joinable-sheet')
        ->and($stored->data->sheet_id)->toBe(12345);
});

it('ignores server-owned spreadsheet fields sent by the client', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = $this->createForm($user, $workspace);

    // `url`, `columns` and `sheet_name` are written by Formy from Google's own
    // responses. Accepting them from a request would let a crafted payload
    // corrupt the column map so answers land under the wrong headers.
    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'google_sheets',
        'logic' => null,
        'oauth_id' => $provider->id,
        'data' => [
            'mode' => 'new',
            'url' => 'https://evil.example.com',
            'sheet_name' => 'Injected',
            'columns' => [['id' => 'x', 'name' => 'Injected']],
            'columns_signature' => 'forged',
        ],
    ])->assertSuccessful();

    $stored = FormIntegration::where('form_id', $form->id)->sole();

    expect($stored->data->url ?? null)->toBeNull()
        ->and($stored->data->sheet_name ?? null)->toBeNull()
        ->and($stored->data->columns ?? null)->toBeNull()
        ->and($stored->data->columns_signature ?? null)->toBeNull();
});

it('keeps the destination fixed when the integration is updated', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();

    $other = $this->createForm($user, $workspace);
    sheetsIntegration($this, $other, $provider, 'someone-elses-target');

    $form = $this->createForm($user, $workspace);
    $integration = sheetsIntegration($this, $form, $provider, 'original-sheet');

    // Re-pointing a live integration would strand every row already written
    // under headers that no longer describe them.
    $this->putJson(route('open.forms.integrations.update', [$form, $integration->id]), [
        'status' => 'inactive',
        'integration_id' => 'google_sheets',
        'logic' => null,
        'oauth_id' => $provider->id,
        'data' => [
            'mode' => 'existing',
            'spreadsheet_id' => 'someone-elses-target',
            'sheet_id' => 999,
            'url' => 'https://evil.example.com',
            'sheet_name' => 'Injected',
        ],
    ])->assertSuccessful();

    $integration->refresh();

    expect($integration->status)->toBe('inactive')
        ->and($integration->data->spreadsheet_id)->toBe('original-sheet')
        ->and($integration->data->sheet_id)->toBe(0)
        ->and($integration->data->sheet_name)->toBe('Sheet1')
        ->and($integration->data->url)->toBe('https://docs.google.com/spreadsheets/d/original-sheet');
});

it('waits for setup to finish before writing a submission', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();

    $source = $this->createForm($user, $workspace);
    sheetsIntegration($this, $source, $provider, 'shared-sheet');

    $form = $this->createForm($user, $workspace);

    // Joining an existing spreadsheet means the owner supplies its id, so it is
    // stored the instant they hit save — before the queued job has created the
    // tab. A submission arriving in that window must do nothing: it used to
    // resolve "the first tab" and append this form's columns to another form's
    // header row.
    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'google_sheets',
        'logic' => null,
        'oauth_id' => $provider->id,
        'data' => [
            'mode' => 'existing',
            'spreadsheet_id' => 'shared-sheet',
            'sheet_id' => null,
        ],
    ])->assertSuccessful();

    $integration = FormIntegration::where('form_id', $form->id)->sole();

    $handler = new GoogleSheetsIntegration(
        new FormSubmitted($form, ['x' => 'y']),
        $integration,
        FormIntegration::getIntegration('google_sheets') ?? []
    );

    // No Google client is configured in tests, so reaching the API at all would
    // throw rather than skip.
    $handler->handle();

    expect($integration->fresh()->data->sheet_name ?? null)->toBeNull();
});

it('keeps the connected account fixed when the integration is updated', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $otherAccount = OAuthProvider::factory()->for($user)->create();

    $form = $this->createForm($user, $workspace);
    $integration = sheetsIntegration($this, $form, $provider, 'original-sheet');

    // The account is part of the destination: `drive.file` reaches only files
    // the app created for that account, so swapping it would leave a row that
    // saves cleanly and then fails on every submission.
    $this->putJson(route('open.forms.integrations.update', [$form, $integration->id]), [
        'status' => 'active',
        'integration_id' => 'google_sheets',
        'logic' => null,
        'oauth_id' => $otherAccount->id,
        'data' => $integration->data,
    ])->assertSuccessful();

    expect((int) $integration->fresh()->oauth_id)->toBe($provider->id);
});

it('does not block an update when the stored spreadsheet has left the directory', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();

    $form = $this->createForm($user, $workspace);
    $integration = sheetsIntegration($this, $form, $provider, 'original-sheet');

    // Nothing else in the workspace points at this spreadsheet, so it is not in
    // the directory. Re-validating the destination here would make it
    // impossible to pause the integration or edit its logic.
    $this->putJson(route('open.forms.integrations.update', [$form, $integration->id]), [
        'status' => 'inactive',
        'integration_id' => 'google_sheets',
        'logic' => null,
        'oauth_id' => $provider->id,
        'data' => $integration->data,
    ])->assertSuccessful();

    expect($integration->fresh()->data->spreadsheet_id)->toBe('original-sheet');
});

it('does not expose another workspace directory', function () {
    $owner = $this->createUser();
    $ownerWorkspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $ownerWorkspace);

    $stranger = $this->actingAsUser();
    $strangerProvider = OAuthProvider::factory()->for($stranger)->create();

    $this->getJson(
        route('open.forms.integrations.google-sheets.destinations', $form) . '?oauth_id=' . $strangerProvider->id
    )->assertForbidden();
});

it('rejects a Google account the workspace may not act as', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $stranger = $this->createUser();
    $strangerProvider = OAuthProvider::factory()->for($stranger)->create();

    $this->getJson(
        route('open.forms.integrations.google-sheets.destinations', $form) . '?oauth_id=' . $strangerProvider->id
    )->assertStatus(422)->assertJsonValidationErrors('oauth_id');
});

it('scopes the directory to the integration id, not just the workspace', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();

    $webhookForm = $this->createForm($user, $workspace);
    FormIntegration::factory()->for($webhookForm)->for($provider, 'provider')->create([
        'integration_id' => 'webhook',
        'data' => ['webhook_url' => 'https://example.com/hook'],
    ]);

    $target = $this->createForm($user, $workspace);

    expect(app(SpreadsheetDirectory::class)->allowedIdsFor($target, $provider->id))->toBe([]);
});

it('never restores a deleted destination from a stale new-connection payload', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = $this->createForm($user, $workspace);
    $old = sheetsIntegration($this, $form, $provider, 'old-deleted-sheet');
    $old->delete();

    expect(app(SpreadsheetDirectory::class)->allowedIdsFor($form, $provider->id))->toBe(['old-deleted-sheet']);

    foreach ([[], ['mode' => null], ['mode' => 'new']] as $intent) {
        $this->postJson(route('open.forms.integrations.create', $form), [
            'status' => 'active',
            'integration_id' => 'google_sheets',
            'oauth_id' => $provider->id,
            'data' => [
                ...$intent,
                'spreadsheet_id' => 'old-deleted-sheet',
                'sheet_id' => 0,
                'sheet_name' => 'Old answers',
                'spreadsheet_name' => 'Old file',
                'url' => 'https://docs.google.com/spreadsheets/d/old-deleted-sheet',
                'columns' => [['id' => 'old', 'name' => 'Old']],
                'setup_status' => 'ready',
                'technical_columns_hidden' => true,
            ],
        ])->assertSuccessful();
        $created = $form->integrations()->latest('id')->firstOrFail();
        expect($created->id)->not->toBe($old->id)
            ->and($created->data->mode)->toBe('new')
            ->and($created->data->spreadsheet_id ?? null)->toBeNull()
            ->and($created->data->sheet_id ?? null)->toBeNull()
            ->and($created->data->columns ?? null)->toBeNull()
            ->and($created->data->spreadsheet_name ?? null)->toBeNull()
            ->and($created->data->technical_columns_hidden ?? null)->toBeNull()
            ->and($created->data->setup_status)->toBe('pending');
    }
});

it('does not offer destinations whose setup never completed', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = $this->createForm($user, $workspace);
    $integration = sheetsIntegration($this, $form, $provider, 'not-ready');
    $integration->update(['data' => array_merge((array) $integration->data, ['setup_status' => 'failed'])]);

    expect(app(SpreadsheetDirectory::class)->allowedIdsFor($form, $provider->id))->toBe([]);
});

it('refuses a different OAuth provider rather than saving an unusable Google connection', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create(['provider' => 'stripe']);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'google_sheets',
        'oauth_id' => $provider->id,
        'data' => ['mode' => 'new'],
    ])->assertUnprocessable()->assertJsonValidationErrors('oauth_id');
});

it('does not replace a Sheets connection with another integration under the same id', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = $this->createForm($user, $workspace);
    $integration = sheetsIntegration($this, $form, $provider, 'keep');

    $this->putJson(route('open.forms.integrations.update', [$form, $integration->id]), [
        'status' => 'active',
        'integration_id' => 'webhook',
        'data' => ['webhook_url' => 'https://example.com/hook'],
    ])->assertUnprocessable();
    expect($integration->fresh()->integration_id)->toBe('google_sheets');
});
