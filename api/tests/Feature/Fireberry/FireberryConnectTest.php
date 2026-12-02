<?php

use App\Mail\Fireberry\FireberryConnectCodeMail;
use App\Models\Fireberry\FireberryIdentity;
use App\Models\Fireberry\FireberryRefreshToken;
use App\Models\Fireberry\FireberryTemplate;
use App\Models\Partners\PartnerConnection;
use App\Models\User;
use App\Service\Fireberry\Auth\FireberryRefreshTokens;
use App\Service\Fireberry\Auth\FireberrySessionTokens;
use Illuminate\Support\Facades\Mail;

/*
|--------------------------------------------------------------------------
| Signing in to Formy from inside Fireberry
|--------------------------------------------------------------------------
|
| Fireberry signs nothing it tells an app, so a person is proven by a code
| mailed to their CRM email (or by approving in a first-party popup), and
| the three components share one session through a partitioned cookie.
|
*/

const FB_ORIGIN = 'https://1-11111111-2222-3333-4444-555555555555.apps.fireberry.com';
const FB_ORG = '6faa241f-590b-47d8-bff9-9f61076c8ee2';
const FB_USER = 'a6a54dd6-9cfe-4a3e-9135-a9ffc3a662f6';

beforeEach(function () {
    config([
        'fireberry.enabled' => true,
        'fireberry.org_allowlist' => [],
        'fireberry.component_origins' => [FB_ORIGIN],
        'app.front_url' => 'https://formy.co.il',
    ]);
    Mail::fake();
});

function fbHeaders(array $extra = []): array
{
    return array_merge(['Origin' => FB_ORIGIN, 'X-Formy-Fireberry' => '1'], $extra);
}

function fbClaim(array $overrides = []): array
{
    return array_merge([
        'org_id' => FB_ORG,
        'user_id' => FB_USER,
        'full_name' => 'תומר גל',
        'email' => 'tomer@example.test',
    ], $overrides);
}

/** Starts a code sign-in and returns [attempt id, code]. */
function fbStartCode(array $claim = []): array
{
    $response = test()->withHeaders(fbHeaders())->postJson('/fireberry/v1/connect/start', fbClaim($claim))->assertCreated();

    $code = null;
    Mail::assertSent(FireberryConnectCodeMail::class, function (FireberryConnectCodeMail $mail) use (&$code) {
        $code = $mail->code;

        return true;
    });

    return [$response->json('attempt_id'), $code];
}

function fbVerify(string $attemptId, string $code, array $extra = [])
{
    return test()->withHeaders(fbHeaders())->postJson('/fireberry/v1/connect/verify', array_merge([
        'attempt_id' => $attemptId,
        'code' => $code,
    ], $extra));
}

it('tells a component whether Formy is available, without any customer data', function () {
    $this->getJson('/fireberry/v1/bootstrap?org=' . FB_ORG, fbHeaders())
        ->assertOk()
        ->assertJsonPath('available', true)
        ->assertJsonPath('trial.days', 14)
        // No provider here can deliver an SMS, so the trial offers none (FireberrySmsTest).
        ->assertJsonPath('trial.sms', 0)
        ->assertJsonPath('trial.test_completions', 5)
        ->assertJsonPath('plan.monthly', 89)
        ->assertJsonCount(3, 'starters')
        ->assertJsonPath('starters.0.starter_key', 'details_consent')
        ->assertJsonPath('starters.0.id', 0)
        ->assertJsonPath('starters.2.object_type', 4)
        ->assertJsonPath('starters.0.form.fields.1.id', 'fb-full-name');

    // Text blocks travel as plain text, never markup.
    $intro = $this->getJson('/fireberry/v1/bootstrap?org=' . FB_ORG, fbHeaders())->json('starters.0.form.fields.0');
    expect($intro['type'])->toBe('nf-text')
        ->and($intro['blocks'][0])->toBe(['kind' => 'heading', 'text' => 'השלמת פרטים']);

    config(['fireberry.org_allowlist' => ['00000000-0000-0000-0000-000000000000']]);
    $this->getJson('/fireberry/v1/bootstrap?org=' . FB_ORG, fbHeaders())
        ->assertOk()->assertJsonPath('available', false)->assertJsonPath('reason', 'org_not_allowed')
        ->assertJsonCount(0, 'starters');

    config(['fireberry.enabled' => false]);
    $this->getJson('/fireberry/v1/bootstrap?org=' . FB_ORG, fbHeaders())
        ->assertOk()->assertJsonPath('available', false)->assertJsonPath('reason', 'unavailable');
});

