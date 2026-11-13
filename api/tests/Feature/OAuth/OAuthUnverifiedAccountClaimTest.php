<?php

use App\Enums\AccessTokenAbility;
use App\Integrations\OAuth\Drivers\OAuthFacebookDriver;
use App\Integrations\OAuth\OAuthProviderService;
use App\Mail\AccountClaimedEmail;
use App\Models\CashCow\CashCowStore;
use App\Models\Mcp\McpConnection;
use App\Models\OAuthProvider;
use App\Models\User;
use App\Models\UserInvite;
use App\Models\Workspace;
use App\Rules\ValidReCaptcha;
use App\Service\OAuth\OAuthUserDataService;
use App\Service\OAuth\OAuthUserService;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\OAuthBrowser;

uses()->group('oauth');

/**
 * FORMY-SEC-1: an OAuth sign-in for an address whose account was never
 * verified.
 *
 * The account may belong to whoever registered the address with a password
 * (that signs in at once, unverified) and is waiting for its owner to choose
 * "Continue with Google". Linking it as it stood handed the owner an account
 * the registrant could still read through the password, an open JWT, a
 * personal access token or an MCP connection. The sign-in now claims the
 * account and ends each of those. A verified account still links as before.
 */

beforeEach(function () {
    config([
        'services.google.client_id' => 'google-client-id',
        'services.google.client_secret' => 'google-client-secret',
        'services.google.redirect' => 'https://formy.test/oauth/google/callback',
    ]);
    Notification::fake();
    Mail::fake();
    Http::fake([ValidReCaptcha::RECAPTCHA_VERIFY_URL => Http::response(['success' => true])]);
});

/** One request, read from its own credential, as each is in production. */
function claimRequest(?string $credential, string $method, string $path, array $body = [])
{
    McpOAuth::resetAuth();
    $request = $credential === null ? test()->withoutToken() : test()->withToken($credential);

    return $request->json($method, $path, $body);
}

function registerWithPassword(string $email): string
{
    McpOAuth::resetAuth();

    return test()->withoutToken()->postJson('/register', [
        'name' => 'Registrant',
        'email' => $email,
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
        'g-recaptcha-response' => 'test-token',
    ])->assertSuccessful()->json('token');
}

function passwordLogin(string $email)
{
    McpOAuth::resetAuth();

    return test()->withoutToken()->postJson('/login', ['email' => $email, 'password' => 'Abcd@1234']);
}

function readToken(User $user): string
{
    return $user->createToken('registrant', [
        AccessTokenAbility::WorkspacesRead->value,
    ])->plainTextToken;
}

/** The address's owner completing "Continue with Google". */
function continueWithGoogle(string $email): string
{
    test()->mock(OAuthUserDataService::class)->shouldReceive('extractFromRedirect')
        ->with(OAuthProviderService::Google)->andReturn([
            'name' => 'Owner',
            'email' => $email,
            'email_verified' => true,
            'provider_user_id' => 'google-owner',
            'access_token' => 'owner-access-token',
            'refresh_token' => null,
            'avatar' => null,
            'scopes' => ['openid', 'profile', 'email'],
        ]);

    $state = OAuthBrowser::keep(claimRequest(null, 'POST', '/oauth/connect/google', ['intent' => 'auth'])
        ->assertSuccessful())->json('state');

    return claimRequest(null, 'POST', route('oauth.callback', 'google'), ['state' => $state, 'code' => 'synthetic-code'])
        ->assertSuccessful()->json('token');
}

