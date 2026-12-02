<?php

use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Policies\WorkspacePolicy;
use Illuminate\Auth\Access\Response;
use Laravel\Sanctum\Sanctum;

function patWebhookPayload(): array
{
    return [
        'status' => 'active',
        'integration_id' => 'webhook',
        'logic' => null,
        'data' => [
            'webhook_url' => 'https://93.184.216.34/hook',
        ],
    ];
}

function createPatWebhookIntegration(Form $form): FormIntegration
{
    return FormIntegration::factory()->create([
        'form_id' => $form->id,
        'integration_id' => 'webhook',
        'status' => 'active',
        'logic' => [],
        'data' => [
            'webhook_url' => 'https://93.184.216.34/hook',
        ],
    ]);
}

describe('dashboard PAT routes', function () {
    it('gates the dashboard form index on forms-read', function () {
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $this->createForm($user, $workspace);

        Sanctum::actingAs($user, ['workspaces-write']);
        $this->getJson(route('open.dashboard.forms.index'))->assertForbidden();

        Sanctum::actingAs($user, ['forms-read']);
        $this->getJson(route('open.dashboard.forms.index'))->assertSuccessful();
    });

    it('gates dashboard visibility on forms-write', function () {
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace, ['visibility' => 'draft']);

        Sanctum::actingAs($user, ['forms-read']);
        $this->patchJson(
            route('open.dashboard.forms.visibility', $form),
            ['visibility' => 'draft']
        )->assertForbidden();

        Sanctum::actingAs($user, ['forms-write']);
        $this->patchJson(
            route('open.dashboard.forms.visibility', $form),
            ['expected_revision' => $form->definition_revision, 'visibility' => 'draft']
        )->assertSuccessful();
    });

    it('conceals a cross-tenant form on dashboard visibility', function () {
        $owner = $this->createUser();
        $form = $this->createForm($owner, $this->createUserWorkspace($owner));

        $intruder = $this->createUser();
        Sanctum::actingAs($intruder, ['forms-write']);

        $this->patchJson(
            route('open.dashboard.forms.visibility', $form),
            ['visibility' => 'draft']
        )->assertNotFound();
    });

    it('forbids a readonly member on dashboard visibility', function () {
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);
        $form = $this->createForm($owner, $workspace, ['visibility' => 'draft']);
        $readonly = $this->createUser();
        $workspace->users()->attach($readonly, ['role' => 'readonly']);

        Sanctum::actingAs($readonly, ['forms-write']);

        $this->patchJson(
            route('open.dashboard.forms.visibility', $form),
            ['visibility' => 'draft']
        )->assertForbidden();
    });

    it('gates dashboard rename on forms-write', function () {
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);

        Sanctum::actingAs($user, ['forms-read']);
        $this->patchJson(
            route('open.dashboard.forms.rename', $form),
            ['title' => 'Renamed']
        )->assertForbidden();

        Sanctum::actingAs($user, ['forms-write']);
        $this->patchJson(
            route('open.dashboard.forms.rename', $form),
            ['expected_revision' => $form->definition_revision, 'title' => 'Renamed']
        )->assertSuccessful();
    });

    it('conceals a cross-tenant form on dashboard rename', function () {
        $owner = $this->createUser();
        $form = $this->createForm($owner, $this->createUserWorkspace($owner));

        $intruder = $this->createUser();
        Sanctum::actingAs($intruder, ['forms-write']);

        $this->patchJson(
            route('open.dashboard.forms.rename', $form),
            ['title' => 'Hijack']
        )->assertNotFound();
    });

    it('forbids a readonly member on dashboard rename', function () {
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);
        $form = $this->createForm($owner, $workspace);
        $readonly = $this->createUser();
        $workspace->users()->attach($readonly, ['role' => 'readonly']);

        Sanctum::actingAs($readonly, ['forms-write']);

        $this->patchJson(
            route('open.dashboard.forms.rename', $form),
            ['title' => 'Hijack']
        )->assertForbidden();
    });
});

