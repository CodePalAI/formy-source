<?php

use App\Mail\EmailVerificationCodeMail;
use App\Models\AdminAuditLog;
use App\Models\EmailVerificationEvent;
use App\Models\User;
use App\Service\Auth\EmailChangedDuringVerificationException;
use App\Service\Auth\EmailVerificationService;
use App\Service\Auth\EmailVerificationTelemetry;
use App\Service\Auth\UserAuthorizationLock;
use Illuminate\Auth\Events\Verified;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;

/*
| A link, a code or the admin console proves one address, and the account can
| move to another between that proof and the verification write. Each test
| commits the email change just before the user lock is taken, which is the
| last moment another request could land it, and expects the write refused.
|
| The suite wraps each test in a transaction, so the refusal rolling back its
| own savepoint also undoes the simulated change. These tests therefore assert
| the refusal; the last one shows the refreshed row the console gets back.
*/

/** The real lock, after an email change lands just before its first acquire. */
function lockAfterEmailChange(int $userId, string $newEmail): void
{
    $double = new class ($userId, $newEmail) {
        private bool $changed = false;

        public function __construct(private int $userId, private string $newEmail)
        {
        }

        public function acquire(int $userId, bool $keyChange = false): User
        {
            if (! $this->changed && $userId === $this->userId) {
                $this->changed = true;
                DB::table('users')->where('id', $userId)->update(['email' => $this->newEmail]);
            }

            return (new UserAuthorizationLock())->acquire($userId, $keyChange);
        }
    };

    app()->instance(UserAuthorizationLock::class, $double);
}

it('refuses the service write with its own outcome, never false', function () {
    $user = User::factory()->create(['email_verified_at' => null, 'email' => 'owner@example.com']);
    Event::fake([Verified::class]);
    lockAfterEmailChange($user->id, 'other@example.com');

    expect(fn () => app(EmailVerificationService::class)->verify($user, 'owner@example.com'))
        ->toThrow(EmailChangedDuringVerificationException::class);

    expect($user->fresh()->email_verified_at)->toBeNull();
    Event::assertNotDispatched(Verified::class);
});

it('refuses a link whose address changed after its hash was checked', function () {
    $user = User::factory()->create(['email_verified_at' => null, 'email' => 'owner@example.com']);
    $attemptId = (string) Str::uuid();
    app(EmailVerificationTelemetry::class)->record(
        $user,
        $attemptId,
        EmailVerificationEvent::REQUESTED,
        'registration',
        1,
    );
    $url = URL::temporarySignedRoute(
        'verification.verify',
        now()->addHours(24),
        ['user' => $user->id, 'attempt' => $attemptId, 'hash' => sha1($user->email)],
    );
    Event::fake([Verified::class]);
    lockAfterEmailChange($user->id, 'other@example.com');

    $this->postJson($url)
        ->assertStatus(400)
        ->assertJsonPath('status', trans('verification.invalid'));

    expect($user->fresh()->email_verified_at)->toBeNull();
    Event::assertNotDispatched(Verified::class);
    expect(EmailVerificationEvent::query()
        ->whereBelongsTo($user)
        ->where('event_type', EmailVerificationEvent::VERIFICATION_FAILED)
        ->pluck('metadata')
        ->map(fn ($metadata) => $metadata['reason'] ?? null)
        ->all())->toContain('email_changed')->not->toContain('server_error');
});

it('refuses a code whose address changed before the write', function () {
    Mail::fake();
    $user = $this->createUser(['email_verified_at' => null, 'email' => 'owner@example.com']);
    $this->actingAsUser($user);

    $this->postJson(route('verification.code.request'))->assertSuccessful();
    $code = null;
    Mail::assertSent(EmailVerificationCodeMail::class, function ($mail) use (&$code) {
        $code = $mail->code;

        return true;
    });

    Event::fake([Verified::class]);
    lockAfterEmailChange($user->id, 'other@example.com');

    $this->postJson(route('verification.code.confirm'), ['code' => $code])
        ->assertStatus(422)
        ->assertJsonPath('reason', 'invalid');

    expect($user->fresh()->email_verified_at)->toBeNull();
    Event::assertNotDispatched(Verified::class);
    expect(EmailVerificationEvent::query()
        ->whereBelongsTo($user)
        ->where('event_type', EmailVerificationEvent::VERIFICATION_FAILED)
        ->where('metadata->reason', 'email_changed')
        ->exists())->toBeTrue();
});

it('answers the admin console 409 with the refreshed row when the address changed', function () {
    Config::set('opnform.admin_emails', ['admin@example.com']);
    Config::set('opnform.moderator_emails', ['admin@example.com']);
    $admin = User::factory()->create(['email' => 'admin@example.com', 'name' => 'Backoffice Admin']);
    $target = User::factory()->create(['email_verified_at' => null, 'email' => 'owner@example.com']);
    Event::fake([Verified::class]);
    lockAfterEmailChange($target->id, 'other@example.com');

    $this->actingAs($admin)
        ->patchJson("/admin/users/{$target->id}/email-verification", ['expected_email' => 'owner@example.com'])
        ->assertStatus(409)
        ->assertJsonPath('reason', 'email_changed')
        ->assertJsonPath('changed', false)
        ->assertJsonPath('email_verified_at', null)
        ->assertJsonPath('user.id', $target->id);

    expect($target->fresh()->email_verified_at)->toBeNull();
    Event::assertNotDispatched(Verified::class);
    expect(AdminAuditLog::query()->where('action', 'user.email.verify')->latest('id')->value('meta'))
        ->toMatchArray(['error' => 'email_changed', 'expected_email' => 'owner@example.com']);
});

