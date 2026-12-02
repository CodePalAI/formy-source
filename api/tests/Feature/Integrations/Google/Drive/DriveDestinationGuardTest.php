<?php

use App\Integrations\Google\Drive\DriveDestinationGuard;
use App\Models\Integration\FormIntegration;
use App\Models\OAuthProvider;

/**
 * Who may write the folder id Formy recorded for itself.
 *
 * Drive folders are otherwise found by name, so the id is what survives an
 * owner renaming or moving the folder they named. That makes it worth keeping,
 * and worth keeping the client out of: the integration endpoint stores whatever
 * `data` it is handed, so a key the UI round-trips is a key a request can
 * rewrite — and this one points at a folder.
 */
beforeEach(fn () => config(['google_drive.enabled' => true]));

it('ignores a folder id sent by the client', function () {
    // Asserted on the guard, for the same reason as the last case in this
    // file: `Validator::validated()` drops a `data` key with no declared rule
    // before the controller ever sees it, so the endpoint refuses this twice
    // and the request would be rejected with the guard removed.
    $guard = new DriveDestinationGuard();

    $cleaned = $guard->protectClientWrite([
        'integration_id' => 'google_drive',
        'data' => [
            'root_folder_name' => 'קבצים',
            // Accepting this would repoint a live integration at any folder the
            // connected account can reach, including one somebody else shared.
            'root_folder_id' => 'somebody-elses-folder',
            'root_folder_resolved_name' => 'קבצים',
        ],
    ]);

    expect($cleaned['data'])->not->toHaveKey('root_folder_id')
        ->and($cleaned['data'])->not->toHaveKey('root_folder_resolved_name')
        ->and($cleaned['data']['root_folder_name'])->toBe('קבצים');
});

it('stores nothing of the sort when a form connects Drive for the first time', function () {
    $user = $this->actingAsTierUser('lite');
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'google_drive',
        'logic' => null,
        'oauth_id' => $provider->id,
        'data' => [
            'root_folder_name' => 'קבצים',
            'root_folder_id' => 'somebody-elses-folder',
        ],
    ])->assertSuccessful();

    $stored = FormIntegration::where('form_id', $form->id)->sole();

    expect($stored->data->root_folder_id ?? null)->toBeNull()
        ->and($stored->data->root_folder_name)->toBe('קבצים');
});

it('keeps the recorded folder across an ordinary settings save', function () {
    $user = $this->actingAsTierUser('lite');
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = $this->createForm($user, $workspace);

    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            'integration_id' => 'google_drive',
            'status' => FormIntegration::STATUS_ACTIVE,
            'data' => [
                'root_folder_name' => 'קבצים',
                'root_folder_id' => 'folder-known',
                'root_folder_resolved_name' => 'קבצים',
            ],
        ]);

    // The UI does not round-trip this field, so an ordinary save arrives
    // without it. Dropping it would send the next submission back to finding
    // the folder by name, which is the failure the field exists to prevent.
    $this->putJson(
        route('open.forms.integrations.update', [$form, $integration->id]),
        [
            'status' => 'active',
            'integration_id' => 'google_drive',
            'logic' => null,
            'oauth_id' => $provider->id,
            'data' => ['root_folder_name' => 'קבצים חדשים'],
        ]
    )->assertSuccessful();

    $fresh = $integration->fresh();

    expect($fresh->data->root_folder_id)->toBe('folder-known')
        ->and($fresh->data->root_folder_resolved_name)->toBe('קבצים')
        // Renaming the root is a legitimate thing to want, and the name the id
        // was resolved against is what tells the handler this happened: the
        // two no longer agree, so the next run resolves by the new name.
        ->and($fresh->data->root_folder_name)->toBe('קבצים חדשים');
});

it('will not let an update swap the recorded folder', function () {
    $user = $this->actingAsTierUser('lite');
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = $this->createForm($user, $workspace);

    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            'integration_id' => 'google_drive',
            'status' => FormIntegration::STATUS_ACTIVE,
            'data' => ['root_folder_name' => 'קבצים', 'root_folder_id' => 'folder-known'],
        ]);

    $this->putJson(
        route('open.forms.integrations.update', [$form, $integration->id]),
        [
            'status' => 'active',
            'integration_id' => 'google_drive',
            'logic' => null,
            'oauth_id' => $provider->id,
            'data' => ['root_folder_name' => 'קבצים', 'root_folder_id' => 'somebody-elses-folder'],
        ]
    )->assertSuccessful();

    expect($integration->fresh()->data->root_folder_id)->toBe('folder-known');
});

it('leaves other integrations alone', function () {
    // Asserted on the guard rather than through the endpoint: every
    // integration's own validation drops keys it does not declare, so an
    // endpoint test here would pass without the guard having an opinion.
    $guard = new DriveDestinationGuard();

    $untouched = $guard->protectClientWrite([
        'integration_id' => 'webhook',
        'data' => ['webhook_url' => 'https://example.com/hook', 'root_folder_id' => 'kept'],
    ]);

    expect($untouched['data']['root_folder_id'])->toBe('kept');
});
