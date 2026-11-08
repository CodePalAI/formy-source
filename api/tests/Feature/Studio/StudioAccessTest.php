<?php

use App\Models\Studio\StudioWorkspaceAccess;
use App\Models\User;
use Illuminate\Support\Facades\Artisan;
use Tests\Helpers\StudioFakes;

/**
 * Who may open the Document Studio: a workspace with the `document_studio`
 * plan feature (false on every tier, granted by the account flag), a
 * workspace on the pilot's `studio_workspace_access` allowlist while the flag
 * takes over, and Formy staff.
 */
beforeEach(function () {
    StudioFakes::configure();
    StudioFakes::engine();
});

it('keeps the studio closed to a workspace that is not on the allowlist', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $this->actingAsUser($user);

    $this->getJson(route('studio.access', $workspace))->assertOk()->assertExactJson(['enabled' => false, 'can_write' => false]);
    $this->getJson(route('studio.documents.index', $workspace))->assertForbidden()
        ->assertJsonPath('message', trans('studio.not_available'));
});

it('opens for every member of an allowlisted workspace', function () {
    [, $workspace] = StudioFakes::actingMember();

    $this->getJson(route('studio.access', $workspace))->assertOk()->assertExactJson(['enabled' => true, 'can_write' => true]);
    $this->getJson(route('studio.documents.index', $workspace))->assertOk();
});

it('never opens a workspace to someone who is not a member of it', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    StudioFakes::grant($workspace);

    $this->actingAsUser($this->createUser());

    $this->getJson(route('studio.access', $workspace))->assertForbidden();
    $this->getJson(route('studio.documents.index', $workspace))->assertForbidden();
});

it('lets Formy staff in to a member workspace before it is allowlisted', function () {
    $staff = $this->createUser(['email' => 'staff@formy.test']);
    config(['opnform.moderator_emails' => ['staff@formy.test']]);
    $workspace = $this->createUserWorkspace($staff);
    $this->actingAsUser($staff);

    $this->getJson(route('studio.access', $workspace))->assertOk()->assertJsonPath('enabled', true);
    $this->getJson(route('studio.documents.index', $workspace))->assertOk();
});

it('lets a read-only member look but not change anything', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    StudioFakes::grant($workspace);
    $reader = $this->createUser();
    $reader->workspaces()->attach($workspace->id, ['role' => User::ROLE_READONLY]);
    $this->actingAsUser($reader);

    $this->getJson(route('studio.access', $workspace))->assertOk()->assertExactJson(['enabled' => true, 'can_write' => false]);
    $this->getJson(route('studio.documents.index', $workspace))->assertOk();
    $this->postJson(route('studio.runs.store', $workspace), ['instruction' => 'שנו את השם'])
        ->assertForbidden()
        ->assertJsonPath('message', trans('studio.read_only'));
});

it('is a plan feature no tier sells, granted per account by the document_studio flag', function () {
    expect(\App\Service\FeatureFlags\FeatureFlags::definitions()['document_studio'] ?? null)->toMatchArray(['plan_feature' => 'document_studio', 'dangerous' => false]);
    expect((array) config('plans.tiers'))->toHaveCount(5);
    foreach ((array) config('plans.tiers') as $tier => $plan) {
        expect($plan['features']['document_studio'] ?? null)->toBeFalse("tier {$tier}");
    }
});