describe('workspace PAT routes', function () {
    it('gates a workspace form index on forms-read', function () {
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $this->createForm($user, $workspace);

        Sanctum::actingAs($user, ['workspaces-read']);
        $this->getJson(route('open.workspaces.forms.index', $workspace))
            ->assertForbidden();

        Sanctum::actingAs($user, ['forms-read']);
        $this->getJson(route('open.workspaces.forms.index', $workspace))
            ->assertSuccessful();
    });

    it('conceals a cross-tenant workspace on the form index', function () {
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);

        $intruder = $this->createUser();
        Sanctum::actingAs($intruder, ['forms-read']);

        $this->getJson(route('open.workspaces.forms.index', $workspace))
            ->assertNotFound();
    });

    it('gates workspace update on workspaces-write', function () {
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);

        Sanctum::actingAs($user, ['workspaces-read']);
        $this->putJson(
            route('open.workspaces.update', $workspace),
            ['name' => 'Renamed', 'emoji' => '']
        )->assertForbidden();

        Sanctum::actingAs($user, ['workspaces-write']);
        $this->putJson(
            route('open.workspaces.update', $workspace),
            ['name' => 'Renamed', 'emoji' => '']
        )->assertSuccessful();
    });

    it('conceals a cross-tenant workspace on update', function () {
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);

        $intruder = $this->createUser();
        Sanctum::actingAs($intruder, ['workspaces-write']);

        $this->putJson(
            route('open.workspaces.update', $workspace),
            ['name' => 'Hijack', 'emoji' => '']
        )->assertNotFound();
    });

    it('forbids a readonly member from updating a workspace', function () {
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);
        $readonly = $this->createUser();
        $workspace->users()->attach($readonly, ['role' => 'readonly']);

        Sanctum::actingAs($readonly, ['workspaces-write']);

        $this->putJson(
            route('open.workspaces.update', $workspace),
            ['name' => 'Hijack', 'emoji' => '']
        )->assertForbidden();
    });

    it('gates the workspace user index on workspaces-read', function () {
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);

        Sanctum::actingAs($user, ['workspaces-write']);
        $this->getJson(route('open.workspaces.users.index', $workspace))
            ->assertForbidden();

        Sanctum::actingAs($user, ['workspaces-read']);
        $this->getJson(route('open.workspaces.users.index', $workspace))
            ->assertSuccessful();
    });

    it('conceals a cross-tenant workspace on the user index', function () {
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);

        $intruder = $this->createUser();
        Sanctum::actingAs($intruder, ['workspaces-read']);

        $this->getJson(route('open.workspaces.users.index', $workspace))
            ->assertNotFound();
    });

    it('checks PAT ability before the plan limit in the workspace policy', function () {
        $user = $this->createUser();
        $this->createUserWorkspace($user);

        Sanctum::actingAs($user, []);
        expect((new WorkspacePolicy())->create($user))->toBeFalse();

        Sanctum::actingAs($user, ['workspaces-write']);
        expect((new WorkspacePolicy())->create($user))->toBeInstanceOf(Response::class);
    });
});

describe('form restore and read PAT routes', function () {
    it('gates single-form restore on forms-write', function () {
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);
        $form->delete();

        Sanctum::actingAs($user, ['forms-read']);
        $this->postJson(route('open.forms.restore', ['slug' => $form->slug]))
            ->assertForbidden();

        Sanctum::actingAs($user, ['forms-write']);
        $this->postJson(route('open.forms.restore', ['slug' => $form->slug]), ['expected_revision' => $form->definition_revision])
            ->assertSuccessful();
    });

    it('conceals a cross-tenant trashed form on restore', function () {
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);
        $form = $this->createForm($owner, $workspace);
        $form->delete();

        $intruder = $this->createUser();
        Sanctum::actingAs($intruder, ['forms-write']);

        $this->postJson(route('open.forms.restore', ['slug' => $form->slug]))
            ->assertNotFound();
    });

    it('forbids a readonly member from restoring a trashed form', function () {
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);
        $form = $this->createForm($owner, $workspace);
        $form->delete();
        $readonly = $this->createUser();
        $workspace->users()->attach($readonly, ['role' => 'readonly']);

        Sanctum::actingAs($readonly, ['forms-write']);

        $this->postJson(route('open.forms.restore', ['slug' => $form->slug]))
            ->assertForbidden();
    });

    it('conceals form reads for either accepted ability across tenants', function () {
        $owner = $this->createUser();
        $form = $this->createForm($owner, $this->createUserWorkspace($owner));
        $intruder = $this->createUser();

        foreach (['forms-read', 'manage-integrations'] as $ability) {
            Sanctum::actingAs($intruder, [$ability]);
            $this->getJson(route('open.forms.show', $form))->assertNotFound();
        }
    });
});

