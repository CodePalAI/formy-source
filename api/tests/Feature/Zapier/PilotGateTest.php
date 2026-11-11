<?php

use App\Models\Integration\FormIntegration;
use App\Service\Zapier\ZapierAvailability;
use Laravel\Sanctum\Sanctum;

/*
|--------------------------------------------------------------------------
| Formy's Zapier app before it is public
|--------------------------------------------------------------------------
|
| `ZAPIER_ENABLED` also decides what formy.co.il says about Zapier - the editor
| card, and every page that says there is no Formy app on Zapier - so it stays
| off until Zapier lists the app. The accounts testing it meanwhile are named
| in `services.zapier.pilot_emails`. These cases pin who that list lets in, and
| that nothing public changes while it is in use.
|
*/

beforeEach(function () {
    config([
        'services.zapier.enabled' => false,
        'services.zapier.pilot_emails' => [],
    ]);

    $this->hookUrl = 'https://hooks.zapier.com/hooks/standard/1/pilot/';
});

function zapierPilotWorkspace(object $test, string $ownerEmail): array
{
    $owner = $test->createUser(['email' => $ownerEmail]);
    $workspace = $test->createUserWorkspace($owner);
    $form = $test->createForm($owner, $workspace, ['title' => 'Pilot form']);

    return [$owner, $workspace, $form];
}

it('leaves Zapier out of the registry while the switch is off and nobody is listed', function () {
    expect(FormIntegration::getIntegration('zapier'))->toBeNull()
        ->and(ZapierAvailability::enabledForAnyone())->toBeFalse();
});

it('keeps Zapier in the registry while anyone is listed, without changing what the site says', function () {
    config(['services.zapier.pilot_emails' => ['pilot@formy.test']]);

    expect(FormIntegration::getIntegration('zapier'))->not->toBeNull()
        ->and(ZapierAvailability::enabledForAnyone())->toBeTrue();

    $this->getJson('/content/feature-flags')
        ->assertOk()
        ->assertJsonPath('integrations.zapier', false)
        ->assertJsonPath('integrations_configured.zapier', false);
});

it('lets a listed admin owner subscribe and read the sample, matching the email case-insensitively', function () {
    config(['services.zapier.pilot_emails' => ['Pilot@Formy.test']]);
    [$owner, , $form] = zapierPilotWorkspace($this, 'pilot@formy.test');
    Sanctum::actingAs($owner, ['manage-integrations']);

    $this->postJson(route('zapier.webhooks.store'), [
        'form_id' => $form->id,
        'hookUrl' => $this->hookUrl,
    ])->assertOk()->assertJsonPath('form_id', $form->id);

    $this->getJson(route('zapier.webhooks.poll', ['form_id' => $form->id]))
        ->assertOk()
        ->assertJsonCount(1);
});

it('refuses an account nobody listed, in a shape the app can tell from a missing form', function () {
    config(['services.zapier.pilot_emails' => ['pilot@formy.test']]);
    [$owner, , $form] = zapierPilotWorkspace($this, 'someone-else@formy.test');
    Sanctum::actingAs($owner, ['manage-integrations']);

    $this->postJson(route('zapier.webhooks.store'), [
        'form_id' => $form->id,
        'hookUrl' => $this->hookUrl,
    ])
        ->assertNotFound()
        ->assertJson(['type' => 'integration_unavailable', 'integration_id' => 'zapier']);

    $this->getJson(route('zapier.webhooks.poll', ['form_id' => $form->id]))
        ->assertNotFound()
        ->assertJsonPath('type', 'integration_unavailable');

    expect(FormIntegration::count())->toBe(0);
});

it('refuses everyone while the switch is off and the list is empty', function () {
    [$owner, , $form] = zapierPilotWorkspace($this, 'pilot@formy.test');
    Sanctum::actingAs($owner, ['manage-integrations']);

    $this->postJson(route('zapier.webhooks.store'), [
        'form_id' => $form->id,
        'hookUrl' => $this->hookUrl,
    ])->assertNotFound()->assertJsonPath('type', 'integration_unavailable');
});