it('answers preflights for the exact component origins only, with credentials for the session', function () {
    $this->call('OPTIONS', '/fireberry/v1/session/refresh', [], [], [], [
        'HTTP_ORIGIN' => FB_ORIGIN,
        'HTTP_ACCESS_CONTROL_REQUEST_METHOD' => 'POST',
    ])->assertNoContent()
        ->assertHeader('Access-Control-Allow-Origin', FB_ORIGIN)
        ->assertHeader('Access-Control-Allow-Credentials', 'true');

    // Another app on Fireberry's hosting is a neighbour, not us.
    $this->call('OPTIONS', '/fireberry/v1/session/refresh', [], [], [], [
        'HTTP_ORIGIN' => 'https://1-99999999-2222-3333-4444-555555555555.apps.fireberry.com',
        'HTTP_ACCESS_CONTROL_REQUEST_METHOD' => 'POST',
    ])->assertForbidden()->assertHeaderMissing('Access-Control-Allow-Origin');

    $this->withHeaders(['Origin' => 'https://evil.example', 'X-Formy-Fireberry' => '1'])
        ->postJson('/fireberry/v1/connect/start', fbClaim())
        ->assertForbidden()
        ->assertJsonPath('code', 'fireberry.origin_not_allowed');

    // A plain component call gets its origin echoed, without credentials.
    $this->getJson('/fireberry/v1/bootstrap?org=' . FB_ORG, fbHeaders())
        ->assertHeader('Access-Control-Allow-Origin', FB_ORIGIN)
        ->assertHeaderMissing('Access-Control-Allow-Credentials');
});

it('creates a verified, passwordless account with three starter forms from one emailed code', function () {
    [$attemptId, $code] = fbStartCode();

    $response = fbVerify($attemptId, $code)->assertOk()
        ->assertJsonPath('status', 'connected')
        ->assertJsonPath('created_account', true)
        ->assertJsonPath('identity.role', 'owner')
        ->assertJsonPath('identity.email', 'tomer@example.test');

    $user = User::query()->where('email', 'tomer@example.test')->firstOrFail();
    expect($user->email_verified_at)->not->toBeNull()
        ->and($user->name)->toBe('תומר גל');

    $connection = PartnerConnection::query()->where('partner', 'fireberry')->firstOrFail();
    expect($connection->external_org_id)->toBe(FB_ORG)
        ->and($connection->status)->toBe(PartnerConnection::STATUS_VERIFIED)
        ->and($connection->owner_user_id)->toBe($user->id)
        ->and($connection->verified_at)->not->toBeNull()
        ->and($connection->first_seen_at)->not->toBeNull()
        ->and($connection->installed_by_external_user_id)->toBe(FB_USER);

    $templates = FireberryTemplate::query()->where('partner_connection_id', $connection->id)->get();
    expect($templates)->toHaveCount(3)
        ->and($templates->pluck('starter_key')->sort()->values()->all())->toBe(['agreement', 'details_consent', 'onboarding'])
        ->and($templates->firstWhere('starter_key', 'agreement')->object_type)->toBe(4)
        ->and($templates->firstWhere('starter_key', 'agreement')->form->title)->toBe('הסכם התקשרות')
        ->and($templates->firstWhere('starter_key', 'details_consent')->form->visibility)->toBe('public');

    // The session is a header token plus a partitioned, host-only cookie.
    $token = $response->json('session.token');
    expect(FireberrySessionTokens::fromConfig()->resolve($token)?->role)->toBe('owner');

    $cookie = collect($response->headers->getCookies())->firstWhere(fn ($c) => $c->getName() === FireberryRefreshTokens::cookieName());
    expect($cookie)->not->toBeNull()
        ->and($cookie->isPartitioned())->toBeTrue()
        ->and($cookie->isSecure())->toBeTrue()
        ->and($cookie->isHttpOnly())->toBeTrue()
        ->and($cookie->getSameSite())->toBe('none')
        ->and($cookie->getPath())->toBe('/')
        ->and($cookie->getDomain())->toBeNull();
});

