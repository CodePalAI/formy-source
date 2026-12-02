<?php

use App\Models\AdminAuditLog;
use App\Models\User;
use Illuminate\Support\Facades\Log;
use Tymon\JWTAuth\Facades\JWTAuth;

/*
 * Starting an impersonation mints another account's token and writes the
 * audit log, so it is a POST: a link, an image or a prefetch (a GET) can
 * never start one.
 */

function impersonationModerator(): User
{
    $moderator = User::factory()->create();
    config(['opnform.moderator_emails' => [$moderator->email]]);

    return $moderator;
}

it('refuses a GET, which mints nothing and logs nothing', function () {
    Log::spy();
    $moderator = impersonationModerator();
    $target = User::factory()->create();
    $before = AdminAuditLog::count();

    $this->withToken(JWTAuth::fromUser($moderator))
        ->getJson("/moderator/impersonate/{$target->id}")
        ->assertStatus(405)
        ->assertJsonMissingPath('token');

    expect(AdminAuditLog::count())->toBe($before);
    Log::shouldNotHaveReceived('warning', [\Mockery::pattern('/Impersonation started/'), \Mockery::any()]);
});

it('still starts one for a moderator over POST, and writes the audit log', function () {
    $moderator = impersonationModerator();
    $target = User::factory()->create();

    $response = $this->withToken(JWTAuth::fromUser($moderator))
        ->postJson("/moderator/impersonate/{$target->id}")
        ->assertSuccessful()
        ->assertJsonPath('token_type', 'bearer');
    expect($response->json('expires_in'))->toBeInt()->toBeGreaterThan(0);
    $token = $response->json('token');

    $payload = JWTAuth::setToken($token)->getPayload();
    expect($payload->get('sub'))->toBe((string) $target->id)
        ->and($payload->get('impersonating'))->toBeTrue()
        ->and($payload->get('impersonator_id'))->toBe($moderator->id);

    $entry = AdminAuditLog::query()->latest('id')->first();
    expect($entry)->not->toBeNull()
        ->and($entry->summary)->toBe('Impersonation started')
        ->and($entry->actor_id)->toBe($moderator->id);
});

it('still refuses an admin target over POST', function () {
    $moderator = impersonationModerator();
    $admin = User::factory()->create();
    config(['opnform.admin_emails' => [$admin->email]]);
    $before = AdminAuditLog::count();

    $this->withToken(JWTAuth::fromUser($moderator))
        ->postJson("/moderator/impersonate/{$admin->id}")
        ->assertJsonMissingPath('token')
        ->assertJsonPath('message', trans('messages.admin.cannot_impersonate_admin'));

    expect(AdminAuditLog::count())->toBe($before);
});

it('still refuses a signed-out visitor', function () {
    $target = User::factory()->create();

    $this->postJson("/moderator/impersonate/{$target->id}")
        ->assertUnauthorized()
        ->assertJsonMissingPath('token');
});

it('still refuses somebody who is not staff', function () {
    $target = User::factory()->create();

    $this->withToken(JWTAuth::fromUser(User::factory()->create()))
        ->postJson("/moderator/impersonate/{$target->id}")
        ->assertForbidden()
        ->assertJsonMissingPath('token');
});
