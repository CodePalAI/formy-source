<?php

use App\Enums\AccessTokenAbility;
use App\Mail\AccountClaimedEmail;
use App\Mail\Fireberry\FireberryConnectCodeMail;
use App\Models\Fireberry\FireberryIdentity;
use App\Models\OAuthProvider;
use App\Models\Partners\PartnerConnection;
use App\Models\User;
use App\Rules\ValidReCaptcha;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;
use Tests\Helpers\McpOAuth;

/*
|--------------------------------------------------------------------------
| A Fireberry code for an address whose Formy account was never verified
|--------------------------------------------------------------------------
|
| Anyone can register someone else's address with a password: it signs in at
| once, unverified. When the address's owner then connects from Fireberry,
| the emailed code proves the address, and the account is claimed for its
| owner before the organization, the owner identity and the starter forms
| are bound to it, exactly as an OAuth sign-in claims it. Marking it
| verified alone handed the owner an account whose registrant still held
| the password, a JWT, API tokens and other sign-in identities.
|
*/

const FBC_ORIGIN = 'https://1-11111111-2222-3333-4444-555555555555.apps.fireberry.com';
const FBC_ORG = '7c1e3b5a-0d2f-4a6b-9c8d-1e2f3a4b5c6d';
const FBC_USER = 'b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e';
const FBC_OTHER_USER = 'c2d3e4f5-a6b7-4c8d-9e0f-1a2b3c4d5e6f';

beforeEach(function () {
    config([
        'fireberry.enabled' => true,
        'fireberry.org_allowlist' => [],
        'fireberry.component_origins' => [FBC_ORIGIN],
        'app.front_url' => 'https://formy.co.il',
    ]);
    Mail::fake();
    Notification::fake();
    Http::fake([ValidReCaptcha::RECAPTCHA_VERIFY_URL => Http::response(['success' => true])]);
});

/** One request, read from its own credential, as each is in production. */
function fbcRequest(?string $credential, string $method, string $path, array $body = [])
{
    McpOAuth::resetAuth();
    $request = $credential === null ? test()->withoutToken() : test()->withToken($credential);

    return $request->json($method, $path, $body);
}

function fbcRegister(string $email): string
{
    return fbcRequest(null, 'POST', '/register', [
        'name' => 'Registrant',
        'email' => $email,
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
        'g-recaptcha-response' => 'test-token',
    ])->assertSuccessful()->json('token');
}

function fbcPasswordLogin(string $email)
{
    return fbcRequest(null, 'POST', '/login', ['email' => $email, 'password' => 'Abcd@1234']);
}

/** The address's owner connecting from Fireberry with the emailed code. */
function fbcConnectByCode(string $email, string $fireberryUser = FBC_USER, array $extra = [])
{
    McpOAuth::resetAuth();
    Mail::fake();
    $headers = ['Origin' => FBC_ORIGIN, 'X-Formy-Fireberry' => '1'];
    $attemptId = test()->withoutToken()->withHeaders($headers)->postJson('/fireberry/v1/connect/start', [
        'org_id' => FBC_ORG,
        'user_id' => $fireberryUser,
        'full_name' => 'Owner',
        'email' => $email,
    ])->assertCreated()->json('attempt_id');

    $code = null;
    Mail::assertSent(FireberryConnectCodeMail::class, function (FireberryConnectCodeMail $mail) use (&$code) {
        $code = $mail->code;

        return true;
    });

    return test()->withoutToken()->withHeaders($headers)->postJson('/fireberry/v1/connect/verify', [
        'attempt_id' => $attemptId,
        'code' => $code,
        ...$extra,
    ]);
}

