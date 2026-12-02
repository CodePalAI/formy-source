<?php

use App\Models\Mcp\McpConsent;
use App\Models\User;
use App\Models\UserWorkspace;
use App\Service\Auth\AuthorizationRevision;
use App\Service\Auth\EmailVerificationService;
use App\Service\Mcp\Auth\McpExecutionGrantValidator;
use App\Service\Mcp\Auth\McpPrincipalValidator;
use App\Service\Mcp\Operations\OperationException;
use App\Service\WorkspaceMemberships;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpOperations;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    McpOperations::configure(durable: true);
    McpOperations::schema();
});

it('fences genuine MFA enrollment confirmation and removal even when the original state returns', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    $user = $fixture['user'];
    $initial = $user->fresh()->security_revision;
    $user->createTwoFactorAuth();
    expect($user->confirmTwoFactorAuth($user->makeTwoFactorCode()))->toBeTrue();
    $user->disableTwoFactorAuth();
    expect($user->fresh()->hasTwoFactorEnabled())->toBeFalse()
        ->and($user->fresh()->security_revision)->toBe($initial + 3)
        ->and(fn () => app(McpExecutionGrantValidator::class)->forOperation($operation))->toThrow(OperationException::class);
});

it('never revives authority after native block and unblock or password restoration', function (string $change) {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    $user = $fixture['user'];
    $initial = $user->fresh()->security_revision;
    if ($change === 'blocked') {
        $user->blockUser('Synthetic security qualification', null);
        $user->unblockUser('Synthetic security qualification', $user->id);
    } else {
        $original = $user->getRawOriginal('password');
        $user->forceFill(['password' => Hash::make('changed-private-password')])->save();
        $user->forceFill(['password' => $original])->save();
    }
    expect($user->fresh()->security_revision)->toBe($initial + 2)
        ->and(fn () => app(McpExecutionGrantValidator::class)->forOperation($operation))->toThrow(OperationException::class);
})->with(['blocked', 'password']);

it('increments native authority only for genuine changes rather than profile timestamps or repeated proof', function () {
    $user = User::factory()->create();
    $initial = $user->fresh()->security_revision;
    $user->forceFill(['name' => 'Updated display name', 'last_seen_at' => now()->addSecond()])->save();
    expect(app(EmailVerificationService::class)->verify($user, $user->email))->toBeFalse()
        ->and($user->fresh()->security_revision)->toBe($initial);
    $user->createTwoFactorAuth();
    expect($user->confirmTwoFactorAuth($user->makeTwoFactorCode()))->toBeTrue();
    $revision = $user->fresh()->security_revision;
    $recovery = $user->getRecoveryCodes()->first()['code'];
    expect($user->validateTwoFactorCode($recovery))->toBeTrue()
        ->and($user->fresh()->security_revision)->toBe($revision)
        ->and($user->validateTwoFactorCode($recovery))->toBeFalse();
    $user->generateRecoveryCodes();
    expect($user->fresh()->security_revision)->toBe($revision + 1);
    $user->forceFill(['email_verified_at' => null])->save();
    $revision = $user->fresh()->security_revision;
    expect(app(EmailVerificationService::class)->verify($user, $user->email))->toBeTrue()
        ->and($user->fresh()->security_revision)->toBe($revision + 1);
});

it('reloads native MFA state after acquiring the actor lock rather than resurrecting cached proof', function () {
    $user = User::factory()->create();
    $user->createTwoFactorAuth();
    expect($user->confirmTwoFactorAuth($user->makeTwoFactorCode()))->toBeTrue();
    $stale = $user->fresh();
    $oldRecovery = $stale->getRecoveryCodes()->first()['code'];
    $user->generateRecoveryCodes();
    expect($stale->validateTwoFactorCode($oldRecovery))->toBeFalse();
    $user->disableTwoFactorAuth();
    expect($stale->validateTwoFactorCode($user->makeTwoFactorCode()))->toBeFalse();
});

