<?php

use App\Models\Morning\MorningConnection;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
|--------------------------------------------------------------------------
| Morning connection endpoints
|--------------------------------------------------------------------------
|
| The HTTP surface for accounting credentials. Order of gates matters: a
| workspace without the feature must not even learn which connections exist —
| unless it already holds some, in which case listing and revoking stay open
| whatever the plan, the allowlist or the kill switch say. Revocation is the
| one action whose purpose is to stop the install holding live keys, so it
| cannot be gated on the install still being entitled to use them.
|
*/

beforeEach(function () {
    config(['morning.enabled' => true]);
});

function morningAdminWorkspace(object $test): array
{
    $user = $test->actingAsEnterpriseUser();
    $workspace = $test->createUserWorkspace($user);

    return [$user, $workspace];
}

it('lists stored connections even when the kill switch is off', function () {
    // Revoking is the only thing an admin can still do in this state, and it
    // starts from this list. A workspace that holds no credentials keeps the
    // denial — see the two tests below.
    [, $workspace] = morningAdminWorkspace($this);
    MorningConnection::factory()->create(['workspace_id' => $workspace->id]);

    config(['morning.enabled' => false]);

    $this->getJson(route('open.workspaces.morning-connections.index', $workspace->id))
        ->assertSuccessful()
        ->assertJsonCount(1, 'data');
});

it('refuses to expose connections when the kill switch is off and none are stored', function () {
    [, $workspace] = morningAdminWorkspace($this);

    config(['morning.enabled' => false]);

    $this->getJson(route('open.workspaces.morning-connections.index', $workspace->id))
        ->assertStatus(404)
        ->assertJsonPath('type', 'integration_unavailable');
});

it('refuses to expose connections to a workspace without the plan feature', function () {
    $user = $this->actingAsTierUser('lite');
    $workspace = $this->createUserWorkspace($user);

    $this->getJson(route('open.workspaces.morning-connections.index', $workspace->id))
        ->assertStatus(403)
        ->assertJsonPath('code', 'morning_integration');
});

it('never leaks another workspace connection through a guessed id', function () {
    [, $ownWorkspace] = morningAdminWorkspace($this);

    $victim = $this->createUser();
    $victimWorkspace = $this->createUserWorkspace($victim);
    $victimConnection = MorningConnection::factory()->verified()->create([
        'workspace_id' => $victimWorkspace->id,
        'api_key_secret' => 'victim-secret',
    ]);

    // Correct (own) workspace in the URL, someone else's connection id.
    $this->getJson(route('open.workspaces.morning-connections.show', [
        $ownWorkspace->id, $victimConnection->id,
    ]))->assertStatus(404);

    // And the honest attempt: the victim's workspace id too.
    $this->getJson(route('open.workspaces.morning-connections.show', [
        $victimWorkspace->id, $victimConnection->id,
    ]))->assertStatus(403);

    $this->postJson(route('open.workspaces.morning-connections.move-forms', [
        $ownWorkspace->id, $victimConnection->id,
    ]), ['to_connection_id' => $victimConnection->id, 'confirm' => true])->assertStatus(404);

    $this->deleteJson(route('open.workspaces.morning-connections.destroy', [
        $ownWorkspace->id, $victimConnection->id,
    ]))->assertStatus(404);

    expect($victimConnection->fresh()->api_key_secret)->toBe('victim-secret')
        ->and($victimConnection->fresh()->status)->toBe(MorningConnection::STATUS_VERIFIED);
});

it('blocks a non-admin workspace member from credential management', function () {
    [, $workspace] = morningAdminWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    $member = User::factory()->create();
    $member->workspaces()->sync([$workspace->id => ['role' => 'user']], false);
    $this->actingAs($member);

    $this->getJson(route('open.workspaces.morning-connections.show', [$workspace->id, $connection->id]))
        ->assertStatus(403);

    $this->postJson(route('open.workspaces.morning-connections.test', [$workspace->id, $connection->id]))
        ->assertStatus(403);

    $this->getJson(route('open.workspaces.morning-connections.disconnect-impact', [$workspace->id, $connection->id]))
        ->assertStatus(403);

    $this->deleteJson(route('open.workspaces.morning-connections.destroy', [$workspace->id, $connection->id]))
        ->assertStatus(403);
});