it('claims an unverified account before it connects the organization to it', function () {
    $registrantJwt = fbcRegister('owner@company.test');
    $user = User::whereEmail('owner@company.test')->sole();
    expect($user->email_verified_at)->toBeNull();

    $pat = $user->createToken('registrant', [AccessTokenAbility::WorkspacesRead->value])->plainTextToken;
    OAuthProvider::factory()->signInOnly()->create([
        'user_id' => $user->id, 'provider_user_id' => 'registrant-google', 'email' => 'owner@company.test',
    ]);
    // A member the registrant let in stays, so the owner is asked to review it.
    $registered = $user->workspaces()->sole();
    $registered->users()->attach(User::factory()->create()->id, ['role' => User::ROLE_ADMIN]);

    fbcRequest($registrantJwt, 'GET', '/user')->assertOk();
    fbcRequest($pat, 'GET', '/open/workspaces')->assertOk();

    $this->travel(5)->seconds();
    Log::spy();
    fbcConnectByCode('owner@company.test')->assertOk()
        ->assertJsonPath('status', 'connected')
        ->assertJsonPath('created_account', false)
        ->assertJsonPath('identity.role', 'owner');

    $user = $user->fresh();
    expect($user->password)->toBeNull()
        ->and($user->email_verified_at)->not->toBeNull()
        ->and($user->tokens_valid_after)->not->toBeNull()
        ->and($user->claim_review_pending_at)->not->toBeNull()
        ->and($user->tokens()->count())->toBe(0)
        ->and(OAuthProvider::query()->where('user_id', $user->id)->count())->toBe(0);

    fbcPasswordLogin('owner@company.test')->assertUnprocessable();
    fbcRequest($registrantJwt, 'GET', '/user')->assertUnauthorized();
    fbcRequest($registrantJwt, 'POST', '/auth/refresh')->assertUnauthorized();
    fbcRequest($pat, 'GET', '/open/workspaces')->assertUnauthorized();

    $connection = PartnerConnection::query()->where('partner', 'fireberry')->sole();
    expect($connection->owner_user_id)->toBe($user->id)
        ->and(FireberryIdentity::query()->where('partner_connection_id', $connection->id)->sole()->user_id)->toBe($user->id);

    // The member the claim kept is not let into the organization's workspace.
    expect($connection->workspace_id)->not->toBe($registered->id)
        ->and($connection->workspace->users()->pluck('users.id')->all())->toBe([$user->id]);

    Mail::assertQueued(AccountClaimedEmail::class, 1);
    Mail::assertQueued(AccountClaimedEmail::class, fn (AccountClaimedEmail $mail) => $mail->hasTo('owner@company.test')
        && $mail->user->is($user) && $mail->provider === 'Fireberry');
    Log::shouldHaveReceived('warning')->withArgs(fn (string $message, array $context) => $message === 'Fireberry code sign-in claimed an account whose address was unverified'
        && $context['user_id'] === $user->id
        && $context['provider'] === 'fireberry_code'
        && $context['personal_access_tokens'] === 1
        && $context['oauth_identities'] === 1
        && $context['workspace_members'] === 1
        && ! array_key_exists('email', $context))->once();
});

it('claims it once when the owner picks a workspace after the code', function () {
    $registrantJwt = fbcRegister('owner@company.test');
    $user = User::whereEmail('owner@company.test')->sole();
    $second = $this->createUserWorkspace($user);

    $this->travel(5)->seconds();
    $choice = fbcConnectByCode('owner@company.test')->assertOk()->assertJsonPath('status', 'choose_workspace');

    // The code proved the address, so the claim does not wait for the choice.
    expect($user->fresh()->password)->toBeNull();
    fbcRequest($registrantJwt, 'GET', '/user')->assertUnauthorized();

    $this->withHeaders(['Origin' => FBC_ORIGIN, 'X-Formy-Fireberry' => '1'])->postJson('/fireberry/v1/connect/finish', [
        'attempt_id' => $choice->json('attempt_id'),
        'finish_token' => $choice->json('finish_token'),
        'workspace_id' => $second->id,
    ])->assertOk()->assertJsonPath('status', 'connected');

    Mail::assertQueued(AccountClaimedEmail::class, 1);
    expect(PartnerConnection::query()->sole()->owner_user_id)->toBe($user->id);
});

it('claims an unverified member who joins an organization that is already connected', function () {
    fbcConnectByCode('founder@company.test')->assertOk()->assertJsonPath('status', 'connected');
    $workspace = PartnerConnection::query()->sole()->workspace;

    $member = User::factory()->create(['email' => 'member@company.test', 'email_verified_at' => null]);
    $workspace->users()->attach($member->id, ['role' => User::ROLE_USER]);
    $registrantJwt = fbcPasswordLogin('member@company.test')->assertOk()->json('token');

    $this->travel(5)->seconds();
    fbcConnectByCode('member@company.test', FBC_OTHER_USER)->assertOk()
        ->assertJsonPath('status', 'connected')
        ->assertJsonPath('identity.role', 'editor');

    $member = $member->fresh();
    expect($member->password)->toBeNull()
        ->and($member->email_verified_at)->not->toBeNull();
    fbcRequest($registrantJwt, 'GET', '/user')->assertUnauthorized();
    fbcPasswordLogin('member@company.test')->assertUnprocessable();
    Mail::assertQueued(AccountClaimedEmail::class, fn (AccountClaimedEmail $mail) => $mail->hasTo('member@company.test'));
});