it('ends every way in for whoever registered the address, and signs its owner in', function () {
    $registrantJwt = registerWithPassword('owner@company.test');
    $user = User::whereEmail('owner@company.test')->sole();
    expect($user->email_verified_at)->toBeNull();

    $pat = readToken($user);
    $user->createTwoFactorAuth();
    expect($user->confirmTwoFactorAuth($user->makeTwoFactorCode()))->toBeTrue();

    claimRequest($registrantJwt, 'GET', '/user')->assertOk();
    claimRequest($pat, 'GET', '/open/workspaces')->assertOk();

    $this->travel(5)->seconds();
    $ownerJwt = continueWithGoogle('owner@company.test');

    $user = $user->fresh();
    expect($user->password)->toBeNull()
        ->and($user->email_verified_at)->not->toBeNull()
        ->and($user->tokens_valid_after)->not->toBeNull()
        ->and($user->hasTwoFactorEnabled())->toBeFalse()
        ->and($user->tokens()->count())->toBe(0)
        ->and(OAuthProvider::where('user_id', $user->id)->sole()->provider_user_id)->toBe('google-owner');

    passwordLogin('owner@company.test')->assertUnprocessable();
    claimRequest($registrantJwt, 'GET', '/user')->assertUnauthorized();
    claimRequest($registrantJwt, 'POST', '/auth/refresh')->assertUnauthorized();
    claimRequest($pat, 'GET', '/open/workspaces')->assertUnauthorized();

    claimRequest($ownerJwt, 'GET', '/user')->assertOk()->assertJsonPath('email', 'owner@company.test');
    claimRequest($ownerJwt, 'POST', '/auth/refresh')->assertOk()->assertJsonStructure(['token']);
});

it('claims an account whose address was moved onto someone else\'s', function () {
    $user = User::factory()->create(['email' => 'registrant@elsewhere.test']);
    $registrantJwt = passwordLogin('registrant@elsewhere.test')->assertOk()->json('token');

    claimRequest($registrantJwt, 'PATCH', '/settings/profile', [
        'name' => 'Registrant',
        'email' => 'owner@company.test',
        'current_password' => 'Abcd@1234',
    ])->assertSuccessful();
    expect($user->fresh()->email_verified_at)->toBeNull();

    $this->travel(5)->seconds();
    $ownerJwt = continueWithGoogle('owner@company.test');

    expect($user->fresh()->password)->toBeNull();
    claimRequest($registrantJwt, 'GET', '/user')->assertUnauthorized();
    passwordLogin('owner@company.test')->assertUnprocessable();
    claimRequest($ownerJwt, 'GET', '/user')->assertOk()->assertJsonPath('id', $user->id);
});

it('revokes the MCP connections the registrant made', function () {
    McpOAuth::configure();
    $user = User::factory()->create(['email' => 'owner@company.test', 'email_verified_at' => null]);
    [, $browser] = McpOAuth::login($user);
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser);
    McpOAuth::resource($tokens['access_token'])->assertOk();

    $this->travel(5)->seconds();
    continueWithGoogle('owner@company.test');

    expect(McpConnection::query()->findOrFail($tokens['connection_id'])->revoked_at)->not->toBeNull();
    McpOAuth::resource($tokens['access_token'])->assertUnauthorized();
});

it('links a verified account and revokes nothing', function () {
    $user = User::factory()->create(['email' => 'owner@company.test']);
    $jwt = passwordLogin('owner@company.test')->assertOk()->json('token');
    $pat = readToken($user);

    $this->travel(5)->seconds();
    continueWithGoogle('owner@company.test');

    $user = $user->fresh();
    expect($user->password)->not->toBeNull()
        ->and($user->tokens_valid_after)->toBeNull()
        ->and($user->tokens()->count())->toBe(1);
    claimRequest($jwt, 'GET', '/user')->assertOk();
    claimRequest($pat, 'GET', '/open/workspaces')->assertOk();
    passwordLogin('owner@company.test')->assertOk();
});

