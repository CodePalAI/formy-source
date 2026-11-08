<?php

use App\Http\Resources\WorkspaceResource;
use App\Models\UserFeatureFlag;
use App\Models\Workspace;
use App\Services\Evidence\Admission\ProfileAdmission;
use Illuminate\Http\Request;

beforeEach(function (): void {
    config(['evidence.enabled' => false, 'evidence.pilot_workspace_ids' => []]);
});

function protectedSigningOfferedFor($test, Workspace $workspace): mixed
{
    return collect($test->getJson(route('open.workspaces.index'))->assertOk()->json())
        ->firstWhere('id', $workspace->id)['protected_signing_offered'] ?? 'missing';
}

it('offers nothing while the evidence service is disabled, even to a pilot workspace', function () {
    $owner = $this->createUserOnTier('pro');
    $workspace = $this->createUserWorkspace($owner);
    config(['evidence.pilot_workspace_ids' => [(string) $workspace->id]]);
    $this->actingAsUser($owner);

    expect(protectedSigningOfferedFor($this, $workspace))->toBeFalse()
        ->and(ProfileAdmission::offeredTo($workspace))->toBeFalse();
});

it('offers nothing to a workspace outside the pilot and without a grant', function () {
    config(['evidence.enabled' => true]);
    $owner = $this->createUserOnTier('pro');
    $workspace = $this->createUserWorkspace($owner);
    $this->actingAsUser($owner);

    expect(protectedSigningOfferedFor($this, $workspace))->toBeFalse();
});

it('offers the profile to a pilot workspace once the service is enabled', function () {
    config(['evidence.enabled' => true]);
    $owner = $this->createUserOnTier('pro');
    $workspace = $this->createUserWorkspace($owner);
    config(['evidence.pilot_workspace_ids' => [(string) $workspace->id]]);
    $this->actingAsUser($owner);

    expect(protectedSigningOfferedFor($this, $workspace))->toBeTrue();
});

it('offers the profile through an account grant once the service is enabled', function () {
    config(['evidence.enabled' => true]);
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    UserFeatureFlag::create(['user_id' => $owner->id, 'flag' => 'protected_signing', 'enabled' => true]);
    $this->actingAsUser($owner);

    expect(protectedSigningOfferedFor($this, $workspace->fresh()))->toBeTrue();
});

it('treats a missing workspace as not offered', function () {
    config(['evidence.enabled' => true]);

    expect(ProfileAdmission::offeredTo(null))->toBeFalse();
});

it('keeps the flag out of the public workspace shape', function () {
    config(['evidence.enabled' => true]);
    $workspace = $this->createUserWorkspace($this->createUserOnTier('pro'));
    config(['evidence.pilot_workspace_ids' => [(string) $workspace->id]]);

    $payload = (new WorkspaceResource($workspace))->restrictForGuest()->resolve(Request::create('/'));

    expect($payload)->not->toHaveKey('protected_signing_offered');
});
