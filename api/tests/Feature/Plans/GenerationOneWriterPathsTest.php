<?php

use App\Mail\Fireberry\FireberryConnectCodeMail;
use App\Models\Fireberry\FireberryTemplate;
use App\Models\User;
use App\Models\UserInvite;
use App\Models\Workspace;
use App\Service\Plans\NativeEntitlementManifest;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;
use Illuminate\Testing\TestResponse;
use Tests\TestHelpers\McpCommittedDatabase;

/*
|--------------------------------------------------------------------------
| Entitlement writers over HTTP at authority generation 1
|--------------------------------------------------------------------------
|
| Generation 1 refuses an entitlement write inside an outer transaction it
| cannot prove (NativeEntitlementChanges), so a controller that wraps a
| writer in DB::transaction breaks only once production switches. The rest
| of the Feature suite wraps every test in a transaction and runs at
| generation 0; these tests commit for real and drive the entry points the
| way production will (docs/development/mcp-generation-one-activation.mdx).
| Queued work is faked: production runs it later, in a worker, outside the
| request's frame.
|
*/

uses(McpCommittedDatabase::class);

const GEN1_FIREBERRY_ORIGIN = 'https://1-11111111-2222-3333-4444-555555555555.apps.fireberry.com';

beforeEach(function () {
    config([
        'native-entitlements.authority_generation' => 1,
        'services.re_captcha.secret_key' => null,
        'fireberry.enabled' => true,
        'fireberry.org_allowlist' => [],
        'fireberry.component_origins' => [GEN1_FIREBERRY_ORIGIN],
        'app.front_url' => 'https://formy.co.il',
    ]);
    DB::table('native_entitlement_policy_state')->where('id', 1)->update([
        'config_fingerprint' => app(NativeEntitlementManifest::class)->fingerprint(),
    ]);
    Mail::fake();
    Notification::fake();
    Queue::fake();
});

/** Proves an address to Fireberry's connect flow with the emailed code. */
function gen1FireberryCodeConnect(string $email): TestResponse
{
    $headers = ['Origin' => GEN1_FIREBERRY_ORIGIN, 'X-Formy-Fireberry' => '1'];
    $attemptId = test()->withHeaders($headers)->postJson('/fireberry/v1/connect/start', [
        'org_id' => '6faa241f-590b-47d8-bff9-9f61076c8ee2',
        'user_id' => 'a6a54dd6-9cfe-4a3e-9135-a9ffc3a662f6',
        'full_name' => 'תומר גל',
        'email' => $email,
    ])->assertCreated()->json('attempt_id');

    $code = null;
    Mail::assertSent(FireberryConnectCodeMail::class, function (FireberryConnectCodeMail $mail) use (&$code) {
        $code = $mail->code;

        return true;
    });

    return test()->withHeaders($headers)->postJson('/fireberry/v1/connect/verify', [
        'attempt_id' => $attemptId,
        'code' => $code,
    ]);
}

function gen1Register(array $data = []): TestResponse
{
    return test()->postJson('/register', array_merge([
        'name' => 'New Owner',
        'email' => 'new-owner@example.test',
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
    ], $data));
}

it('runs at generation 1 with no transaction around the test', function () {
    expect(config('native-entitlements.authority_generation'))->toBe(1)
        ->and(DB::transactionLevel())->toBe(0);
});

it('creates a Fireberry account from an emailed code', function () {
    gen1FireberryCodeConnect('fireberry-owner@example.test')->assertOk()
        ->assertJsonPath('status', 'connected')
        ->assertJsonPath('created_account', true);

    $user = User::query()->where('email', 'fireberry-owner@example.test')->firstOrFail();
    expect($user->email_verified_at)->not->toBeNull()
        ->and($user->workspaces()->wherePivot('role', 'admin')->count())->toBe(1)
        ->and(FireberryTemplate::query()->count())->toBe(3);
});

it('gives an existing Fireberry member a workspace of their own and records it', function () {
    $user = User::factory()->create(['email' => 'member@example.test', 'email_verified_at' => now()]);
    Workspace::create(['name' => 'Someone else'])->users()->attach($user, ['role' => 'user']);
    $revision = (int) $user->fresh()->entitlement_revision;

    gen1FireberryCodeConnect('member@example.test')->assertOk()
        ->assertJsonPath('status', 'connected')
        ->assertJsonPath('created_account', false);

    expect($user->workspaces()->wherePivot('role', 'admin')->count())->toBe(1)
        ->and((int) $user->fresh()->entitlement_revision)->toBeGreaterThan($revision)
        ->and(User::query()->where('email', 'member@example.test')->count())->toBe(1);
});