it('links a verified account and revokes nothing', function () {
    $user = User::factory()->create(['email' => 'owner@company.test', 'email_verified_at' => now()]);
    $this->createUserWorkspace($user);
    $jwt = fbcPasswordLogin('owner@company.test')->assertOk()->json('token');

    $this->travel(5)->seconds();
    fbcConnectByCode('owner@company.test')->assertOk()->assertJsonPath('status', 'connected');

    $user = $user->fresh();
    expect($user->password)->not->toBeNull()
        ->and($user->tokens_valid_after)->toBeNull();
    fbcRequest($jwt, 'GET', '/user')->assertOk();
    Mail::assertNotQueued(AccountClaimedEmail::class);
});

it('claims an unverified account with two-step verification, which only the registrant could pass', function () {
    $user = User::factory()->create(['email' => 'owner@company.test', 'email_verified_at' => null]);
    $this->createUserWorkspace($user);
    $user->createTwoFactorAuth();
    expect($user->confirmTwoFactorAuth($user->makeTwoFactorCode()))->toBeTrue();

    fbcConnectByCode('owner@company.test')->assertOk()->assertJsonPath('status', 'connected');

    $user = $user->fresh();
    expect($user->password)->toBeNull()
        ->and($user->email_verified_at)->not->toBeNull()
        ->and($user->hasTwoFactorEnabled())->toBeFalse()
        ->and(PartnerConnection::query()->sole()->owner_user_id)->toBe($user->id);
    Mail::assertQueued(AccountClaimedEmail::class, 1);
});

it('still sends a verified account with two-step verification to the popup', function () {
    $user = User::factory()->create(['email' => 'owner@company.test', 'email_verified_at' => now()]);
    $this->createUserWorkspace($user);
    $user->createTwoFactorAuth();
    expect($user->confirmTwoFactorAuth($user->makeTwoFactorCode()))->toBeTrue();

    fbcConnectByCode('owner@company.test')->assertForbidden()->assertJsonPath('code', 'fireberry.popup_required');

    $user = $user->fresh();
    expect($user->password)->not->toBeNull()
        ->and($user->hasTwoFactorEnabled())->toBeTrue()
        ->and(PartnerConnection::query()->where('status', PartnerConnection::STATUS_VERIFIED)->exists())->toBeFalse();
    Mail::assertNotQueued(AccountClaimedEmail::class);
});

it('keeps the organization out of a workspace a moved-address account shares with a second account', function () {
    // The registrant verifies an address of their own, adds a second account
    // as an admin, then moves the first account to the owner's address,
    // which leaves it unverified with that admin still in place.
    $squatter = User::factory()->create(['email' => 'first@squatter.test', 'email_verified_at' => now()]);
    $shared = $this->createUserWorkspace($squatter);
    $second = User::factory()->create(['email' => 'second@squatter.test', 'email_verified_at' => now()]);
    $shared->users()->attach($second->id, ['role' => User::ROLE_ADMIN]);

    $jwt = fbcPasswordLogin('first@squatter.test')->assertOk()->json('token');
    fbcRequest($jwt, 'PATCH', '/settings/profile', [
        'name' => 'Owner',
        'email' => 'owner@company.test',
        'current_password' => 'Abcd@1234',
    ])->assertSuccessful();
    expect($squatter->fresh()->email_verified_at)->toBeNull();

    $this->travel(5)->seconds();
    fbcConnectByCode('owner@company.test')->assertOk()->assertJsonPath('status', 'connected');

    $owner = $squatter->fresh();
    $connection = PartnerConnection::query()->sole();
    expect($owner->claim_review_pending_at)->not->toBeNull()
        ->and($connection->owner_user_id)->toBe($owner->id)
        ->and($connection->workspace_id)->not->toBe($shared->id)
        ->and($connection->workspace->users()->pluck('users.id')->all())->toBe([$owner->id])
        ->and($second->workspaces()->pluck('workspaces.id')->all())->not->toContain($connection->workspace_id);
});

it('uses the owner\'s own workspace again once they have reviewed the claim', function () {
    $user = User::factory()->create([
        'email' => 'owner@company.test', 'email_verified_at' => now(), 'claim_review_pending_at' => now(),
    ]);
    $workspace = $this->createUserWorkspace($user);
    $workspace->users()->attach(User::factory()->create()->id, ['role' => User::ROLE_ADMIN]);
    $jwt = fbcPasswordLogin('owner@company.test')->assertOk()->json('token');

    fbcRequest($jwt, 'POST', '/user/claim-review')->assertOk();
    expect($user->fresh()->claim_review_pending_at)->toBeNull();

    fbcConnectByCode('owner@company.test')->assertOk()->assertJsonPath('status', 'connected');
    expect(PartnerConnection::query()->sole()->workspace_id)->toBe($workspace->id);
});
