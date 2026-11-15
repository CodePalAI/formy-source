<?php

use App\Models\Fireberry\FireberryHandoff;
use App\Models\Fireberry\FireberryIdentity;
use App\Models\Partners\PartnerConnection;
use App\Service\Fireberry\Auth\FireberrySessionTokens;

/*
|--------------------------------------------------------------------------
| From a Fireberry component to formy.co.il, signed in
|--------------------------------------------------------------------------
|
| "Edit in Formy" and "upgrade" open formy.co.il already signed in. The
| link works once, for a minute, only for an owner or editor in the
| connected workspace, and signs in through the ordinary sign-in path: a
| blocked account is refused and two-factor verification still applies.
|
*/

const FBH_ORIGIN = 'https://1-11111111-2222-3333-4444-555555555555.apps.fireberry.com';
const FBH_ORG = '6faa241f-590b-47d8-bff9-9f61076c8ee2';

beforeEach(function () {
    config([
        'fireberry.enabled' => true,
        'fireberry.org_allowlist' => [],
        'fireberry.component_origins' => [FBH_ORIGIN],
        'app.front_url' => 'https://formy.co.il',
    ]);

    $this->owner = $this->createUser(['email' => 'owner@example.test', 'email_verified_at' => now()]);
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->connection = PartnerConnection::query()->create([
        'partner' => 'fireberry', 'external_org_id' => FBH_ORG, 'workspace_id' => $this->workspace->id,
        'owner_user_id' => $this->owner->id, 'status' => 'verified', 'verified_at' => now(),
        'first_seen_at' => now(), 'session_version' => 1, 'test_completions' => 0,
    ]);
    $this->identity = FireberryIdentity::query()->create([
        'partner_connection_id' => $this->connection->id, 'fireberry_user_id' => 'a6a54dd6-9cfe-4a3e-9135-a9ffc3a662f6',
        'email' => 'owner@example.test', 'full_name' => 'תומר גל', 'role' => 'owner', 'status' => 'active',
        'user_id' => $this->owner->id, 'verified_at' => now(), 'session_version' => 1,
    ]);
});

function fbhHeaders(FireberryIdentity $identity): array
{
    $token = FireberrySessionTokens::fromConfig()->mint($identity->fresh(), test()->connection->fresh())['token'];

    return ['Origin' => FBH_ORIGIN, 'X-Formy-Fireberry' => '1', FireberrySessionTokens::HEADER => $token];
}

function fbhToken(string $url): string
{
    expect($url)->toStartWith('https://formy.co.il/auth/handoff#t=');

    return substr($url, strlen('https://formy.co.il/auth/handoff#t='));
}

it('hands an owner to formy.co.il once, signed in, on an allowed page', function () {
    $url = $this->withHeaders(fbhHeaders($this->identity))
        ->postJson('/fireberry/v1/handoff', ['next' => '/pricing'])
        ->assertCreated()
        ->json('url');

    $token = fbhToken($url);
    expect(FireberryHandoff::query()->where('token_hash', FireberryHandoff::hashToken($token))->exists())->toBeTrue();

    $this->postJson('/auth/handoff/exchange', ['token' => $token])
        ->assertOk()
        ->assertJsonPath('next', '/pricing')
        ->assertJsonPath('token_type', 'bearer')
        ->assertJsonStructure(['token', 'expires_in']);

    $this->postJson('/auth/handoff/exchange', ['token' => $token])
        ->assertStatus(410)
        ->assertJsonPath('code', 'fireberry.handoff_invalid');
});

it('refuses pages outside the allowed list and people who only send', function () {
    $this->withHeaders(fbhHeaders($this->identity))
        ->postJson('/fireberry/v1/handoff', ['next' => '//evil.example/path'])
        ->assertUnprocessable();

    $sender = $this->createUser(['email' => 'sender@example.test', 'email_verified_at' => now()]);
    $this->workspace->users()->attach($sender->id, ['role' => 'user']);
    $senderIdentity = FireberryIdentity::query()->create([
        'partner_connection_id' => $this->connection->id, 'fireberry_user_id' => 'b6a54dd6-9cfe-4a3e-9135-a9ffc3a662f6',
        'email' => 'sender@example.test', 'full_name' => 'נציגה', 'role' => 'sender', 'status' => 'active',
        'user_id' => $sender->id, 'verified_at' => now(), 'session_version' => 1,
    ]);

    $this->withHeaders(fbhHeaders($senderIdentity))
        ->postJson('/fireberry/v1/handoff', ['next' => '/home'])
        ->assertForbidden();
});

it('expires an unused link after its minute', function () {
    $url = $this->withHeaders(fbhHeaders($this->identity))
        ->postJson('/fireberry/v1/handoff', ['next' => '/home'])
        ->json('url');

    $this->travel(2)->minutes();

    $this->postJson('/auth/handoff/exchange', ['token' => fbhToken($url)])->assertStatus(410);
});

it('still asks for two-factor verification when the account has it', function () {
    $secret = $this->owner->createTwoFactorAuth();
    $this->owner->confirmTwoFactorAuth($secret->makeCode());

    $url = $this->withHeaders(fbhHeaders($this->identity))
        ->postJson('/fireberry/v1/handoff', ['next' => '/home'])
        ->json('url');

    $this->postJson('/auth/handoff/exchange', ['token' => fbhToken($url)])
        ->assertStatus(422)
        ->assertJsonPath('requires_2fa', true)
        ->assertJsonPath('next', '/home')
        ->assertJsonMissingPath('token');
});