it('verifies an existing unverified account and gives it the starter forms', function () {
    $user = User::factory()->create(['email' => 'unverified@example.test', 'email_verified_at' => null]);
    $workspace = $this->createUserWorkspace($user);

    gen1FireberryCodeConnect('unverified@example.test')->assertOk()
        ->assertJsonPath('status', 'connected')
        ->assertJsonPath('created_account', false);

    expect($user->fresh()->email_verified_at)->not->toBeNull()
        ->and(FireberryTemplate::query()->count())->toBe(3)
        ->and($workspace->forms()->count())->toBe(3);
});

it('registers an account with its own workspace', function () {
    gen1Register()->assertSuccessful();

    $user = User::query()->where('email', 'new-owner@example.test')->firstOrFail();
    expect($user->workspaces()->wherePivot('role', 'admin')->count())->toBe(1);
});

it('registers an invited account into the inviting workspace', function () {
    $workspace = Workspace::create(['name' => 'Inviting']);
    $this->createUserWorkspace($owner = $this->createUser());
    $workspace->users()->attach($owner, ['role' => 'admin']);
    $invite = UserInvite::inviteUser('invited@example.test', User::ROLE_USER, $workspace);

    gen1Register(['email' => 'invited@example.test', 'invite_token' => $invite->token])->assertSuccessful();

    $user = User::query()->where('email', 'invited@example.test')->firstOrFail();
    expect($user->workspaces->pluck('id')->all())->toContain($workspace->id)
        ->and($invite->fresh()->status)->not->toBe(UserInvite::PENDING_STATUS);
});

it('creates a workspace, manages its members and deletes it', function () {
    $owner = $this->actingAsProUser();
    $this->createUserWorkspace($owner);

    $workspaceId = $this->postJson(route('open.workspaces.create'), ['name' => 'Generation one', 'icon' => '🧪'])
        ->assertSuccessful()->json('workspace_id');
    $workspace = Workspace::query()->findOrFail($workspaceId);
    expect($workspace->isAdminUser($owner))->toBeTrue();

    $member = User::factory()->create(['email' => 'teammate@example.test']);
    $this->postJson(route('open.workspaces.users.add', ['workspace' => $workspace]), [
        'email' => $member->email, 'role' => 'user',
    ])->assertSuccessful();
    $this->postJson(route('open.workspaces.users.add', ['workspace' => $workspace]), [
        'email' => 'not-yet-registered@example.test', 'role' => 'user',
    ])->assertSuccessful();
    $this->putJson(route('open.workspaces.users.update-role', ['workspace' => $workspace, 'user' => $member]), [
        'role' => 'admin',
    ])->assertSuccessful();
    expect($workspace->isAdminUser($member->fresh()))->toBeTrue();

    $this->deleteJson(route('open.workspaces.users.remove', ['workspace' => $workspace, 'user' => $member]))
        ->assertSuccessful();
    expect($workspace->users()->whereKey($member->id)->exists())->toBeFalse();

    $leaver = User::factory()->create();
    $workspace->users()->attach($leaver, ['role' => 'user']);
    $this->actingAs($leaver, 'api')->postJson(route('open.workspaces.leave', ['workspace' => $workspace]))
        ->assertSuccessful();
    expect($workspace->users()->whereKey($leaver->id)->exists())->toBeFalse()
        ->and($leaver->fresh()->workspaces()->count())->toBeGreaterThan(0);

    $this->actingAs($owner, 'api')->deleteJson(route('open.workspaces.delete', $workspace))->assertSuccessful();
    expect(Workspace::query()->whereKey($workspaceId)->exists())->toBeFalse();
});

it('changes an account address and deletes the account', function () {
    $user = $this->createUser(['email' => 'before@example.test']);
    $this->createUserWorkspace($user);

    $this->actingAs($user, 'api')->patchJson('/settings/profile', [
        'name' => 'Owner',
        'email' => 'after@example.test',
        'current_password' => 'Abcd@1234',
    ])->assertSuccessful();
    expect($user->fresh()->email)->toBe('after@example.test');

    $this->actingAs($user->fresh(), 'api')->deleteJson('/user')->assertSuccessful();
    expect(User::query()->whereKey($user->id)->exists())->toBeFalse();
});
