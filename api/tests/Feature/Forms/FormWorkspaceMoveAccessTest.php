<?php

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;

/*
 * Moving a form adds it to the destination workspace, so the mover needs the
 * write access there that creating a form would. Membership alone let a
 * readonly member move their own forms into a workspace they may only read.
 */

function workspaceMoveDestination(User $mover, string $role): Workspace
{
    $destination = test()->createUserWorkspace(test()->createUser());
    $mover->workspaces()->sync([$destination->id => ['role' => $role]], false);

    return $destination;
}

it('refuses to move a form into a workspace where the mover is readonly', function () {
    $mover = $this->actingAsUser();
    $source = $this->createUserWorkspace($mover);
    $form = $this->createForm($mover, $source, ['visibility' => 'draft']);
    $destination = workspaceMoveDestination($mover, 'readonly');

    $this->postJson(route('open.forms.workspace.update', [$form, $destination]), [
        'expected_revision' => $form->definition_revision,
    ])->assertForbidden();

    expect($form->fresh()->workspace_id)->toBe($source->id)
        ->and(Form::where('workspace_id', $destination->id)->count())->toBe(0);
});

it('moves a form into a workspace where the mover may write', function (string $role) {
    $mover = $this->actingAsUser();
    $source = $this->createUserWorkspace($mover);
    $form = $this->createForm($mover, $source, ['visibility' => 'draft']);
    $destination = workspaceMoveDestination($mover, $role);

    $this->postJson(route('open.forms.workspace.update', [$form, $destination]), [
        'expected_revision' => $form->definition_revision,
    ])->assertSuccessful();

    expect($form->fresh()->workspace_id)->toBe($destination->id);
})->with(['user', 'admin']);
