<?php

use App\Http\Resources\FormResource;

function actingAsUnverifiedUser(): \App\Models\User
{
    $user = test()->createUser(['email_verified_at' => null]);
    test()->actingAsUser($user);

    return $user;
}

it('saves public create attempts by unverified users as drafts', function () {
    $user = actingAsUnverifiedUser();
    $workspace = $this->createUserWorkspace($user);

    $payload = (new FormResource($this->makeForm($user, $workspace, ['visibility' => 'public'])))->toArray(request());

    $response = $this->postJson(route('open.forms.store'), $payload)
        ->assertSuccessful()
        ->assertJsonPath('form.visibility', 'draft')
        ->assertJsonPath('email_verification_warning.type', 'email_verification_required')
        ->assertJsonPath('email_verification_warning.code', 'publish_forms');

    $this->assertDatabaseHas('forms', [
        'id' => $response->json('form.id'),
        'visibility' => 'draft',
    ]);
});

it('allows unverified users to create drafts', function () {
    $user = actingAsUnverifiedUser();
    $workspace = $this->createUserWorkspace($user);

    $payload = (new FormResource($this->makeForm($user, $workspace, ['visibility' => 'draft'])))->toArray(request());

    $this->postJson(route('open.forms.store'), $payload)
        ->assertSuccessful()
        ->assertJsonPath('form.visibility', 'draft')
        ->assertJsonMissingPath('email_verification_warning');
});

it('blocks unverified users from publishing existing drafts through full form update', function () {
    $user = actingAsUnverifiedUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'draft']);

    $payload = (new FormResource($form))->toArray(request());
    $payload['visibility'] = 'public';

    $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
        ->assertForbidden()
        ->assertJsonPath('type', 'email_verification_required')
        ->assertJsonPath('code', 'publish_forms');

    expect($form->fresh()->visibility)->toBe('draft');
});

it('blocks unverified users from dashboard publish toggles', function () {
    $user = actingAsUnverifiedUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'draft']);

    $this->patchJson(route('open.dashboard.forms.visibility', $form), [
        'expected_revision' => $form->definition_revision, 'visibility' => 'public',
    ])
        ->assertForbidden()
        ->assertJsonPath('type', 'email_verification_required')
        ->assertJsonPath('code', 'publish_forms');

    expect($form->fresh()->visibility)->toBe('draft');
});

it('duplicates public forms as drafts for unverified users', function () {
    $user = actingAsUnverifiedUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public']);

    $response = $this->postJson(route('open.forms.duplicate', $form), ['expected_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJsonPath('new_form.visibility', 'draft')
        ->assertJsonPath('email_verification_warning.type', 'email_verification_required');

    $this->assertDatabaseHas('forms', [
        'id' => $response->json('new_form.id'),
        'visibility' => 'draft',
    ]);
});

it('restores trashed public forms as drafts for unverified users', function () {
    $user = actingAsUnverifiedUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public']);
    $form->delete();

    $response = $this->postJson(route('open.forms.restore', $form->slug), ['expected_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJsonPath('email_verification_warning.type', 'email_verification_required');

    $payload = $response->json();
    expect($payload['data']['visibility'] ?? $payload['visibility'] ?? null)->toBe('draft');

    expect($form->fresh()->visibility)->toBe('draft');
});

it('says why a bulk restore brought public forms back as drafts for unverified users', function () {
    $user = actingAsUnverifiedUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public']);
    $form->delete();

    $this->postJson(
        route('open.workspaces.forms.trashed.restore-bulk', ['workspace' => $workspace->id]),
        ['slugs' => [$form->slug], 'expected_revisions' => [$form->id => $form->definition_revision]]
    )
        ->assertSuccessful()
        ->assertJsonPath('restored', 1)
        ->assertJsonPath('email_verification_warning.type', 'email_verification_required')
        ->assertJsonPath('email_verification_warning.code', 'publish_forms');

    expect($form->fresh()->visibility)->toBe('draft')
        ->and($form->fresh()->deleted_at)->toBeNull();
});

it('says why a bulk publish kept an unverified user\'s drafts', function () {
    $user = actingAsUnverifiedUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'draft']);

    $this->postJson(route('open.forms.bulk', $workspace->id), [
        'action' => 'publish',
        'ids' => [$form->id],
        'expected_revisions' => [$form->id => $form->definition_revision],
    ])
        ->assertOk()
        ->assertJsonPath('updated', 0)
        ->assertJsonPath('failed', [$form->id])
        ->assertJsonPath('email_verification_warning.type', 'email_verification_required')
        ->assertJsonPath('email_verification_warning.code', 'publish_forms')
        ->assertJsonMissingPath('plan_limit_warning');

    expect($form->fresh()->visibility)->toBe('draft');
});

it('says which plan limit kept drafts out of a bulk publish', function () {
    config()->set('plans.tiers.free.limits.forms', 1);
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public']);
    $draft = $this->createForm($user, $workspace, ['visibility' => 'draft']);

    $this->postJson(route('open.forms.bulk', $workspace->id), [
        'action' => 'publish',
        'ids' => [$draft->id],
        'expected_revisions' => [$draft->id => $draft->definition_revision],
    ])
        ->assertOk()
        ->assertJsonPath('failed', [$draft->id])
        ->assertJsonPath('plan_limit_warning.type', 'plan_limit')
        ->assertJsonPath('plan_limit_warning.code', 'active_forms')
        ->assertJsonPath('plan_limit_warning.limit', 1)
        ->assertJsonMissingPath('email_verification_warning');

    expect($draft->fresh()->visibility)->toBe('draft');
});

it('adds no publish warnings to a bulk publish that went through', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $draft = $this->createForm($user, $workspace, ['visibility' => 'draft']);

    $this->postJson(route('open.forms.bulk', $workspace->id), [
        'action' => 'publish',
        'ids' => [$draft->id],
        'expected_revisions' => [$draft->id => $draft->definition_revision],
    ])
        ->assertOk()
        ->assertJsonPath('updated', 1)
        ->assertJsonMissingPath('plan_limit_warning')
        ->assertJsonMissingPath('email_verification_warning');

    expect($draft->fresh()->visibility)->toBe('public');
});
