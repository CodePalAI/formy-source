<?php

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use Laravel\Sanctum\Sanctum;

describe('Public API Policy Tests', function () {
    // Test Form Policies
    it('allows read-only token to list forms but not create them', function () {
        // Arrange
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $this->createForm($user, $workspace);
        $form = $this->makeForm($user, $workspace);
        $formData = new \App\Http\Resources\FormResource($form);

        // Act & Assert: Add 'workspaces-read' to pass the FormController's workspace authorization check.
        Sanctum::actingAs($user, ['forms-read']);

        $this->getJson(route('open.forms.index-all'))
            ->assertSuccessful();

        $this->postJson(route('open.forms.store'), $formData->toArray(request()))
            ->assertForbidden();
    });

    it('allows write token to create a form', function () {
        // Arrange
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->makeForm($user, $workspace);

        // Act & Assert
        Sanctum::actingAs($user, ['forms-write']);

        $formData = new \App\Http\Resources\FormResource($form);
        $this->postJson(route('open.forms.store'), $formData->toArray(request()))
            ->assertSuccessful();
    });

    // Submission routes are intentionally NOT in config/sanctum-routes.php's
    // ability map (no dedicated submission scope exists yet), so a Sanctum
    // PAT gets a 404 regardless of the abilities it carries — see
    // `SanctumRouteAbilityContractTest` for the containment contract.
    it('404s a token hitting submissions.index regardless of ability', function () {
        // Arrange
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);
        $form->submissions()->create(['data' => []]);

        // Act & Assert
        Sanctum::actingAs($user, ['forms-read']);

        $this->getJson(route('open.forms.submissions.index', ['form' => $form]))
            ->assertNotFound();
    });

    it('404s a forms-read token hitting submissions.destroy', function () {
        // Arrange
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);
        $submission = $form->submissions()->create(['data' => []]);

        // Act & Assert
        Sanctum::actingAs($user, ['forms-read']);

        $this->deleteJson(route('open.forms.submissions.destroy', ['form' => $form, 'submission_id' => $submission->id]))
            ->assertNotFound();
    });

    it('404s a forms-write token hitting submissions.destroy', function () {
        // Arrange
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);
        $submission = $form->submissions()->create(['data' => []]);

        // Act & Assert: even the broadest write ability can't reach a route
        // that's absent from the mapping — this is a route-level fail-closed
        // block, not a scope mismatch.
        Sanctum::actingAs($user, ['forms-write']);

        $this->deleteJson(route('open.forms.submissions.destroy', ['form' => $form, 'submission_id' => $submission->id]))
            ->assertNotFound();
    });

    // Test Cross-User Authorization
    it('forbids a token from accessing the resources of another user', function () {
        // Arrange
        $userA = $this->createUser();
        $userB = $this->createUser();
        $workspaceB = $this->createUserWorkspace($userB);
        $formB = $this->createForm($userB, $workspaceB);

        // Act
        Sanctum::actingAs($userA, ['forms-read']);

        // A correctly scoped PAT still cannot learn whether another tenant's
        // resource id exists.
        $this->getJson(route('open.forms.show', ['form' => $formB]))
            ->assertNotFound();

        // Submissions.index is unmapped for PATs, so it's a 404 before the
        // cross-tenant policy ever runs.
        $this->getJson(route('open.forms.submissions.index', ['form' => $formB]))
            ->assertNotFound();
    });
});