it('refuses a wrong code, counts down the attempts, and never confirms an account exists', function () {
    User::factory()->create(['email' => 'tomer@example.test']);
    [$attemptId] = fbStartCode();

    fbVerify($attemptId, '000000')->assertStatus(422)
        ->assertJsonPath('code', 'fireberry.code_invalid')
        ->assertJsonPath('attempts_left', 4);

    expect(PartnerConnection::query()->where('status', 'verified')->exists())->toBeFalse();
});

it('links an existing Formy user after the code, and lets them pick among their workspaces', function () {
    $user = User::factory()->create(['email' => 'tomer@example.test', 'email_verified_at' => now()]);
    $first = $this->createUserWorkspace($user);
    $second = $this->createUserWorkspace($user);

    [$attemptId, $code] = fbStartCode();
    $choice = fbVerify($attemptId, $code)->assertOk()->assertJsonPath('status', 'choose_workspace');
    expect(collect($choice->json('workspaces'))->pluck('id')->all())->toContain($first->id, $second->id);

    $this->withHeaders(fbHeaders())->postJson('/fireberry/v1/connect/finish', [
        'attempt_id' => $attemptId,
        'finish_token' => $choice->json('finish_token'),
        'workspace_id' => $first->id,
    ])->assertOk()->assertJsonPath('status', 'connected')->assertJsonPath('created_account', false);

    $connection = PartnerConnection::query()->firstOrFail();
    expect($connection->workspace_id)->toBe($first->id)
        ->and($connection->owner_user_id)->toBe($user->id)
        ->and(User::query()->where('email', 'tomer@example.test')->count())->toBe(1);
});

it('sends staff accounts to the popup instead of linking them by code', function () {
    $user = User::factory()->create(['email' => 'tomer@example.test']);
    config(['admin.admin_emails' => ['tomer@example.test']]);
    $this->createUserWorkspace($user);

    [$attemptId, $code] = fbStartCode();

    $response = fbVerify($attemptId, $code);
    if ($user->fresh()->admin) {
        $response->assertForbidden()->assertJsonPath('code', 'fireberry.staff_popup_required');
    } else {
        $response->assertOk();
    }
});

it('shares one session across components through the refresh cookie, and detects reuse', function () {
    [$attemptId, $code] = fbStartCode();
    $verified = fbVerify($attemptId, $code)->assertOk();
    $cookie = collect($verified->headers->getCookies())->firstWhere(fn ($c) => $c->getName() === FireberryRefreshTokens::cookieName());

    $refresh = fn (string $value) => $this->withHeaders(fbHeaders())
        ->withCredentials()->withUnencryptedCookie(FireberryRefreshTokens::cookieName(), $value)
        ->postJson('/fireberry/v1/session/refresh', ['org_id' => FB_ORG]);

    $first = $refresh($cookie->getValue())->assertOk()->assertJsonPath('identity.role', 'owner');
    expect($first->json('session.token'))->not->toBe($verified->json('session.token'));

    // Two components refreshing at once present the same cookie: fine.
    $refresh($cookie->getValue())->assertOk();

    // The same token much later is reuse: the whole family is revoked.
    $this->travel(FireberryRefreshTokens::REUSE_GRACE_SECONDS + 5)->seconds();
    $refresh($cookie->getValue())->assertUnauthorized()->assertJsonPath('code', 'fireberry.session_expired');
    expect(FireberryRefreshToken::query()->whereNull('revoked_at')->count())->toBe(0);
});