it('does not list connections to a non-admin member either', function () {
    [, $workspace] = morningAdminWorkspace($this);
    MorningConnection::factory()->verified()->create([
        'workspace_id' => $workspace->id,
        'business' => ['id' => 'biz_1', 'name' => 'Acme', 'tax_id' => '514999999'],
    ]);

    $member = User::factory()->create();
    $member->workspaces()->sync([$workspace->id => ['role' => 'user']], false);
    $this->actingAs($member);

    // The list resource carries the verified business — including its tax id —
    // and the fingerprint of the live key. Gating `show` but not `index` would
    // hand both to anyone who was added to edit a form.
    $this->getJson(route('open.workspaces.morning-connections.index', $workspace->id))
        ->assertStatus(403);
});

it('refuses to repoint a connection at another environment', function () {
    [, $workspace] = morningAdminWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create([
        'workspace_id' => $workspace->id,
        'environment' => MorningConnection::ENVIRONMENT_SANDBOX,
    ]);

    // Sending `environment` is silently ignored rather than honoured: a
    // sandbox connection that quietly becomes production would issue real
    // documents from configuration approved against test data.
    $this->putJson(route('open.workspaces.morning-connections.update', [$workspace->id, $connection->id]), [
        'name' => 'Renamed',
        'environment' => MorningConnection::ENVIRONMENT_PRODUCTION,
    ])->assertSuccessful();

    expect($connection->fresh()->environment)->toBe(MorningConnection::ENVIRONMENT_SANDBOX)
        ->and($connection->fresh()->name)->toBe('Renamed');
});

it('disconnects without destroying the audit trail', function () {
    [, $workspace] = morningAdminWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    $this->deleteJson(route('open.workspaces.morning-connections.destroy', [$workspace->id, $connection->id]))
        ->assertSuccessful();

    $trashed = MorningConnection::withTrashed()->find($connection->id);

    expect($trashed)->not->toBeNull()
        ->and($trashed->status)->toBe(MorningConnection::STATUS_REVOKED)
        ->and($trashed->isUsable())->toBeFalse();

    $this->getJson(route('open.workspaces.morning-connections.index', $workspace->id))
        ->assertSuccessful()
        ->assertJsonCount(0, 'data');
});

it('verifies a connection and records the fiscal facts it points at', function () {
    [, $workspace] = morningAdminWorkspace($this);
    $connection = MorningConnection::factory()->create(['workspace_id' => $workspace->id]);

    Illuminate\Support\Facades\Http::fake([
        '*/oauth/token' => Illuminate\Support\Facades\Http::response(morningTokenBody('token-abc')),
        '*/documents/info*' => Illuminate\Support\Facades\Http::response(morningDocumentInfoBody()),
    ]);

    // Morning publishes no business-profile endpoint, so a name is simply not
    // obtainable. What it does expose — the VAT rate and the next serial in
    // the series — is what actually distinguishes one business from another.
    $this->postJson(route('open.workspaces.morning-connections.test', [$workspace->id, $connection->id]))
        ->assertSuccessful()
        ->assertJsonPath('data.status', MorningConnection::STATUS_VERIFIED)
        ->assertJsonPath('data.is_usable', true)
        ->assertJsonPath('data.business.vat_rate', 0.18)
        ->assertJsonPath('data.business.next_document_number', 50041);
});

it('marks a connection invalid when the provider rejects its credentials', function () {
    [, $workspace] = morningAdminWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    Illuminate\Support\Facades\Http::fake([
        '*/oauth/token' => Illuminate\Support\Facades\Http::response(['error' => 'invalid_client', 'error_description' => 'bad key'], 401),
    ]);

    $this->postJson(route('open.workspaces.morning-connections.test', [$workspace->id, $connection->id]))
        ->assertStatus(422)
        ->assertJsonPath('error_code', 'partner_cancelled')
        ->assertJsonPath('data.status', MorningConnection::STATUS_INVALID)
        ->assertJsonPath('data.is_usable', false);
});

it('checks again with a fresh token exchange, never a cached token', function () {
    // Live sandbox test, step 17: Formy kept a token for up to 50 minutes
    // after the owner removed it inside Morning. "Check again" must ask
    // Morning about the key itself, so the owner sees "cancelled in Morning"
    // at once.
    [, $workspace] = morningAdminWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);
    $tokens = app(App\Service\Morning\MorningTokenProvider::class);
    Illuminate\Support\Facades\Cache::put($tokens->cacheKey($connection), 'cached-token', 3000);

    Illuminate\Support\Facades\Http::fake([
        '*/oauth/token' => Illuminate\Support\Facades\Http::response(['error' => 'invalid_client'], 401),
        '*/documents/info*' => Illuminate\Support\Facades\Http::response(morningDocumentInfoBody()),
    ]);

    $this->postJson(route('open.workspaces.morning-connections.test', [$workspace->id, $connection->id]))
        ->assertStatus(422)
        ->assertJsonPath('error_code', 'partner_cancelled')
        ->assertJsonPath('data.status', MorningConnection::STATUS_INVALID);

    Illuminate\Support\Facades\Http::assertSentCount(1);
    Illuminate\Support\Facades\Http::assertSent(fn ($request) => str_ends_with($request->url(), '/oauth/token'));
    expect(Illuminate\Support\Facades\Cache::get($tokens->cacheKey($connection)))->toBeNull();
});