it('cancels the invites the registrant left pending, and counts the members it let in', function () {
    registerWithPassword('owner@company.test');
    $user = User::whereEmail('owner@company.test')->sole();
    $workspace = $user->workspaces()->sole();

    // From before an unverified account was refused both (WorkspacePolicy::inviteUser).
    $accomplice = User::factory()->create();
    $workspace->users()->attach($accomplice->id, ['role' => User::ROLE_ADMIN]);
    $invite = UserInvite::inviteUser('accomplice@elsewhere.test', User::ROLE_USER, $workspace, now()->addDays(7));
    // Someone else's workspace, which the claimed account does not administer.
    $other = Workspace::factory()->create();
    $other->users()->attach($accomplice->id, ['role' => User::ROLE_ADMIN]);
    $otherInvite = UserInvite::inviteUser('colleague@elsewhere.test', User::ROLE_USER, $other, now()->addDays(7));
    // A CashCow store the registrant linked (FORMY-SEC-1c), and one they
    // linked and then disconnected, which no longer reaches anything.
    CashCowStore::factory()->linkedTo($workspace, $user)->create();
    CashCowStore::factory()->linkedTo($workspace, $user)->create(['status' => CashCowStore::STATUS_DISCONNECTED]);

    Log::spy();
    continueWithGoogle('owner@company.test');

    expect(UserInvite::find($invite->id))->toBeNull()
        ->and(UserInvite::find($otherInvite->id))->not->toBeNull()
        ->and($workspace->users()->whereKey($accomplice->id)->exists())->toBeTrue();

    Log::shouldHaveReceived('warning')->withArgs(fn (string $message, array $context) => $message === 'OAuth sign-in claimed an account whose address was unverified'
        && $context['user_id'] === $user->id
        && $context['workspace_members'] === 1
        && $context['pending_invites'] === 1
        && $context['form_integrations'] === 0
        && $context['payment_connections'] === 0
        && $context['cashcow_stores'] === 1
        && ! array_key_exists('email', $context))->once();
});

it('keeps a JWT issued in the same second as the cut-off, and refuses one issued before it', function () {
    $this->freezeSecond();
    $user = User::factory()->create();
    $jwt = passwordLogin($user->email)->assertOk()->json('token');

    $user->forceFill(['tokens_valid_after' => now()->startOfSecond()])->save();
    claimRequest($jwt, 'GET', '/user')->assertOk();

    $user->forceFill(['tokens_valid_after' => now()->addSecond()->startOfSecond()])->save();
    claimRequest($jwt, 'GET', '/user')->assertUnauthorized();
});

/**
 * FORMY-COPY-CLAIM: the owner learns what the claim cut off (A, an email) and
 * is asked to review what it kept (B, a dashboard notice). The Hebrew is the
 * copy Tomer approved, word for word.
 */