it('refuses the admin console when the address the operator saw is not the account address', function () {
    Config::set('opnform.admin_emails', ['admin@example.com']);
    Config::set('opnform.moderator_emails', ['admin@example.com']);
    $admin = User::factory()->create(['email' => 'admin@example.com', 'name' => 'Backoffice Admin']);
    $target = User::factory()->create(['email_verified_at' => null, 'email' => 'other@example.com']);

    $this->actingAs($admin)
        ->patchJson("/admin/users/{$target->id}/email-verification", ['expected_email' => 'owner@example.com'])
        ->assertStatus(409)
        ->assertJsonPath('reason', 'email_changed')
        ->assertJsonPath('user.email', 'other@example.com')
        ->assertJsonPath('user.email_verified_at', null);

    expect($target->fresh()->email_verified_at)->toBeNull();
});

/*
| FORMY-PROFILE-VERIFY-LOST-UPDATE: the profile request moves the account to
| a new address while something else lands on the row between the request's
| load (and its slow password check) and its write. `$landing` runs once,
| just before the first user lock is taken, the way a committed concurrent
| request would have left the row.
*/
function lockAfterConcurrentWrite(int $userId, Closure $landing): void
{
    // Resolved before the double is bound: the entitlement frame keeps the
    // real lock it was built with.
    app(\App\Service\Plans\NativeEntitlementChanges::class);

    app()->instance(UserAuthorizationLock::class, new class ($userId, $landing) {
        private bool $landed = false;

        public function __construct(private int $userId, private Closure $landing)
        {
        }

        public function acquire(int $userId, bool $keyChange = false): User
        {
            if (! $this->landed && $userId === $this->userId) {
                $this->landed = true;
                ($this->landing)($userId);
            }

            return (new UserAuthorizationLock())->acquire($userId, $keyChange);
        }
    });
}

it('leaves the new address unverified when the old one is verified during the profile change', function () {
    Mail::fake();
    $user = $this->createUser(['email_verified_at' => null, 'email' => 'attacker@example.com']);
    $this->actingAs($user, 'api');
    lockAfterConcurrentWrite($user->id, fn (int $id) => DB::table('users')->where('id', $id)->update(['email_verified_at' => now()]));

    $this->patchJson('/settings/profile', [
        'name' => 'Attacker',
        'email' => 'victim@example.com',
        'current_password' => 'Abcd@1234',
    ])->assertSuccessful()
        ->assertJsonPath('email', 'victim@example.com');

    expect($user->fresh())
        ->email->toBe('victim@example.com')
        ->email_verified_at->toBeNull();
});

it('keeps a verification that lands during a name-only profile save', function () {
    $user = $this->createUser(['email_verified_at' => null, 'email' => 'owner@example.com', 'name' => 'Before']);
    $this->actingAs($user, 'api');
    // A name-only save takes no user lock, so the verification lands first.
    DB::table('users')->where('id', $user->id)->update(['email_verified_at' => now()]);

    $this->patchJson('/settings/profile', ['name' => 'After', 'email' => 'owner@example.com'])
        ->assertSuccessful();

    expect($user->fresh())
        ->name->toBe('After')
        ->email_verified_at->not->toBeNull();
});

it('refuses a profile email change when an account claim cleared the password it checked', function () {
    Mail::fake();
    $user = $this->createUser(['email_verified_at' => null, 'email' => 'registrant@example.com']);
    $this->actingAs($user, 'api');
    lockAfterConcurrentWrite($user->id, fn (int $id) => DB::table('users')->where('id', $id)->update([
        'password' => null,
        'email_verified_at' => now(),
    ]));

    $this->patchJson('/settings/profile', [
        'name' => 'Registrant',
        'email' => 'elsewhere@example.com',
        'current_password' => 'Abcd@1234',
    ])->assertStatus(422)
        ->assertJsonValidationErrors(['current_password']);

    expect($user->fresh()->email)->toBe('registrant@example.com');
    Mail::assertNothingSent();
});

it('refuses a profile email change from a session ended while it was checked', function () {
    Mail::fake();
    $user = $this->createUser(['email_verified_at' => null, 'email' => 'registrant@example.com']);
    \Tests\Helpers\McpOAuth::resetAuth();
    $jwt = $this->withoutToken()->postJson('/login', ['email' => $user->email, 'password' => 'Abcd@1234'])
        ->assertOk()
        ->json('token');
    \Tests\Helpers\McpOAuth::resetAuth();
    lockAfterConcurrentWrite($user->id, fn (int $id) => DB::table('users')->where('id', $id)->update([
        'tokens_valid_after' => now()->addSecond()->startOfSecond(),
    ]));

    $this->withToken($jwt)->patchJson('/settings/profile', [
        'name' => 'Registrant',
        'email' => 'elsewhere@example.com',
        'current_password' => 'Abcd@1234',
    ])->assertUnauthorized();

    expect($user->fresh()->email)->toBe('registrant@example.com');
});