it('fences native HTTP role reduction and restoration within the same clock instant', function () {
    $fixture = McpOperations::fixture();
    $admin = $this->createProUser();
    $fixture['workspace']->users()->attach($admin, ['role' => User::ROLE_ADMIN]);
    [, $browser] = McpOAuth::login($admin);
    $operation = McpOperations::approvedDurable($fixture);
    $membership = UserWorkspace::where('user_id', $fixture['user']->id)->where('workspace_id', $fixture['workspace']->id)->firstOrFail();
    $revision = $membership->authorization_revision;
    $this->freezeSecond();
    foreach ([User::ROLE_READONLY, User::ROLE_ADMIN] as $role) {
        McpOAuth::browser($browser, 'PUT', route('open.workspaces.users.update-role', [
            'workspace' => $fixture['workspace'], 'user' => $fixture['user'],
        ]), ['role' => $role])->assertOk();
    }
    expect($membership->fresh()->role)->toBe(User::ROLE_ADMIN)
        ->and($membership->fresh()->authorization_revision)->toBe($revision + 2)
        ->and(fn () => app(McpExecutionGrantValidator::class)->forOperation($operation))->toThrow(OperationException::class);
    McpOAuth::browser($browser, 'PUT', route('open.workspaces.users.update-role', [
        'workspace' => $fixture['workspace'], 'user' => $fixture['user'],
    ]), ['role' => User::ROLE_ADMIN])->assertOk();
    expect($membership->fresh()->authorization_revision)->toBe($revision + 2);
});

it('cannot revive the original membership generation by removing and readding the same role', function () {
    $fixture = McpOperations::fixture();
    $admin = $this->createProUser();
    $fixture['workspace']->users()->attach($admin, ['role' => User::ROLE_ADMIN]);
    [, $browser] = McpOAuth::login($admin);
    $operation = McpOperations::approvedDurable($fixture);
    $original = UserWorkspace::where('user_id', $fixture['user']->id)->where('workspace_id', $fixture['workspace']->id)->firstOrFail();
    McpOAuth::browser($browser, 'DELETE', route('open.workspaces.users.remove', [
        'workspace' => $fixture['workspace'], 'user' => $fixture['user'],
    ]))->assertOk();
    McpOAuth::browser($browser, 'POST', route('open.workspaces.users.add', ['workspace' => $fixture['workspace']]), [
        'email' => $fixture['user']->email, 'role' => User::ROLE_ADMIN,
    ])->assertOk();
    $current = UserWorkspace::where('user_id', $fixture['user']->id)->where('workspace_id', $fixture['workspace']->id)->firstOrFail();
    expect($current->id)->not->toBe($original->id)
        ->and($current->authorization_revision)->toBe(1)
        ->and(fn () => app(McpExecutionGrantValidator::class)->forOperation($operation))->toThrow(OperationException::class);
});

it('fails closed at native counter exhaustion and rolls back attempted security and role changes', function () {
    $user = User::factory()->create();
    DB::table('users')->where('id', $user->id)->update(['security_revision' => AuthorizationRevision::MAX]);
    $user->refresh();
    $password = $user->getRawOriginal('password');
    expect(fn () => $user->forceFill(['password' => Hash::make('overflow-private-password')])->save())->toThrow(OverflowException::class)
        ->and($user->fresh()->getRawOriginal('password'))->toBe($password);
    $user->refresh();
    expect(fn () => $user->createTwoFactorAuth())->toThrow(OverflowException::class)
        ->and($user->fresh()->twoFactorAuth->getKey())->toBeNull();

    $workspace = $this->createUserWorkspace($user);
    $membership = UserWorkspace::where('user_id', $user->id)->where('workspace_id', $workspace->id)->firstOrFail();
    DB::table('user_workspace')->where('id', $membership->id)->update(['authorization_revision' => AuthorizationRevision::MAX]);
    expect(fn () => app(WorkspaceMemberships::class)->locked(
        $user,
        $workspace,
        fn (User $member, $current) =>
        app(WorkspaceMemberships::class)->changeRoleLocked($member, $current, User::ROLE_READONLY)
    ))->toThrow(OverflowException::class);
    expect($membership->fresh()->role)->toBe(User::ROLE_ADMIN);
});

it('rejects earlier policy consent without rewriting immutable proposals or hash encodings', function (int $policyVersion) {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    $hash = $operation->binding_hash;
    expect($operation->policy_version)->toBe(McpPrincipalValidator::POLICY_VERSION)->toBe(3);
    McpConsent::whereKey($operation->consent_id)->update(['policy_version' => $policyVersion]);
    expect(fn () => app(McpExecutionGrantValidator::class)->forOperation($operation))->toThrow(OperationException::class)
        ->and($operation->fresh()->binding_hash)->toBe($hash)
        ->and($operation->fresh()->execution_authority_version)->toBe(1);
})->with([1, 2]);
