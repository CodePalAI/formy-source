<?php

use App\Models\User;
use Tymon\JWTAuth\Facades\JWTAuth;

it('issues a new token with a full lifetime', function () {
    config(['jwt.ttl' => 60 * 24 * 7]);

    $login = $this->postJson('/login', [
        'email' => User::factory()->create()->email,
        'password' => 'Abcd@1234',
    ])->assertSuccessful();

    $response = $this->withToken($login->json('token'))
        ->postJson('/auth/refresh')
        ->assertSuccessful()
        ->assertJsonStructure(['token', 'expires_in'])
        ->assertJson(['token_type' => 'bearer']);

    expect($response->json('token'))->not->toBe($login->json('token'));
    $this->assertEqualsWithDelta(config('jwt.ttl') * 60, $response->json('expires_in'), 5);
});

it('keeps honouring the remember-me lifetime across refreshes', function () {
    config([
        'jwt.ttl' => 60,
        'jwt.remember_ttl' => 60 * 24 * 30,
    ]);

    $login = $this->postJson('/login', [
        'email' => User::factory()->create()->email,
        'password' => 'Abcd@1234',
        'remember' => true,
    ])->assertSuccessful();

    // The remember-me intent travels in the token itself (`rmb` claim), so the
    // renewed token must not silently drop back to the short TTL.
    $response = $this->withToken($login->json('token'))
        ->postJson('/auth/refresh')
        ->assertSuccessful();

    $this->assertEqualsWithDelta(config('jwt.remember_ttl') * 60, $response->json('expires_in'), 5);
    expect(JWTAuth::setToken($response->json('token'))->getPayload()->get('rmb'))->toBeTrue();
});

it('leaves the previous token usable so in-flight requests do not fail', function () {
    $login = $this->postJson('/login', [
        'email' => User::factory()->create()->email,
        'password' => 'Abcd@1234',
    ])->assertSuccessful();

    $oldToken = $login->json('token');

    $this->withToken($oldToken)->postJson('/auth/refresh')->assertSuccessful();

    $this->withToken($oldToken)->getJson('/user')->assertSuccessful();
});

it('rejects refresh without a token', function () {
    $this->postJson('/auth/refresh')->assertStatus(401);
});

it('carries impersonation attribution across a refresh', function () {
    $admin = User::factory()->create();
    config(['opnform.admin_emails' => [$admin->email], 'opnform.moderator_emails' => [$admin->email]]);
    $target = User::factory()->create();

    $impersonation = $this->withToken(JWTAuth::fromUser($admin))
        ->postJson("/moderator/impersonate/{$target->id}")
        ->assertSuccessful()
        ->json('token');

    expect(JWTAuth::setToken($impersonation)->getPayload()->get('admin_impersonating'))->toBeTrue();

    $refreshed = $this->withToken($impersonation)
        ->postJson('/auth/refresh')
        ->assertSuccessful()
        ->json('token');

    // Worth pinning because nothing in our code carries these across: the
    // renewal mints from the user model, whose custom claims are only ua/rmb.
    // They survive because Manager::decode() pushes the *incoming* token's
    // claims into the shared payload factory, and Factory::make() does not
    // reset, so the new token inherits them. That is upstream behaviour we
    // depend on rather than state, and losing it would be silent: admin
    // actions would stop being attributed to the impersonator in the audit log
    // (AuditLogger::impersonatorId), impersonated traffic would start writing
    // the victim's last_seen_at (TrackUserActivity), and the carve-out that
    // lets an admin inspect a blocked account would lapse (CheckUserIsBlocked).
    $payload = JWTAuth::setToken($refreshed)->getPayload();
    expect($payload->get('admin_impersonating'))->toBeTrue()
        ->and($payload->get('impersonator_id'))->toBe($admin->id);
});

it('does not invent impersonation claims on an ordinary refresh', function () {
    $login = $this->postJson('/login', [
        'email' => User::factory()->create()->email,
        'password' => 'Abcd@1234',
    ])->assertSuccessful();

    $refreshed = $this->withToken($login->json('token'))
        ->postJson('/auth/refresh')
        ->assertSuccessful()
        ->json('token');

    $payload = JWTAuth::setToken($refreshed)->getPayload();
    expect($payload->get('impersonating'))->toBeNull()
        ->and($payload->get('admin_impersonating'))->toBeNull()
        ->and($payload->get('impersonator_id'))->toBeNull();
});

it('confines a moderator impersonation to the read-only allow-list', function () {
    $moderator = User::factory()->create();
    config(['opnform.moderator_emails' => [$moderator->email]]);
    $target = User::factory()->create();

    $impersonation = $this->withToken(JWTAuth::fromUser($moderator))
        ->postJson("/moderator/impersonate/{$target->id}")
        ->assertSuccessful()
        ->json('token');

    // Explains why the test above has to use an admin: `auth.refresh` is not on
    // ImpersonationMiddleware's allow-list, so a moderator's impersonated
    // session cannot slide at all -- it just expires at TTL.
    $this->withToken($impersonation)->getJson('/settings/tokens')->assertStatus(403);
    $this->withToken($impersonation)->postJson('/auth/refresh')->assertStatus(403);
});