describe('telling the owner', function () {
    it('emails the claimed address what was cut off, once, with a plain link to the members settings', function () {
        registerWithPassword('owner@company.test');
        $user = User::whereEmail('owner@company.test')->sole();

        $this->travel(5)->seconds();
        continueWithGoogle('owner@company.test');

        Mail::assertQueued(AccountClaimedEmail::class, 1);
        Mail::assertQueued(AccountClaimedEmail::class, fn (AccountClaimedEmail $mail) => $mail->hasTo('owner@company.test')
            && $mail->user->is($user)
            && $mail->provider === 'Google');

        $mail = new AccountClaimedEmail($user->fresh(), 'Google');
        $mail->render();
        $mail->assertHasSubject('אבטחנו את החשבון שלכם ב-Formy');
        foreach ([
            'שלום,',
            'נכנסתם עכשיו ל-Formy עם Google בכתובת owner@company.test. חשבון עם הכתובת הזו כבר היה קיים, אבל המייל שלו לא אומת אף פעם. כדי שאף אחד אחר לא יוכל להמשיך להשתמש בו, ניתקנו כל גישה שלא אומתה:',
            'הסיסמה הוסרה. מעכשיו נכנסים עם Google.',
            'דרכי כניסה אחרות שהיו מחוברות לחשבון הוסרו.',
            'האימות הדו-שלבי כובה.',
            'טוקני ה-API וחיבורי ה-MCP (למשל Claude או ChatGPT) נמחקו.',
            'כל ההתחברויות הקודמות לחשבון נותקו.',
            'הזמנות לסביבת העבודה שעוד לא התקבלו בוטלו.',
            'רוצים גם סיסמה? בעמוד הכניסה לחצו על "שכחתי סיסמה" וקבעו סיסמה חדשה. את האימות הדו-שלבי אפשר להפעיל שוב בהגדרות, בלשונית "אבטחה".',
            'אם אתם פתחתם את החשבון, אפשר לחבר מחדש את מה שאתם צריכים. אם לא, בדקו מי חבר בסביבת העבודה, אילו אינטגרציות מחוברות לטפסים ואילו חיבורי תשלומים וחשבוניות (Cardcom, מורנינג) וחנויות קאשקאו מחוברות, והסירו כל מה שאתם לא מכירים.',
            'לבדיקת הגישה לחשבון',
        ] as $line) {
            $mail->assertSeeInText($line);
        }
        $mail->assertSeeInHtml('href="'.front_url('/home?workspace-settings=members').'"', false);
    });

    it('sends nothing when a verified account links', function () {
        User::factory()->create(['email' => 'owner@company.test']);

        $this->travel(5)->seconds();
        continueWithGoogle('owner@company.test');

        Mail::assertNotQueued(AccountClaimedEmail::class);
    });

    it('asks for a review only when the claim kept someone else\'s access', function () {
        registerWithPassword('owner@company.test');
        $user = User::whereEmail('owner@company.test')->sole();
        // A pending invite is cancelled by the claim, so it leaves nothing to review.
        UserInvite::inviteUser('accomplice@elsewhere.test', User::ROLE_USER, $user->workspaces()->sole(), now()->addDays(7));

        $this->travel(5)->seconds();
        $jwt = continueWithGoogle('owner@company.test');

        expect($user->fresh()->claim_review_pending_at)->toBeNull();
        claimRequest($jwt, 'GET', '/user')->assertOk()->assertJsonPath('claim_review_pending', false);
    });

    it('asks for a review while a member the registrant let in remains, and stops once the owner says it is theirs', function () {
        registerWithPassword('owner@company.test');
        $user = User::whereEmail('owner@company.test')->sole();
        $user->workspaces()->sole()->users()->attach(User::factory()->create()->id, ['role' => User::ROLE_ADMIN]);

        $this->travel(5)->seconds();
        $jwt = continueWithGoogle('owner@company.test');

        expect($user->fresh()->claim_review_pending_at)->not->toBeNull();
        $current = claimRequest($jwt, 'GET', '/user')->assertOk()->assertJsonPath('claim_review_pending', true);
        expect($current->json())->not->toHaveKey('claim_review_pending_at');

        claimRequest($jwt, 'POST', route('user.claim-review'))
            ->assertOk()
            ->assertJsonPath('id', $user->id)
            ->assertJsonPath('claim_review_pending', false);
        expect($user->fresh()->claim_review_pending_at)->toBeNull();
    });

    it('leaves the review to the account holder, not an impersonating admin', function () {
        $user = User::factory()->create();
        $user->forceFill(['claim_review_pending_at' => now()])->save();
        $token = auth('api')->claims(['admin_impersonating' => true, 'impersonator_id' => 999])->login($user);

        claimRequest($token, 'POST', route('user.claim-review'))
            ->assertOk()
            ->assertJsonPath('claim_review_pending', true);
        expect($user->fresh()->claim_review_pending_at)->not->toBeNull();
    });

    it('refuses a signed-out request', function () {
        claimRequest(null, 'POST', route('user.claim-review'))->assertUnauthorized();
    });
});

describe('Facebook', function () {
    it('does not vouch for an address by default', function () {
        expect(config('services.facebook.trust_email'))->toBeFalse()
            ->and((new OAuthFacebookDriver())->assertsVerifiedEmail([]))->toBeFalse();
    });

    it('cannot reach or claim an account that already holds the address', function () {
        $user = User::factory()->create(['email' => 'owner@company.test', 'email_verified_at' => null]);

        expect(fn () => app(OAuthUserService::class)->findOrCreateUser([
            'name' => 'Someone',
            'email' => 'owner@company.test',
            'provider_user_id' => 'fb-1',
            'email_verified' => (new OAuthFacebookDriver())->assertsVerifiedEmail([]),
        ], OAuthProviderService::Facebook))->toThrow(HttpResponseException::class);

        expect($user->fresh()->password)->not->toBeNull();
    });
});