it('reads the business with the token it just minted, not a cached one', function () {
    [, $workspace] = morningAdminWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);
    $tokens = app(App\Service\Morning\MorningTokenProvider::class);
    Illuminate\Support\Facades\Cache::put($tokens->cacheKey($connection), 'cached-token', 3000);

    Illuminate\Support\Facades\Http::fake([
        '*/oauth/token' => Illuminate\Support\Facades\Http::response(morningTokenBody('fresh-token')),
        '*/documents/info*' => Illuminate\Support\Facades\Http::response(morningDocumentInfoBody()),
    ]);

    $this->postJson(route('open.workspaces.morning-connections.test', [$workspace->id, $connection->id]))
        ->assertSuccessful()
        ->assertJsonPath('data.status', MorningConnection::STATUS_VERIFIED);

    Illuminate\Support\Facades\Http::assertSent(fn ($request) => str_ends_with($request->url(), '/oauth/token'));
    Illuminate\Support\Facades\Http::assertSent(fn ($request) => str_contains($request->url(), '/documents/info')
        && $request->hasHeader('Authorization', 'Bearer fresh-token'));
    Illuminate\Support\Facades\Http::assertNotSent(fn ($request) => $request->hasHeader('Authorization', 'Bearer cached-token'));
});

it('does not call a connection verified when the document API refuses to read for it', function () {
    [, $workspace] = morningAdminWorkspace($this);
    $connection = MorningConnection::factory()->create(['workspace_id' => $workspace->id]);

    Illuminate\Support\Facades\Http::fake([
        '*/oauth/token' => Illuminate\Support\Facades\Http::response(morningTokenBody('token-abc')),
        '*/documents/info*' => Illuminate\Support\Facades\Http::response([], 404),
    ]);

    // A token proves the key at Morning's sign-in service; documents are issued
    // by a different service. A check is only a check if the key works there.
    $this->postJson(route('open.workspaces.morning-connections.test', [$workspace->id, $connection->id]))
        ->assertStatus(422)
        ->assertJsonPath('error_code', 'verification_failed')
        ->assertJsonPath('data.status', MorningConnection::STATUS_INVALID);
});

it('does not let a transport failure mark a connection invalid', function () {
    [, $workspace] = morningAdminWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    Illuminate\Support\Facades\Http::fake(
        fn () => throw new Illuminate\Http\Client\ConnectionException('down')
    );

    $this->postJson(route('open.workspaces.morning-connections.test', [$workspace->id, $connection->id]))
        ->assertStatus(422)
        ->assertJsonPath('outcome', 'retryable');

    // Formy being unable to reach Morning says nothing about the credential.
    expect($connection->fresh()->status)->toBe(MorningConnection::STATUS_VERIFIED);
});

it('lets an admin revoke credentials after the plan feature lapses', function () {
    // `destroy` is the only writer of STATUS_REVOKED in the application. If it
    // required the workspace to still be entitled to Morning, a customer who
    // cancelled could never retire their own accounting keys — the one action
    // whose entire purpose is to stop the install holding them.
    // A workspace on a tier without the feature, holding credentials issued
    // while it still had one — the state a downgrade or cancellation leaves.
    $user = $this->actingAsTierUser('lite');
    $workspace = $this->createUserWorkspace($user);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    expect(App\Service\Morning\MorningAvailability::planAllows($workspace->fresh()))->toBeFalse();

    $this->getJson(route('open.workspaces.morning-connections.index', $workspace->id))
        ->assertSuccessful()
        ->assertJsonCount(1, 'data');

    $this->deleteJson(route('open.workspaces.morning-connections.destroy', [$workspace->id, $connection->id]))
        ->assertSuccessful();

    expect($connection->fresh()->status)->toBe(MorningConnection::STATUS_REVOKED)
        ->and($connection->fresh()->trashed())->toBeTrue();
});