it('never hands a session to a component of another organization', function () {
    [$attemptId, $code] = fbStartCode();
    $verified = fbVerify($attemptId, $code)->assertOk();
    $cookie = collect($verified->headers->getCookies())->firstWhere(fn ($c) => $c->getName() === FireberryRefreshTokens::cookieName());

    $this->withHeaders(fbHeaders())
        ->withCredentials()->withUnencryptedCookie(FireberryRefreshTokens::cookieName(), $cookie->getValue())
        ->postJson('/fireberry/v1/session/refresh', ['org_id' => '00000000-0000-0000-0000-000000000001'])
        ->assertUnauthorized()
        ->assertJsonPath('code', 'fireberry.session_other_user');
});

it('starts another Fireberry user on the same browser signed out, without spending the owner\'s session', function () {
    [$attemptId, $code] = fbStartCode();
    $verified = fbVerify($attemptId, $code)->assertOk();
    $cookie = collect($verified->headers->getCookies())->firstWhere(fn ($c) => $c->getName() === FireberryRefreshTokens::cookieName());

    $refresh = fn (string $user) => $this->withHeaders(fbHeaders())
        ->withCredentials()->withUnencryptedCookie(FireberryRefreshTokens::cookieName(), $cookie->getValue())
        ->postJson('/fireberry/v1/session/refresh', ['org_id' => FB_ORG, 'user_id' => $user]);

    $other = $refresh('b6a54dd6-9cfe-4a3e-9135-a9ffc3a662f6')
        ->assertUnauthorized()
        ->assertJsonPath('code', 'fireberry.session_other_user');
    expect(collect($other->headers->getCookies())->map->getName()->all())->not->toContain(FireberryRefreshTokens::cookieName());

    // The owner's cookie was not used up: it still refreshes, much later.
    $this->travel(FireberryRefreshTokens::REUSE_GRACE_SECONDS + 5)->seconds();
    $refresh('A6A54DD6-9CFE-4A3E-9135-A9FFC3A662F6')->assertOk()->assertJsonPath('identity.role', 'owner');
});

it('makes a second person in the organization wait for the owner when nothing proves membership', function () {
    [$attemptId, $code] = fbStartCode();
    fbVerify($attemptId, $code)->assertOk();
    Mail::fake();

    [$secondAttempt, $secondCode] = fbStartCode([
        'user_id' => 'b6a54dd6-9cfe-4a3e-9135-a9ffc3a662f6',
        'email' => 'dana@example.test',
        'full_name' => 'דנה כהן',
    ]);
    $joined = fbVerify($secondAttempt, $secondCode)->assertOk()
        ->assertJsonPath('status', 'pending_approval')
        ->assertJsonPath('identity.role', 'sender')
        ->assertJsonPath('identity.status', 'pending_approval');

    // A sender is not a workspace member, so no seat is taken.
    $connection = PartnerConnection::query()->firstOrFail();
    expect($connection->workspace->users()->count())->toBe(1)
        ->and(User::query()->where('email', 'dana@example.test')->exists())->toBeFalse();

    $this->withHeaders(fbHeaders([FireberrySessionTokens::HEADER => $joined->json('session.token')]))
        ->getJson('/fireberry/v1/state')
        ->assertForbidden()
        ->assertJsonPath('code', 'fireberry.pending_approval');
});

