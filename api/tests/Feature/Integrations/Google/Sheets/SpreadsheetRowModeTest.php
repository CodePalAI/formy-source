<?php

use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Data\SpreadsheetTarget;
use App\Models\Integration\FormIntegration;
use App\Models\OAuthProvider;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Event;
use App\Events\Models\FormIntegrationCreated;

/**
 * Choosing, at setup time, whether a sheet gets one row per response or one row
 * per line item — and being told plainly that the choice cannot be taken back.
 *
 * The immutability is not a shortcut. Rows already in the spreadsheet were
 * written under one column layout, and there is no honest way to rewrite them
 * into the other; a sheet allowed to switch would hold two different meanings
 * with nothing marking the boundary. Deleting the connection and adding it
 * again is the truthful operation, and it is what the UI offers.
 */
beforeEach(fn () => Queue::fake());

function rowModeForm($test, $user, $workspace)
{
    $form = $test->createForm($user, $workspace);

    $form->update([
        'properties' => [
            ['id' => 'supplier', 'name' => 'ספק', 'type' => 'text'],
            [
                'id' => 'lines',
                'name' => 'סעיפים תקציביים',
                'type' => 'repeater',
                'repeater' => [
                    'fields' => [
                        ['id' => 'budget', 'name' => 'סעיף תקציבי', 'type' => 'text'],
                        ['id' => 'amount', 'name' => 'סכום', 'type' => 'number'],
                    ],
                ],
            ],
        ],
    ]);

    return $form->fresh();
}

/** Reads a stored connection back the way the integration handler does. */
function rowModeStored(FormIntegration $integration): SpreadsheetData
{
    return SpreadsheetData::from((array) ($integration->data ?? []));
}

function rowModeIntegration($form, OAuthProvider $provider, array $overrides = []): FormIntegration
{
    return FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            'integration_id' => 'google_sheets',
            'data' => new SpreadsheetData(...array_merge([
                'url' => 'https://docs.google.com/spreadsheets/d/established',
                'spreadsheet_id' => 'established',
                'columns' => [],
                'sheet_id' => 0,
                'sheet_name' => 'Sheet1',
                'mode' => 'new',
            ], $overrides)),
        ]);
}

it('allows an explicit save to resume unfinished setup but does not reprovision a ready connection', function (?string $status, bool $retry) {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = rowModeForm($this, $user, $workspace);
    $integration = rowModeIntegration($form, $provider, ['setup_status' => $status]);
    Event::fake([FormIntegrationCreated::class]);

    $this->putJson(route('open.forms.integrations.update', [$form, $integration->id]), [
        'integration_id' => 'google_sheets',
        'status' => 'active',
        'oauth_id' => $provider->id,
        'data' => $integration->data,
    ])->assertSuccessful();

    expect($integration->fresh()->data->spreadsheet_id)->toBe('established')
        ->and($integration->fresh()->data->sheet_id)->toBe(0)
        ->and($integration->fresh()->data->setup_status)->toBe($retry ? 'pending' : $status);
    if ($retry) {
        Event::assertDispatchedTimes(FormIntegrationCreated::class, 1);
    } else {
        Event::assertNotDispatched(FormIntegrationCreated::class);
    }
})->with([
    ['pending', true],
    ['failed', true],
    ['ready', false],
    [null, false],
]);

it('saves a connection that splits responses into one row per line item', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = rowModeForm($this, $user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'google_sheets',
        'logic' => null,
        'oauth_id' => $provider->id,
        'data' => [
            'row_mode' => SpreadsheetTarget::ROW_MODE_ITEMS,
            'repeater_field_id' => 'lines',
        ],
    ])->assertSuccessful();

    $stored = rowModeStored($form->integrations()->firstOrFail());

    expect($stored->row_mode)->toBe(SpreadsheetTarget::ROW_MODE_ITEMS)
        ->and($stored->repeater_field_id)->toBe('lines')
        ->and($stored->writesItemRows())->toBeTrue();
});

it('refuses item rows without saying which group they come from', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = rowModeForm($this, $user, $workspace);

    // Saving this would produce a connection that looks configured and then
    // cannot write anything, which the owner would only discover from a
    // spreadsheet that stayed empty.
    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'google_sheets',
        'logic' => null,
        'oauth_id' => $provider->id,
        'data' => ['row_mode' => SpreadsheetTarget::ROW_MODE_ITEMS],
    ])->assertStatus(422)->assertJsonValidationErrors('data.repeater_field_id');
});