it('lets an admin revoke credentials after the workspace leaves the pilot allowlist', function () {
    [, $workspace] = morningAdminWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    config(['morning.workspace_allowlist' => [$workspace->id + 1000]]);

    $this->deleteJson(route('open.workspaces.morning-connections.destroy', [$workspace->id, $connection->id]))
        ->assertSuccessful();

    expect($connection->fresh()->status)->toBe(MorningConnection::STATUS_REVOKED);
});

it('lets an admin revoke credentials while the kill switch is off', function () {
    [, $workspace] = morningAdminWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    config(['morning.enabled' => false]);

    $this->deleteJson(route('open.workspaces.morning-connections.destroy', [$workspace->id, $connection->id]))
        ->assertSuccessful();

    expect($connection->fresh()->status)->toBe(MorningConnection::STATUS_REVOKED);
});

it('still refuses revocation to a non-admin member once the gate is lifted', function () {
    [, $workspace] = morningAdminWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    $member = $this->createUser();
    $workspace->users()->sync([$member->id => ['role' => User::ROLE_USER]], false);
    $this->actingAs($member);

    config(['morning.enabled' => false]);

    $this->deleteJson(route('open.workspaces.morning-connections.destroy', [$workspace->id, $connection->id]))
        ->assertStatus(403);

    expect($connection->fresh()->status)->not->toBe(MorningConnection::STATUS_REVOKED);
});

it('tells an admin the workspace still holds Morning credentials even when Morning is off', function () {
    // The workspace settings tab is the only route in the product to
    // `destroy`, the sole writer of `revoked`. Round 10 ungated the endpoint;
    // this is the flag that keeps the tab reachable so the endpoint can be
    // called at all.
    $user = $this->actingAsTierUser('enterprise');
    $workspace = $this->createUserWorkspace($user);
    MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    config(['morning.enabled' => false]);

    $row = collect($this->getJson(route('open.workspaces.index'))->json())
        ->firstWhere('id', $workspace->id);

    expect($row['has_morning_connections'])->toBeTrue();
});

it('reports no Morning credentials for a workspace that has none', function () {
    $user = $this->actingAsTierUser('enterprise');
    $workspace = $this->createUserWorkspace($user);

    $row = collect($this->getJson(route('open.workspaces.index'))->json())
        ->firstWhere('id', $workspace->id);

    expect($row['has_morning_connections'])->toBeFalse();
});

it('drops the flag once every connection is revoked', function () {
    // Revocation soft-deletes, so the tab retires itself rather than lingering
    // forever on a workspace that finished cleaning up.
    $user = $this->actingAsTierUser('enterprise');
    $workspace = $this->createUserWorkspace($user);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    $this->deleteJson(route('open.workspaces.morning-connections.destroy', [$workspace->id, $connection->id]))
        ->assertSuccessful();

    // Mimic the request boundary that would clear the scoped memo in production.
    app()->forgetScopedInstances();

    $row = collect($this->getJson(route('open.workspaces.index'))->json())
        ->firstWhere('id', $workspace->id);

    expect($row['has_morning_connections'])->toBeFalse();
});

it('never leaks the Morning flag to a non-admin member', function () {
    $owner = $this->actingAsTierUser('enterprise');
    $workspace = $this->createUserWorkspace($owner);
    MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    $member = $this->createUser();
    $workspace->users()->attach($member->id, ['role' => 'user']);

    $this->actingAs($member);

    $row = collect($this->getJson(route('open.workspaces.index'))->json())
        ->firstWhere('id', $workspace->id);

    expect($row['has_morning_connections'])->toBeFalse();
});

it('serializes a workspace without erroring when the Morning tables are missing', function () {
    // Deploy ordering: the workspace list is a hot path that new code can serve
    // before the Morning migrations have run.
    $user = $this->actingAsTierUser('enterprise');
    $workspace = $this->createUserWorkspace($user);

    Schema::drop('morning_document_issuances');
    Schema::drop('morning_connections');

    $row = collect($this->getJson(route('open.workspaces.index'))->json())
        ->firstWhere('id', $workspace->id);

    expect($row['has_morning_connections'])->toBeFalse();
});