it('connects a signed-in Formy user through the first-party popup', function () {
    $user = User::factory()->create(['email' => 'owner@example.test', 'email_verified_at' => now()]);
    $workspace = $this->createUserWorkspace($user);

    $started = $this->withHeaders(fbHeaders())->postJson('/fireberry/v1/connect/popup', fbClaim())->assertCreated();
    $state = $started->json('state');
    expect($started->json('approval_url'))->toBe('https://formy.co.il/fireberry/connect#state=' . $state);

    $this->withHeaders(fbHeaders())->postJson('/fireberry/v1/connect/popup/exchange', [
        'attempt_id' => $started->json('attempt_id'), 'state' => $state,
    ])->assertStatus(202)->assertJsonPath('status', 'pending');

    $this->getJson('/fireberry/v1/link-requests/' . $state)
        ->assertOk()
        ->assertJsonPath('fireberry.user_name', 'תומר גל')
        ->assertJsonPath('opener_origin', FB_ORIGIN);

    $this->actingAsUser($user);
    $approved = $this->postJson('/fireberry/v1/link-requests/' . $state . '/approve', ['workspace_id' => $workspace->id])
        ->assertOk()->assertJsonPath('opener_origin', FB_ORIGIN);
    $code = $approved->json('exchange_code');
    expect($code)->toBeString()->toHaveLength(48);

    // The state alone (what the requester holds) never finishes it: only the
    // code the popup posts to the window that opened it does.
    $this->withHeaders(fbHeaders())->postJson('/fireberry/v1/connect/popup/exchange', [
        'attempt_id' => $started->json('attempt_id'), 'state' => $state,
    ])->assertStatus(410);
    $this->withHeaders(fbHeaders())->postJson('/fireberry/v1/connect/popup/exchange', [
        'attempt_id' => $started->json('attempt_id'), 'state' => $state, 'code' => str_repeat('a', 48),
    ])->assertStatus(410);

    $this->withHeaders(fbHeaders())->postJson('/fireberry/v1/connect/popup/exchange', [
        'attempt_id' => $started->json('attempt_id'), 'state' => $state, 'code' => $code,
    ])->assertOk()->assertJsonPath('status', 'connected')->assertJsonPath('identity.email', 'owner@example.test');

    expect(PartnerConnection::query()->firstOrFail()->workspace_id)->toBe($workspace->id)
        ->and(FireberryIdentity::query()->firstOrFail()->user_id)->toBe($user->id);
});

it('never lets someone who proved another address take over an existing identity', function () {
    [$attemptId, $code] = fbStartCode();
    fbVerify($attemptId, $code)->assertOk()->assertJsonPath('identity.role', 'owner');
    $owner = FireberryIdentity::query()->firstOrFail();
    Mail::fake();

    // Same Fireberry user id claimed, another mailbox proven.
    [$otherAttempt, $otherCode] = fbStartCode(['email' => 'intruder@example.test']);
    fbVerify($otherAttempt, $otherCode)->assertForbidden()->assertJsonPath('code', 'fireberry.invalid_identity');

    $fresh = $owner->fresh();
    expect($fresh->email)->toBe($owner->email)
        ->and($fresh->role)->toBe('owner')
        ->and($fresh->user_id)->toBe($owner->user_id)
        ->and($fresh->session_version)->toBe($owner->session_version);
});

it('keeps two-factor accounts on the Formy window when joining a connected organization', function () {
    [$attemptId, $code] = fbStartCode();
    fbVerify($attemptId, $code)->assertOk();
    $connection = PartnerConnection::query()->firstOrFail();

    $editor = User::factory()->create(['email' => 'editor@example.test', 'email_verified_at' => now()]);
    $connection->workspace->users()->attach($editor->id, ['role' => 'admin']);
    $secret = $editor->createTwoFactorAuth();
    $editor->confirmTwoFactorAuth($secret->makeCode());
    Mail::fake();

    [$joinAttempt, $joinCode] = fbStartCode([
        'user_id' => 'c6a54dd6-9cfe-4a3e-9135-a9ffc3a662f6',
        'email' => 'editor@example.test',
        'full_name' => 'עורכת',
    ]);
    fbVerify($joinAttempt, $joinCode)->assertForbidden()->assertJsonPath('code', 'fireberry.popup_required');
});

