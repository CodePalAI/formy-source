<?php

use App\Events\Models\UserCreated;
use App\Listeners\Email\AnnounceUserRegistered;
use App\Models\License;
use App\Models\User;
use App\Models\UserInvite;
use App\Models\Workspace;
use App\Rules\ValidReCaptcha;
use Illuminate\Contracts\Events\ShouldHandleEventsAfterCommit;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;

/**
 * Signing up is three writes that only mean something together: resolve or
 * create the workspace, create the user, then join them. Left unguarded, a
 * failure between any two of them leaves debris nothing later cleans up.
 *
 * The bad outcome is not the orphaned workspace — that is merely untidy. It is
 * a user row with no workspace membership: every authenticated screen assumes
 * one exists, the address is now taken so the person cannot register again, and
 * no code path repairs it. The account is unreachable without an operator.
 *
 * These tests force a failure at each step and assert that nothing survives it.
 */
function registrationPayload(array $overrides = []): array
{
    return array_merge([
        'name' => 'Atomic Tester',
        'email' => 'atomic@test.app',
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
        'g-recaptcha-response' => 'test-token',
    ], $overrides);
}

beforeEach(function () {
    Http::fake([
        ValidReCaptcha::RECAPTCHA_VERIFY_URL => Http::response(['success' => true]),
    ]);
    Notification::fake();
});

it('creates the user, the workspace and the membership together', function () {
    $this->postJson('/register', registrationPayload())->assertSuccessful();

    $user = User::where('email', 'atomic@test.app')->first();

    expect($user)->not->toBeNull()
        ->and($user->workspaces()->count())->toBe(1);
});

it('leaves no user behind when the workspace join fails', function () {
    $workspacesBefore = Workspace::count();

    // A listener on the model's own `created` event fires after the insert but
    // still inside the transaction, which is precisely the window this change
    // exists to protect.
    Event::listen(UserCreated::class, function () {
        throw new RuntimeException('something failed after the user row was written');
    });

    $this->postJson('/register', registrationPayload())->assertStatus(500);

    expect(User::where('email', 'atomic@test.app')->exists())->toBeFalse()
        ->and(Workspace::count())->toBe($workspacesBefore);
});

it('leaves no orphaned workspace behind when registration fails', function () {
    $workspacesBefore = Workspace::count();

    Event::listen(UserCreated::class, function () {
        throw new RuntimeException('boom');
    });

    $this->postJson('/register', registrationPayload())->assertStatus(500);

    // The standalone sign-up branch of WorkspaceInviteService creates its
    // workspace with no transaction of its own; before this change that row
    // outlived the failed request.
    expect(Workspace::count())->toBe($workspacesBefore);
});

it('never commits a user without a workspace membership', function () {
    Event::listen(UserCreated::class, function () {
        throw new RuntimeException('boom');
    });

    $this->postJson('/register', registrationPayload())->assertStatus(500);

    expect(User::where('email', 'atomic@test.app')->exists())->toBeFalse();

    // The address must remain available, otherwise the person is locked out of
    // their own email.
    Event::forget(UserCreated::class);

    $this->postJson('/register', registrationPayload())->assertSuccessful();

    expect(User::where('email', 'atomic@test.app')->first()->workspaces()->count())->toBe(1);
});

it('keeps the invite path working end to end', function () {
    // Deliberately not signed in: /register sits behind `guest` middleware, so
    // the workspace is built straight from factories rather than by acting as
    // its owner.
    $workspace = Workspace::factory()->create();

    $invite = UserInvite::factory()->create([
        'workspace_id' => $workspace->id,
        'email' => 'invited@test.app',
        'role' => User::ROLE_USER,
        'status' => UserInvite::PENDING_STATUS,
        'valid_until' => now()->addDays(7),
    ]);

    $this->postJson('/register', registrationPayload([
        'email' => 'invited@test.app',
        'invite_token' => $invite->token,
    ]))->assertSuccessful();

    $user = User::where('email', 'invited@test.app')->first();

    expect($user->workspaces()->count())->toBe(1)
        ->and($user->workspaces()->first()->id)->toBe($workspace->id)
        // The invite token was mailed to this exact address, so control of the
        // inbox is already proven.
        ->and($user->email_verified_at)->not->toBeNull();
});