it('asks the database once per workspace and once per install for the Morning flag', function () {
    // `FormResource` embeds a `WorkspaceResource` per form, so an unmemoized
    // flag is an N+1 on the forms list, and an unmemoized `Schema::hasTable`
    // is a second one. Both are memoized behind a single scoped binding, so a
    // long-lived process cannot accumulate one registration per workspace id.
    $user = $this->actingAsTierUser('enterprise');
    $workspace = $this->createUserWorkspace($user);
    MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    app()->forgetScopedInstances();

    $queries = 0;
    DB::listen(function ($query) use (&$queries) {
        if (str_contains($query->sql, 'morning_connections') || str_contains($query->sql, 'sqlite_master')) {
            $queries++;
        }
    });

    foreach (range(1, 5) as $ignored) {
        expect($workspace->hasMorningConnections())->toBeTrue();
        expect(Workspace::find($workspace->id)->hasMorningConnections())->toBeTrue();
    }

    // One schema check plus one existence check, no matter how many instances.
    expect($queries)->toBe(2);
});

it('tells an admin whether Morning is actually available to this workspace', function () {
    // The client used to mirror only the deployment switch and the plan
    // feature. The allowlist is per-workspace and has no install-wide flag, so
    // a workspace outside it saw a live connect button that 404s.
    $user = $this->actingAsTierUser('enterprise');
    $workspace = $this->createUserWorkspace($user);

    $available = fn () => collect($this->getJson(route('open.workspaces.index'))->json())
        ->firstWhere('id', $workspace->id)['morning_available'];

    expect($available())->toBeTrue();

    config(['morning.workspace_allowlist' => [$workspace->id + 1]]);
    expect($available())->toBeFalse();

    config(['morning.workspace_allowlist' => [$workspace->id]]);
    expect($available())->toBeTrue();

    config(['morning.enabled' => false]);
    expect($available())->toBeFalse();
});

it('never leaks Morning availability to a non-admin member', function () {
    $owner = $this->actingAsTierUser('enterprise');
    $workspace = $this->createUserWorkspace($owner);

    $member = $this->createUser();
    $workspace->users()->attach($member->id, ['role' => 'user']);
    $this->actingAs($member);

    $row = collect($this->getJson(route('open.workspaces.index'))->json())
        ->firstWhere('id', $workspace->id);

    expect($row['morning_available'])->toBeFalse()
        ->and($row['morning_plan_required'])->toBeFalse();
});

it('identifies a plan-only Morning restriction even when stored connections remain readable', function () {
    $user = $this->actingAsTierUser('lite');
    $workspace = $this->createUserWorkspace($user);
    MorningConnection::factory()->create(['workspace_id' => $workspace->id]);

    $this->getJson(route('open.workspaces.morning-connections.index', $workspace->id))
        ->assertSuccessful()
        ->assertJsonCount(1, 'data');

    $row = collect($this->getJson(route('open.workspaces.index'))->assertSuccessful()->json())
        ->firstWhere('id', $workspace->id);

    expect($row['morning_available'])->toBeFalse()
        ->and($row['has_morning_connections'])->toBeTrue()
        ->and($row['morning_plan_required'])->toBeTrue();
});

it('does not advertise a Morning upgrade for deployment or pilot exclusions', function (bool $enabled, bool $allowlisted) {
    $user = $this->actingAsTierUser('lite');
    $workspace = $this->createUserWorkspace($user);
    config([
        'morning.enabled' => $enabled,
        'morning.workspace_allowlist' => [$allowlisted ? $workspace->id : $workspace->id + 1],
    ]);

    $row = collect($this->getJson(route('open.workspaces.index'))->assertSuccessful()->json())
        ->firstWhere('id', $workspace->id);

    expect($row['morning_available'])->toBeFalse()
        ->and($row['morning_plan_required'])->toBeFalse();
})->with([
    'deployment disabled' => [false, true],
    'outside pilot' => [true, false],
    'both restrictions' => [false, false],
]);

it('does not advertise a Morning upgrade to an entitled admin', function () {
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);

    $row = collect($this->getJson(route('open.workspaces.index'))->assertSuccessful()->json())
        ->firstWhere('id', $workspace->id);

    expect($row['morning_available'])->toBeTrue()
        ->and($row['morning_plan_required'])->toBeFalse();
});

it('does not advertise admin-only Morning setup to a non-admin on a restricted plan', function () {
    $owner = $this->actingAsTierUser('lite');
    $workspace = $this->createUserWorkspace($owner);
    $member = $this->createUser();
    $workspace->users()->attach($member->id, ['role' => 'user']);
    $this->actingAs($member);

    $row = collect($this->getJson(route('open.workspaces.index'))->assertSuccessful()->json())
        ->firstWhere('id', $workspace->id);

    expect($row['morning_available'])->toBeFalse()
        ->and($row['morning_plan_required'])->toBeFalse();
});