describe('integration PAT routes', function () {
    it('conceals the integration index across tenants', function () {
        $owner = $this->createUser();
        $form = $this->createForm($owner, $this->createUserWorkspace($owner));
        $intruder = $this->createUser();

        Sanctum::actingAs($intruder, ['manage-integrations']);

        $this->getJson(route('open.forms.integrations.index', $form))
            ->assertNotFound();
    });

    it('forbids a readonly member from reading the integration index', function () {
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);
        $form = $this->createForm($owner, $workspace);
        $readonly = $this->createUser();
        $workspace->users()->attach($readonly, ['role' => 'readonly']);

        Sanctum::actingAs($readonly, ['manage-integrations']);

        $this->getJson(route('open.forms.integrations.index', $form))
            ->assertForbidden();
    });

    it('gates integration creation on manage-integrations', function () {
        $user = $this->createUser();
        $form = $this->createForm($user, $this->createUserWorkspace($user));

        Sanctum::actingAs($user, ['forms-write']);
        $this->postJson(
            route('open.forms.integrations.create', $form),
            patWebhookPayload()
        )->assertForbidden();

        Sanctum::actingAs($user, ['manage-integrations']);
        $this->postJson(
            route('open.forms.integrations.create', $form),
            patWebhookPayload()
        )->assertSuccessful();
    });

    it('conceals a cross-tenant form on integration creation', function () {
        $owner = $this->createUser();
        $form = $this->createForm($owner, $this->createUserWorkspace($owner));
        $intruder = $this->createUser();

        Sanctum::actingAs($intruder, ['manage-integrations']);

        $this->postJson(
            route('open.forms.integrations.create', $form),
            patWebhookPayload()
        )->assertNotFound();
    });

    it('forbids a readonly member from creating an integration', function () {
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);
        $form = $this->createForm($owner, $workspace);
        $readonly = $this->createUser();
        $workspace->users()->attach($readonly, ['role' => 'readonly']);

        Sanctum::actingAs($readonly, ['manage-integrations']);

        $this->postJson(
            route('open.forms.integrations.create', $form),
            patWebhookPayload()
        )->assertForbidden();
    });

    it('gates integration update on manage-integrations', function () {
        $user = $this->createUser();
        $form = $this->createForm($user, $this->createUserWorkspace($user));
        $integration = createPatWebhookIntegration($form);

        Sanctum::actingAs($user, ['forms-write']);
        $this->putJson(
            route('open.forms.integrations.update', [$form, $integration->id]),
            patWebhookPayload()
        )->assertForbidden();

        Sanctum::actingAs($user, ['manage-integrations']);
        $this->putJson(
            route('open.forms.integrations.update', [$form, $integration->id]),
            patWebhookPayload()
        )->assertSuccessful();
    });

    it('conceals a cross-tenant form on integration update', function () {
        $owner = $this->createUser();
        $form = $this->createForm($owner, $this->createUserWorkspace($owner));
        $integration = createPatWebhookIntegration($form);
        $intruder = $this->createUser();

        Sanctum::actingAs($intruder, ['manage-integrations']);

        $this->putJson(
            route('open.forms.integrations.update', [$form, $integration->id]),
            patWebhookPayload()
        )->assertNotFound();
    });

    it('forbids a readonly member from updating an integration', function () {
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);
        $form = $this->createForm($owner, $workspace);
        $integration = createPatWebhookIntegration($form);
        $readonly = $this->createUser();
        $workspace->users()->attach($readonly, ['role' => 'readonly']);

        Sanctum::actingAs($readonly, ['manage-integrations']);

        $this->putJson(
            route('open.forms.integrations.update', [$form, $integration->id]),
            patWebhookPayload()
        )->assertForbidden();
    });

    it('rejects a mismatched form and integration on update', function () {
        $owner = $this->createUser();
        $victimForm = $this->createForm($owner, $this->createUserWorkspace($owner));
        $victimIntegration = createPatWebhookIntegration($victimForm);
        $attacker = $this->createUser();
        $attackerForm = $this->createForm($attacker, $this->createUserWorkspace($attacker));

        Sanctum::actingAs($attacker, ['manage-integrations']);

        $this->putJson(
            route('open.forms.integrations.update', [$attackerForm, $victimIntegration->id]),
            patWebhookPayload()
        )->assertNotFound();
    });

    it('gates integration deletion on manage-integrations', function () {
        $user = $this->createUser();
        $form = $this->createForm($user, $this->createUserWorkspace($user));
        $integration = createPatWebhookIntegration($form);

        Sanctum::actingAs($user, ['forms-write']);
        $this->deleteJson(
            route('open.forms.integrations.destroy', [$form, $integration->id])
        )->assertForbidden();

        Sanctum::actingAs($user, ['manage-integrations']);
        $this->deleteJson(
            route('open.forms.integrations.destroy', [$form, $integration->id])
        )->assertSuccessful();
    });

    it('conceals a cross-tenant form on integration deletion', function () {
        $owner = $this->createUser();
        $form = $this->createForm($owner, $this->createUserWorkspace($owner));
        $integration = createPatWebhookIntegration($form);
        $intruder = $this->createUser();

        Sanctum::actingAs($intruder, ['manage-integrations']);

        $this->deleteJson(
            route('open.forms.integrations.destroy', [$form, $integration->id])
        )->assertNotFound();
    });

    it('forbids a readonly member from deleting an integration', function () {
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);
        $form = $this->createForm($owner, $workspace);
        $integration = createPatWebhookIntegration($form);
        $readonly = $this->createUser();
        $workspace->users()->attach($readonly, ['role' => 'readonly']);

        Sanctum::actingAs($readonly, ['manage-integrations']);

        $this->deleteJson(
            route('open.forms.integrations.destroy', [$form, $integration->id])
        )->assertForbidden();
    });

    it('rejects a mismatched form and integration on deletion', function () {
        $owner = $this->createUser();
        $victimForm = $this->createForm($owner, $this->createUserWorkspace($owner));
        $victimIntegration = createPatWebhookIntegration($victimForm);
        $attacker = $this->createUser();
        $attackerForm = $this->createForm($attacker, $this->createUserWorkspace($attacker));

        Sanctum::actingAs($attacker, ['manage-integrations']);

        $this->deleteJson(
            route('open.forms.integrations.destroy', [$attackerForm, $victimIntegration->id])
        )->assertNotFound();
    });

    it('gates integration events on manage-integrations', function () {
        $user = $this->createUser();
        $form = $this->createForm($user, $this->createUserWorkspace($user));
        $integration = createPatWebhookIntegration($form);

        Sanctum::actingAs($user, ['forms-read']);
        $this->getJson(
            route('open.forms.integrations.events', [$form, $integration->id])
        )->assertForbidden();

        Sanctum::actingAs($user, ['manage-integrations']);
        $this->getJson(
            route('open.forms.integrations.events', [$form, $integration->id])
        )->assertSuccessful();
    });

    it('conceals a cross-tenant form on integration events', function () {
        $owner = $this->createUser();
        $form = $this->createForm($owner, $this->createUserWorkspace($owner));
        $integration = createPatWebhookIntegration($form);
        $intruder = $this->createUser();

        Sanctum::actingAs($intruder, ['manage-integrations']);

        $this->getJson(
            route('open.forms.integrations.events', [$form, $integration->id])
        )->assertNotFound();
    });

    it('forbids a readonly member from reading integration events', function () {
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);
        $form = $this->createForm($owner, $workspace);
        $integration = createPatWebhookIntegration($form);
        $readonly = $this->createUser();
        $workspace->users()->attach($readonly, ['role' => 'readonly']);

        Sanctum::actingAs($readonly, ['manage-integrations']);

        $this->getJson(
            route('open.forms.integrations.events', [$form, $integration->id])
        )->assertForbidden();
    });

    it('rejects a mismatched form and integration on events', function () {
        $owner = $this->createUser();
        $victimForm = $this->createForm($owner, $this->createUserWorkspace($owner));
        $victimIntegration = createPatWebhookIntegration($victimForm);
        $attacker = $this->createUser();
        $attackerForm = $this->createForm($attacker, $this->createUserWorkspace($attacker));

        Sanctum::actingAs($attacker, ['manage-integrations']);

        $this->getJson(
            route('open.forms.integrations.events', [$attackerForm, $victimIntegration->id])
        )->assertNotFound();
    });

    it('gates integration status changes on manage-integrations', function () {
        $user = $this->createUser();
        $form = $this->createForm($user, $this->createUserWorkspace($user));
        $integration = createPatWebhookIntegration($form);

        Sanctum::actingAs($user, ['forms-write']);
        $this->putJson(
            route('open.forms.integrations.status', [$form, $integration->id]),
            ['status' => 'inactive']
        )->assertForbidden();

        Sanctum::actingAs($user, ['manage-integrations']);
        $this->putJson(
            route('open.forms.integrations.status', [$form, $integration->id]),
            ['status' => 'inactive']
        )->assertSuccessful();
    });

    it('conceals a cross-tenant form on integration status changes', function () {
        $owner = $this->createUser();
        $form = $this->createForm($owner, $this->createUserWorkspace($owner));
        $integration = createPatWebhookIntegration($form);
        $intruder = $this->createUser();

        Sanctum::actingAs($intruder, ['manage-integrations']);

        $this->putJson(
            route('open.forms.integrations.status', [$form, $integration->id]),
            ['status' => 'inactive']
        )->assertNotFound();
    });

    it('forbids a readonly member from changing integration status', function () {
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);
        $form = $this->createForm($owner, $workspace);
        $integration = createPatWebhookIntegration($form);
        $readonly = $this->createUser();
        $workspace->users()->attach($readonly, ['role' => 'readonly']);

        Sanctum::actingAs($readonly, ['manage-integrations']);

        $this->putJson(
            route('open.forms.integrations.status', [$form, $integration->id]),
            ['status' => 'inactive']
        )->assertForbidden();
    });

    it('rejects a mismatched form and integration on status changes', function () {
        $owner = $this->createUser();
        $victimForm = $this->createForm($owner, $this->createUserWorkspace($owner));
        $victimIntegration = createPatWebhookIntegration($victimForm);
        $attacker = $this->createUser();
        $attackerForm = $this->createForm($attacker, $this->createUserWorkspace($attacker));

        Sanctum::actingAs($attacker, ['manage-integrations']);

        $this->putJson(
            route('open.forms.integrations.status', [$attackerForm, $victimIntegration->id]),
            ['status' => 'inactive']
        )->assertNotFound();
    });
});