it('refuses to split rows by a field that is not a repeatable group', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = rowModeForm($this, $user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'google_sheets',
        'logic' => null,
        'oauth_id' => $provider->id,
        'data' => [
            'row_mode' => SpreadsheetTarget::ROW_MODE_ITEMS,
            'repeater_field_id' => 'supplier',
        ],
    ])->assertStatus(422)->assertJsonValidationErrors('data.repeater_field_id');
});

it('leaves a connection that says nothing about rows writing one row per response', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = rowModeForm($this, $user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'google_sheets',
        'logic' => null,
        'oauth_id' => $provider->id,
        'data' => [],
    ])->assertSuccessful();

    // Nothing is stored under `row_mode` at all - the point is that reading
    // the connection back resolves to one row per response either way.
    expect(rowModeStored($form->integrations()->firstOrFail())->row_mode)
        ->toBe(SpreadsheetTarget::ROW_MODE_SUBMISSION);
});

it('tells an owner plainly that an established sheet cannot change its row layout', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = rowModeForm($this, $user, $workspace);
    $integration = rowModeIntegration($form, $provider);

    // Silently reverting would be worse than refusing: the owner would leave
    // believing their sheet now splits by budget line, and it would not.
    $this->putJson(route('open.forms.integrations.update', [$form, $integration->id]), [
        'status' => 'active',
        'integration_id' => 'google_sheets',
        'logic' => null,
        'oauth_id' => $provider->id,
        'data' => [
            'row_mode' => SpreadsheetTarget::ROW_MODE_ITEMS,
            'repeater_field_id' => 'lines',
        ],
    ])->assertStatus(422)->assertJsonValidationErrors('data.row_mode');

    expect(rowModeStored($integration->fresh())->row_mode)->toBe(SpreadsheetTarget::ROW_MODE_SUBMISSION);
});

it('refuses to move an item-row sheet onto a different group', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();

    $form = rowModeForm($this, $user, $workspace);
    $properties = $form->properties;
    $properties[] = [
        'id' => 'attendees',
        'name' => 'משתתפים',
        'type' => 'repeater',
        'repeater' => ['fields' => [['id' => 'who', 'name' => 'שם', 'type' => 'text']]],
    ];
    $form->update(['properties' => $properties]);

    $integration = rowModeIntegration($form->fresh(), $provider, [
        'row_mode' => SpreadsheetTarget::ROW_MODE_ITEMS,
        'repeater_field_id' => 'lines',
    ]);

    $this->putJson(route('open.forms.integrations.update', [$form, $integration->id]), [
        'status' => 'active',
        'integration_id' => 'google_sheets',
        'logic' => null,
        'oauth_id' => $provider->id,
        'data' => [
            'row_mode' => SpreadsheetTarget::ROW_MODE_ITEMS,
            'repeater_field_id' => 'attendees',
        ],
    ])->assertStatus(422)->assertJsonValidationErrors('data.repeater_field_id');

    expect(rowModeStored($integration->fresh())->repeater_field_id)->toBe('lines');
});

it('lets an owner edit everything else about an item-row connection', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = rowModeForm($this, $user, $workspace);

    $integration = rowModeIntegration($form, $provider, [
        'row_mode' => SpreadsheetTarget::ROW_MODE_ITEMS,
        'repeater_field_id' => 'lines',
    ]);

    // Sending the settings back unchanged is what the UI does on every save,
    // so the guard must not turn an ordinary edit into an error.
    $this->putJson(route('open.forms.integrations.update', [$form, $integration->id]), [
        'status' => 'inactive',
        'integration_id' => 'google_sheets',
        'logic' => null,
        'oauth_id' => $provider->id,
        'data' => [
            'row_mode' => SpreadsheetTarget::ROW_MODE_ITEMS,
            'repeater_field_id' => 'lines',
        ],
    ])->assertSuccessful();

    expect($integration->fresh()->status)->toBe('inactive');
});

it('lets a connection made before item rows existed be edited untouched', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = rowModeForm($this, $user, $workspace);

    /** @var FormIntegration $integration */
    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            'integration_id' => 'google_sheets',
            // No row_mode key at all, which is every row stored before this.
            'data' => [
                'url' => 'https://docs.google.com/spreadsheets/d/legacy',
                'spreadsheet_id' => 'legacy',
                'columns' => [],
            ],
        ]);

    // The client sends back the resolved value it was shown. That is the same
    // setting, so it must save rather than fail an owner who changed nothing.
    $this->putJson(route('open.forms.integrations.update', [$form, $integration->id]), [
        'status' => 'inactive',
        'integration_id' => 'google_sheets',
        'logic' => null,
        'oauth_id' => $provider->id,
        'data' => ['row_mode' => SpreadsheetTarget::ROW_MODE_SUBMISSION],
    ])->assertSuccessful();

    expect($integration->fresh()->status)->toBe('inactive');
});