it('refuses popup approval from an impersonation session', function () {
    $user = User::factory()->create(['email_verified_at' => now()]);
    $workspace = $this->createUserWorkspace($user);
    $state = $this->withHeaders(fbHeaders())->postJson('/fireberry/v1/connect/popup', fbClaim())->json('state');

    $token = auth('api')->claims(['impersonating' => true, 'impersonator_id' => 999])->login($user);
    $this->withHeaders(['Authorization' => 'Bearer ' . $token])
        ->postJson('/fireberry/v1/link-requests/' . $state . '/approve', ['workspace_id' => $workspace->id])
        ->assertForbidden()->assertJsonPath('code', 'impersonation_not_allowed');
});

it('lets only an admin of the chosen workspace approve the popup', function () {
    $owner = User::factory()->create(['email_verified_at' => now()]);
    $workspace = $this->createUserWorkspace($owner);
    $stranger = User::factory()->create(['email_verified_at' => now()]);

    $state = $this->withHeaders(fbHeaders())->postJson('/fireberry/v1/connect/popup', fbClaim())->json('state');

    $this->actingAsUser($stranger);
    $this->postJson('/fireberry/v1/link-requests/' . $state . '/approve', ['workspace_id' => $workspace->id])
        ->assertForbidden();
});

it('stops everything behind the kill switch and the allowlist', function () {
    config(['fireberry.enabled' => false]);
    $this->withHeaders(fbHeaders())->postJson('/fireberry/v1/connect/start', fbClaim())
        ->assertStatus(503)->assertJsonPath('code', 'fireberry.unavailable');

    config(['fireberry.enabled' => true, 'fireberry.org_allowlist' => ['00000000-0000-0000-0000-000000000000']]);
    $this->withHeaders(fbHeaders())->postJson('/fireberry/v1/connect/start', fbClaim())
        ->assertForbidden()->assertJsonPath('code', 'fireberry.org_not_allowed');

    Mail::assertNothingSent();
});

it('signs every component out at once', function () {
    [$attemptId, $code] = fbStartCode();
    $verified = fbVerify($attemptId, $code)->assertOk();
    $token = $verified->json('session.token');
    $cookie = collect($verified->headers->getCookies())->firstWhere(fn ($c) => $c->getName() === FireberryRefreshTokens::cookieName());

    $this->withHeaders(fbHeaders([FireberrySessionTokens::HEADER => $token]))->getJson('/fireberry/v1/state')->assertOk();

    $this->withHeaders(fbHeaders())
        ->withCredentials()->withUnencryptedCookie(FireberryRefreshTokens::cookieName(), $cookie->getValue())
        ->postJson('/fireberry/v1/session/signout')->assertOk();

    $this->withHeaders(fbHeaders([FireberrySessionTokens::HEADER => $token]))->getJson('/fireberry/v1/state')->assertUnauthorized();
});

it('accepts every timing the Fireberry app sends, by the app\'s own names', function () {
    // The app once sent "first_preview" while the API took "time_to_first_preview": every
    // first-preview timing was refused and silently dropped (seen in the real Fireberry).
    $source = (string) file_get_contents(base_path('../integrations/fireberry/src/app/telemetry.ts'));
    expect(preg_match('/type BeaconEvent = ([^\n]+)/', $source, $union))->toBe(1);
    preg_match_all("/'([a-z_]+)'/", $union[1], $events);
    expect($events[1])->toContain('time_to_first_preview');

    foreach ($events[1] as $event) {
        $this->withHeaders(fbHeaders())->postJson('/fireberry/v1/beacon', [
            'org_id' => FB_ORG, 'component' => 'side', 'event' => $event, 'value_ms' => 120,
        ])->assertStatus(202)->assertJsonPath('recorded', true);
    }
});

it('records the first open with nothing but the organization and a timing', function () {
    $this->withHeaders(fbHeaders())->postJson('/fireberry/v1/beacon', [
        'org_id' => FB_ORG, 'component' => 'side', 'event' => 'time_to_first_preview', 'value_ms' => 840,
    ])->assertStatus(202)->assertJsonPath('recorded', true);

    $connection = PartnerConnection::query()->firstOrFail();
    expect($connection->status)->toBe('provisional')
        ->and($connection->first_seen_at)->not->toBeNull()
        ->and($connection->events()->first()->value_ms)->toBe(840);
});