it('counts a listed email only once its owner verified it', function () {
    // A profile can switch to any address nobody has registered yet, and
    // Zapier's review account is listed before Zapier signs up.
    config(['services.zapier.pilot_emails' => ['integration-testing@zapier.com']]);
    [$owner, $workspace, $form] = zapierPilotWorkspace($this, 'integration-testing@zapier.com');
    $owner->forceFill(['email_verified_at' => null])->save();
    Sanctum::actingAs($owner, ['manage-integrations']);

    $this->postJson(route('zapier.webhooks.store'), [
        'form_id' => $form->id,
        'hookUrl' => $this->hookUrl,
    ])->assertNotFound()->assertJsonPath('type', 'integration_unavailable');

    $owner->forceFill(['email_verified_at' => now()])->save();

    expect(ZapierAvailability::allows($workspace->fresh()))->toBeTrue();
});

it('does not let a listed member open Zapier for a workspace they do not administer', function () {
    config(['services.zapier.pilot_emails' => ['member@formy.test']]);
    [, $workspace, $form] = zapierPilotWorkspace($this, 'owner@formy.test');

    $member = $this->createUser(['email' => 'member@formy.test']);
    $member->workspaces()->sync([$workspace->id => ['role' => 'user']], false);
    Sanctum::actingAs($member, ['manage-integrations']);

    $this->postJson(route('zapier.webhooks.store'), [
        'form_id' => $form->id,
        'hookUrl' => $this->hookUrl,
    ])->assertNotFound()->assertJsonPath('type', 'integration_unavailable');

    expect(ZapierAvailability::allows($workspace))->toBeFalse();
});

it('answers a cross-tenant form with the plain 404, before availability is consulted', function () {
    config(['services.zapier.pilot_emails' => ['pilot@formy.test']]);
    [, , $form] = zapierPilotWorkspace($this, 'pilot@formy.test');

    $stranger = $this->createUser(['email' => 'stranger@formy.test']);
    Sanctum::actingAs($stranger, ['manage-integrations']);

    $this->postJson(route('zapier.webhooks.store'), [
        'form_id' => $form->id,
        'hookUrl' => $this->hookUrl,
    ])->assertNotFound()->assertJsonMissing(['type' => 'integration_unavailable']);
});

it('always lets a Zap be switched off, whatever the switch and the list say', function () {
    [$owner, , $form] = zapierPilotWorkspace($this, 'former-pilot@formy.test');
    $integration = FormIntegration::factory()->for($form)->create([
        'integration_id' => 'zapier',
        'data' => ['hook_url' => $this->hookUrl],
    ]);
    Sanctum::actingAs($owner, ['manage-integrations']);

    $this->deleteJson(route('zapier.webhooks.destroy'), [
        'form_id' => $form->id,
        'hookUrl' => $this->hookUrl,
    ])->assertOk()->assertExactJson(['removed' => 1]);

    expect($integration->fresh()->trashed())->toBeTrue();
});

it('refuses to wire Zapier up through the editor API for a workspace that is not listed', function () {
    config(['services.zapier.pilot_emails' => ['pilot@formy.test']]);
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'zapier',
        'logic' => null,
        'data' => ['hook_url' => $this->hookUrl],
    ])->assertNotFound()->assertJsonPath('type', 'integration_unavailable');

    expect(FormIntegration::count())->toBe(0);
});

it('opens to every workspace once the switch is on', function () {
    config(['services.zapier.enabled' => true]);
    [, $workspace] = zapierPilotWorkspace($this, 'anyone@formy.test');

    expect(ZapierAvailability::allows($workspace))->toBeTrue()
        ->and(FormIntegration::getIntegration('zapier'))->not->toBeNull();
});