describe('real bearer-token request boundaries', function () {
    it('authenticates the token user before resolving the current actor', function () {
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);
        $token = $user->createToken('actor-order', ['forms-read'])->plainTextToken;

        $this->withToken($token)
            ->getJson(route('open.workspaces.forms.index', $workspace))
            ->assertOk()
            ->assertJsonFragment(['id' => $form->id]);
    });

    it('conceals a foreign workspace before validating a malformed form create payload', function () {
        $intruder = $this->createUser();
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);
        $token = $intruder->createToken('foreign-form-create', ['forms-write'])->plainTextToken;

        $this->withToken($token)
            ->postJson(route('open.forms.store'), [
                'workspace_id' => $workspace->id,
            ])
            ->assertNotFound();
    });

    it('conceals a foreign form before validating a malformed update payload', function () {
        $owner = $this->createUser();
        $form = $this->createForm($owner, $this->createUserWorkspace($owner));
        $intruder = $this->createUser();
        $token = $intruder->createToken('foreign-form-update', ['forms-write'])->plainTextToken;

        $this->withToken($token)
            ->putJson(route('open.forms.update', $form), [])
            ->assertNotFound();
    });

    it('conceals a foreign form before resolving an invalid integration identifier', function () {
        $owner = $this->createUser();
        $form = $this->createForm($owner, $this->createUserWorkspace($owner));
        $intruder = $this->createUser();
        $token = $intruder->createToken('foreign-integration', ['manage-integrations'])->plainTextToken;

        $this->withToken($token)
            ->postJson(route('open.forms.integrations.create', $form), [
                'integration_id' => '__not_an_integration__',
                'data' => [],
            ])
            ->assertNotFound();
    });

    it('reports invalid integration identifiers to authorized owners', function () {
        $owner = $this->createUser();
        $form = $this->createForm($owner, $this->createUserWorkspace($owner));
        $token = $owner->createToken('invalid-integration', ['manage-integrations'])->plainTextToken;

        $this->withToken($token)
            ->postJson(route('open.forms.integrations.create', $form), [
                'integration_id' => '__not_an_integration__',
                'data' => [],
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('integration_id');
    });
});