it('opens for every member of a workspace whose administrator holds the flag, with no allowlist, and says so in its features', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    $member = $this->createUser();
    $workspace->users()->attach($member->id, ['role' => User::ROLE_USER]);
    $this->actingAsUser($member);

    $this->getJson(route('studio.access', $workspace))->assertOk()->assertJsonPath('enabled', false);

    \App\Service\FeatureFlags\FeatureFlags::set($owner, 'document_studio', true);

    expect(StudioWorkspaceAccess::find($workspace->id))->toBeNull();
    $this->getJson(route('studio.access', $workspace))->assertOk()->assertJsonPath('enabled', true);
    $this->getJson(route('studio.documents.index', $workspace))->assertOk();
    expect(collect($this->getJson(route('open.workspaces.index'))->assertOk()->json())->firstWhere('id', $workspace->id)['features']['document_studio'])->toBeTrue();

    // Revoked: closed again, and nothing deleted.
    \App\Service\FeatureFlags\FeatureFlags::set($owner, 'document_studio', false);
    $this->getJson(route('studio.documents.index', $workspace))->assertForbidden();
    expect(collect($this->getJson(route('open.workspaces.index'))->assertOk()->json())->firstWhere('id', $workspace->id)['features']['document_studio'])->toBeFalse();
});

it('keeps the allowlist open, and staff, when entitlements cannot be read', function () {
    [, $workspace] = StudioFakes::actingMember();
    $broken = \Mockery::mock(\App\Models\Workspace::class)->makePartial();
    $broken->shouldReceive('hasFeature')->andThrow(new \App\Service\Plans\EntitlementException(\App\Service\Plans\EntitlementFailure::Unavailable));
    $broken->id = $workspace->id;

    expect(app(\App\Service\Studio\StudioAccess::class)->workspaceFlagged($broken))->toBeFalse();
    $this->getJson(route('studio.documents.index', $workspace))->assertOk();
});

it('gives the flag to the administrators of studio workspaces from the console, once, and audited', function () {
    $owner = $this->createUser(['email' => 'owner@btl.test']);
    $workspace = $this->createUserWorkspace($owner);
    $member = $this->createUser(['email' => 'member@btl.test']);
    $workspace->users()->attach($member->id, ['role' => User::ROLE_USER]);
    config(['opnform.admin_emails' => ['staff@formy.test']]);
    $staff = $this->createUser(['email' => 'staff@formy.test']);
    $workspace->users()->attach($staff->id, ['role' => User::ROLE_ADMIN]);
    $closed = $this->createUserWorkspace($this->createUser(['email' => 'other@btl.test']));
    StudioFakes::grant($workspace);
    $holds = fn (string $email) => \App\Service\FeatureFlags\FeatureFlags::userHas(User::where('email', $email)->first(), 'document_studio');

    expect(Artisan::call('studio:grant-flag', ['--dry-run' => true]))->toBe(0);
    expect(Artisan::output())->toContain('owner@btl.test')->toContain('grant')->toContain('skipped: Formy staff')->not->toContain('member@btl.test')
        ->and($holds('owner@btl.test'))->toBeFalse();

    expect(Artisan::call('studio:grant-flag'))->toBe(0);
    expect($holds('owner@btl.test'))->toBeTrue()
        ->and($holds('staff@formy.test'))->toBeFalse()
        ->and($holds('other@btl.test'))->toBeFalse()
        ->and(\App\Models\AdminAuditLog::query()->where('action', 'user.feature_flag')->where('target_id', $owner->id)->count())->toBe(1);

    // A second run changes nothing; a workspace named outright is reached too.
    Artisan::call('studio:grant-flag');
    expect(Artisan::output())->toContain('already holds it')
        ->and(\App\Models\AdminAuditLog::query()->where('action', 'user.feature_flag')->count())->toBe(1);
    expect(Artisan::call('studio:grant-flag', ['workspace' => [(string) $closed->id]]))->toBe(0)
        ->and($holds('other@btl.test'))->toBeTrue();

    expect(Artisan::call('studio:grant-flag', ['workspace' => [(string) $workspace->id], '--revoke' => true]))->toBe(0)
        ->and($holds('owner@btl.test'))->toBeFalse();
    expect(Artisan::call('studio:grant-flag', ['workspace' => ['999999']]))->toBe(1);
});