it('allows deliberate display-only changes without changing the destination or dropping mappings', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = rowModeForm($this, $user, $workspace);
    $columns = [['id' => 'repeater:lines:amount', 'name' => 'סעיפים תקציביים: סכום']];
    $integration = rowModeIntegration($form, $provider, [
        'row_mode' => 'items',
        'repeater_field_id' => 'lines',
        'columns' => $columns,
    ]);
    Event::fake([FormIntegrationCreated::class]);

    $this->putJson(route('open.forms.integrations.update', [$form, $integration->id]), [
        'status' => 'active',
        'integration_id' => 'google_sheets',
        'oauth_id' => $provider->id,
        'data' => ['item_header_style' => 'field', 'show_technical_columns' => false],
    ])->assertSuccessful();

    $stored = rowModeStored($integration->fresh());
    expect($stored->item_header_style)->toBe('field')
        ->and($stored->show_technical_columns)->toBeFalse()
        ->and($stored->spreadsheet_id)->toBe('established')
        ->and($stored->sheet_id)->toBe(0)
        ->and($stored->row_mode)->toBe('items')
        ->and(array_map(fn ($column) => (array) $column, $stored->columns))->toBe($columns)
        ->and($stored->setup_status)->toBe('pending');
    Event::assertDispatched(FormIntegrationCreated::class, fn ($event) => $event->formIntegration->id === $integration->id);
});

it('retains chosen display settings when an older client edits only logic', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = rowModeForm($this, $user, $workspace);
    $integration = rowModeIntegration($form, $provider, [
        'row_mode' => 'items',
        'repeater_field_id' => 'lines',
        'item_header_style' => 'field',
        'show_technical_columns' => false,
    ]);

    $this->putJson(route('open.forms.integrations.update', [$form, $integration->id]), [
        'status' => 'active',
        'integration_id' => 'google_sheets',
        'oauth_id' => $provider->id,
        'data' => [],
    ])->assertSuccessful();

    expect($integration->fresh()->data->item_header_style)->toBe('field')
        ->and($integration->fresh()->data->show_technical_columns)->toBeFalse();
});

it('validates layout settings rather than silently interpreting invalid values', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = rowModeForm($this, $user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'google_sheets',
        'oauth_id' => $provider->id,
        'data' => ['item_header_style' => 'unknown', 'show_technical_columns' => 'no'],
    ])->assertUnprocessable()->assertJsonValidationErrors(['data.item_header_style', 'data.show_technical_columns']);
});

it('refuses to point item rows at a tab another form already writes to', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();

    $source = $this->createForm($user, $workspace);
    rowModeIntegration($source, $provider);

    $form = rowModeForm($this, $user, $workspace);

    // That tab holds one row per response. Item rows landing in it would put
    // this form's answers under another form's columns, and leave every row in
    // the file needing to be read twice to tell which shape it is.
    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'google_sheets',
        'logic' => null,
        'oauth_id' => $provider->id,
        'data' => [
            'mode' => 'existing',
            'spreadsheet_id' => 'established',
            'sheet_id' => 0,
            'row_mode' => SpreadsheetTarget::ROW_MODE_ITEMS,
            'repeater_field_id' => 'lines',
        ],
    ])->assertStatus(422)->assertJsonValidationErrors('data.sheet_id');
});

it('lets item rows join an existing spreadsheet in a tab of their own', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();

    $source = $this->createForm($user, $workspace);
    rowModeIntegration($source, $provider);

    $form = rowModeForm($this, $user, $workspace);

    // Sharing the file is fine and keeps the owner's reports in one place;
    // only the tab has to be separate.
    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'google_sheets',
        'logic' => null,
        'oauth_id' => $provider->id,
        'data' => [
            'mode' => 'existing',
            'spreadsheet_id' => 'established',
            'sheet_id' => null,
            'row_mode' => SpreadsheetTarget::ROW_MODE_ITEMS,
            'repeater_field_id' => 'lines',
        ],
    ])->assertSuccessful();

    $stored = rowModeStored($form->integrations()->firstOrFail());

    expect($stored->writesItemRows())->toBeTrue()
        ->and($stored->spreadsheet_id)->toBe('established')
        ->and($stored->sheet_id)->toBeNull();
});
