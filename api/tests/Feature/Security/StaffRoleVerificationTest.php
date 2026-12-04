<?php

use App\Models\User;
use App\Rules\ValidReCaptcha;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;

/*
 * Staff roles (ADMIN_EMAILS, MODERATOR_EMAILS, TEMPLATE_EDITOR_EMAILS) are
 * granted by address, and both signing up and moving an account to a new
 * address hand out a session before the owner has proven the inbox. A listed
 * address that nobody had claimed yet was therefore a free admin account:
 * backoffice, impersonation and Horizon. A staff address now counts only once
 * it is verified.
 */

beforeEach(function () {
    config([
        'opnform.admin_emails' => ['staff-admin@formy.test'],
        'opnform.moderator_emails' => ['staff-moderator@formy.test'],
        'opnform.template_editor_emails' => ['staff-editor@formy.test'],
    ]);
});

function staffRolesOf(User $user): array
{
    return [$user->admin, $user->moderator, $user->template_editor];
}

it('grants staff roles to verified staff addresses only', function () {
    $admin = $this->createUser(['email' => 'staff-admin@formy.test']);
    $moderator = $this->createUser(['email' => 'staff-moderator@formy.test']);
    $editor = $this->createUser(['email' => 'staff-editor@formy.test']);
    $member = $this->createUser(['email' => 'member@formy.test']);

    expect(staffRolesOf($admin))->toBe([true, true, true])
        ->and(staffRolesOf($moderator))->toBe([false, true, false])
        ->and(staffRolesOf($editor))->toBe([false, false, true])
        ->and(staffRolesOf($member))->toBe([false, false, false]);

    foreach ([$admin, $moderator, $editor] as $staff) {
        $staff->forceFill(['email_verified_at' => null])->save();

        expect(staffRolesOf($staff->fresh()))->toBe([false, false, false]);
    }
});

it('matches staff addresses trimmed, case-insensitively and strictly', function () {
    // ADMIN_EMAILS=" Staff-Admin@Formy.test ," as an operator might type it.
    config(['opnform.admin_emails' => explode(',', ' Staff-Admin@Formy.test ,')]);
    expect($this->createUser(['email' => 'staff-admin@formy.test'])->admin)->toBeTrue();

    // Unset lists parse to [''], which loosely equals a missing email.
    config([
        'opnform.admin_emails' => explode(',', ''),
        'opnform.moderator_emails' => explode(',', ''),
        'opnform.template_editor_emails' => explode(',', ''),
    ]);
    $withoutEmail = (new User())->forceFill(['email_verified_at' => now()]);
    expect(staffRolesOf($withoutEmail))->toBe([false, false, false]);

    // A loose comparison also equates numeric-looking strings ('10' == '1e1').
    config(['opnform.admin_emails' => ['1e1']]);
    $numeric = (new User())->forceFill(['email' => '10', 'email_verified_at' => now()]);
    expect($numeric->admin)->toBeFalse();
});

it('keeps a sign-up on an unclaimed admin address out of staff surfaces', function () {
    Http::fake([ValidReCaptcha::RECAPTCHA_VERIFY_URL => Http::response(['success' => true])]);
    Notification::fake();

    $token = $this->postJson('/register', [
        'name' => 'Not The Admin',
        'email' => 'staff-admin@formy.test',
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
        'g-recaptcha-response' => 'test-token',
    ])
        ->assertSuccessful()
        ->assertJsonPath('user.admin', false)
        ->assertJsonPath('user.moderator', false)
        ->assertJsonPath('user.template_editor', false)
        ->json('token');

    $user = User::where('email', 'staff-admin@formy.test')->firstOrFail();
    expect($user->email_verified_at)->toBeNull()
        ->and(Gate::forUser($user)->allows('viewHorizon'))->toBeFalse();

    $customer = $this->createUser(['email' => 'customer@formy.test']);
    $this->withToken($token)->getJson('/moderator/fetch-user/'.$customer->id)->assertForbidden();
    $this->withToken($token)->getJson('/'.config('horizon.path').'/api/stats')->assertForbidden();
});

it('withholds staff roles after an email change until the new address is verified', function () {
    Notification::fake();
    $user = $this->createUser(['email' => 'member@formy.test']);
    $customer = $this->createUser(['email' => 'customer@formy.test']);

    $this->actingAs($user, 'api')->patchJson('/settings/profile', [
        'name' => 'Member',
        'email' => 'Staff-Admin@formy.test',
        'current_password' => 'Abcd@1234',
    ])->assertSuccessful();

    $user = $user->fresh();
    expect($user->email)->toBe('staff-admin@formy.test')
        ->and($user->email_verified_at)->toBeNull()
        ->and(staffRolesOf($user))->toBe([false, false, false]);

    $this->actingAs($user, 'api')->getJson('/moderator/fetch-user/'.$customer->id)->assertForbidden();
    $this->actingAs($user, 'api')->getJson('/'.config('horizon.path').'/api/stats')->assertForbidden();

    $user->markEmailAsVerified();
    $user = $user->fresh();

    expect(staffRolesOf($user))->toBe([true, true, true]);
    $this->actingAs($user, 'api')->getJson('/moderator/fetch-user/'.$customer->id)->assertOk();
});
