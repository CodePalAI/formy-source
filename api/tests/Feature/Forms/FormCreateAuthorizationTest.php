<?php

use App\Http\Resources\FormResource;

it('forbids readonly workspace members from creating forms in that workspace', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);

    $readonly = $this->createUser();
    $readonly->workspaces()->sync([$workspace->id => ['role' => 'readonly']], false);

    $this->actingAs($readonly, 'api');

    $payload = (new FormResource($this->makeForm($readonly, $workspace)))->toArray(request());

    $this->postJson(route('open.forms.store'), $payload)
        ->assertForbidden();
});

it('forbids creating forms in a workspace the user does not own', function () {
    $workspaceOwner = $this->createUser();
    $workspace = $this->createUserWorkspace($workspaceOwner);

    $attacker = $this->actingAsUser();

    $payload = (new FormResource($this->makeForm($attacker, $workspace)))->toArray(request());

    $this->postJson(route('open.forms.store'), $payload)
        ->assertForbidden();
});