it('does not create a stray workspace for an invited user', function () {
    $workspace = Workspace::factory()->create();
    $workspacesBefore = Workspace::count();

    $invite = UserInvite::factory()->create([
        'workspace_id' => $workspace->id,
        'email' => 'invited2@test.app',
        'role' => User::ROLE_USER,
        'status' => UserInvite::PENDING_STATUS,
        'valid_until' => now()->addDays(7),
    ]);

    $this->postJson('/register', registrationPayload([
        'email' => 'invited2@test.app',
        'invite_token' => $invite->token,
    ]))->assertSuccessful();

    // The nested transaction inside WorkspaceInviteService must join the
    // existing workspace, not create another one alongside it.
    expect(Workspace::count())->toBe($workspacesBefore);
});

it('rejects an invalid invite token without writing anything', function () {
    $usersBefore = User::count();
    $workspacesBefore = Workspace::count();

    $this->postJson('/register', registrationPayload([
        'invite_token' => 'no-such-token',
    ]))->assertStatus(400);

    expect(User::count())->toBe($usersBefore)
        ->and(Workspace::count())->toBe($workspacesBefore);
});

/**
 * A malformed license hash used to abort the request *after* the account was
 * committed, so the caller never received a token and the address was already
 * taken. The value comes straight from the request body, so producing one takes
 * no more than a truncated sign-up link.
 */
it('still completes registration when the AppSumo license is unreadable', function () {
    $this->postJson('/register', registrationPayload([
        'appsumo_license' => 'not-a-real-encrypted-payload',
    ]))->assertSuccessful();

    $user = User::where('email', 'atomic@test.app')->first();

    expect($user)->not->toBeNull()
        ->and($user->workspaces()->count())->toBe(1);
});

it('reports an unreadable license as unattached rather than throwing', function () {
    $user = User::factory()->create();

    expect(\App\Http\Controllers\Auth\AppSumoAuthController::registerWithLicense($user, 'garbage'))
        ->toBeFalse()
        // A missing license and an unreadable one are different situations, and
        // only the absent case means "nothing was asked for".
        ->and(\App\Http\Controllers\Auth\AppSumoAuthController::registerWithLicense($user, null))
        ->toBeNull();
});

it('rolls the whole registration back when attaching a valid license fails', function () {
    $license = License::create([
        'license_key' => 'atomic-license',
        'license_provider' => 'appsumo',
        'status' => License::STATUS_ACTIVE,
        'meta' => ['tier' => 1],
    ]);
    $workspacesBefore = Workspace::count();

    Event::listen('eloquent.updating: ' . License::class, function () {
        throw new RuntimeException('license write failed');
    });

    $this->postJson('/register', registrationPayload([
        'appsumo_license' => encrypt($license->id),
    ]))->assertStatus(500);

    expect(User::where('email', 'atomic@test.app')->exists())->toBeFalse()
        ->and(Workspace::count())->toBe($workspacesBefore)
        ->and($license->fresh()->user_id)->toBeNull();
});

/**
 * Every listener on `UserCreated` now fires from inside a transaction. Anything
 * with an external side effect has to wait for the commit, or it will act on a
 * user that may never exist.
 */
describe('listener transaction safety', function () {
    it('defers the email announcement until after commit', function () {
        expect(app(AnnounceUserRegistered::class)->afterCommit)->toBeTrue();
    });

    it('keeps the conversion recorder deferred until after commit', function () {
        expect(app(\App\Listeners\Marketing\RecordRegistrationConversion::class))
            ->toBeInstanceOf(ShouldHandleEventsAfterCommit::class);
    });
});