it('gives the flag to an account named from the console, Formy staff included, audited', function () {
    config(['opnform.admin_emails' => ['tomer@formy.test']]);
    $staff = $this->createUser(['email' => 'tomer@formy.test']);
    $workspace = $this->createUserWorkspace($staff);
    $presenter = $this->createUser(['email' => 'presenter@btl.test']);
    $holds = fn (User $user) => \App\Service\FeatureFlags\FeatureFlags::userHas($user->fresh(), 'document_studio');
    $audits = fn () => \App\Models\AdminAuditLog::query()->where('action', 'user.feature_flag');

    expect(Artisan::call('studio:grant-flag', ['--user' => [(string) $staff->id], '--dry-run' => true]))->toBe(0);
    expect(Artisan::output())->toContain('tomer@formy.test')->toContain('grant')
        ->and($holds($staff))->toBeFalse();

    // Named, a staff account is changed too, and its workspace says so.
    expect(Artisan::call('studio:grant-flag', ['--user' => [(string) $staff->id, 'Presenter@BTL.test'], '--note' => 'BTL demo']))->toBe(0);
    expect($holds($staff))->toBeTrue()
        ->and($holds($presenter))->toBeTrue()
        ->and($workspace->fresh()->hasFeature('document_studio'))->toBeTrue()
        ->and($audits()->where('target_id', (string) $staff->id)->first()->meta)
        ->toMatchArray(['flag' => 'document_studio', 'enabled' => true, 'note' => 'BTL demo', 'named' => true, 'staff' => true]);

    // Only the accounts named: no allowlisted workspace was reached, and a second run changes nothing.
    Artisan::call('studio:grant-flag', ['--user' => [(string) $staff->id]]);
    expect(Artisan::output())->toContain('already holds it')->not->toContain('The studio is not open')
        ->and($audits()->count())->toBe(2);

    expect(Artisan::call('studio:grant-flag', ['--user' => ['tomer@formy.test'], '--revoke' => true]))->toBe(0)
        ->and($holds($staff))->toBeFalse();
    // An unknown account changes nobody.
    expect(Artisan::call('studio:grant-flag', ['--user' => ['presenter@btl.test', 'nobody@btl.test'], '--revoke' => true]))->toBe(1)
        ->and($holds($presenter))->toBeTrue();
});

it('is opened, listed and closed from the console', function () {
    $owner = $this->createUser(['email' => 'owner@btl.test']);
    $workspace = $this->createUserWorkspace($owner);

    expect(Artisan::call('studio:access', ['workspace' => (string) $workspace->id, '--enable' => true, '--note' => 'BTL demo']))->toBe(0);
    expect(StudioWorkspaceAccess::find($workspace->id))->not->toBeNull()
        ->and(StudioWorkspaceAccess::find($workspace->id)->note)->toBe('BTL demo');

    Artisan::call('studio:access', ['--list' => true]);
    expect(Artisan::output())->toContain((string) $workspace->id)->toContain('BTL demo');

    expect(Artisan::call('studio:access', ['workspace' => 'owner@btl.test', '--disable' => true]))->toBe(0);
    expect(StudioWorkspaceAccess::find($workspace->id))->toBeNull();

    expect(Artisan::call('studio:access', ['workspace' => 'owner@btl.test', '--disable' => true]))->toBe(0);
    expect(Artisan::output())->toContain('was not open');

    Artisan::call('studio:access', ['workspace' => (string) $workspace->id, '--enable' => true]);
    expect(Artisan::call('studio:access', ['workspace' => (string) $workspace->id, '--enable' => true]))->toBe(0);
    expect(Artisan::output())->toContain('already open')
        ->and(StudioWorkspaceAccess::query()->where('workspace_id', $workspace->id)->count())->toBe(1);

    expect(Artisan::call('studio:access', ['workspace' => '999999', '--enable' => true]))->toBe(1);
    expect(Artisan::call('studio:access', ['workspace' => (string) $workspace->id]))->toBe(1);
});
