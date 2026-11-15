<?php

use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningPartnerConnectionAttempt;
use App\Models\User;
use Illuminate\Support\Facades\DB;

/*
|--------------------------------------------------------------------------
| Morning credential storage
|--------------------------------------------------------------------------
|
| The key Morning sends Formy on approval can issue real tax documents
| against a customer's accounting business. These tests pin that it is
| unreadable at rest, never serialized, and only reachable by a workspace
| admin — and that the approval request it arrives through cannot be forged
| or claimed twice.
|
*/

it('encrypts credentials at rest', function () {
    $connection = MorningConnection::factory()->create([
        'api_key_id' => 'key-id-abcd',
        'api_key_secret' => 'super-secret-value',
    ]);

    $raw = DB::table('morning_connections')->where('id', $connection->id)->first();

    expect($raw->api_key_id)->not->toBe('key-id-abcd')
        ->and($raw->api_key_secret)->not->toBe('super-secret-value')
        ->and($raw->api_key_id)->not->toContain('key-id-abcd')
        ->and($raw->api_key_secret)->not->toContain('super-secret-value');

    // …and still round-trips through the cast.
    expect($connection->fresh()->api_key_secret)->toBe('super-secret-value');
});

it('keeps credentials out of every serialization path', function () {
    $connection = MorningConnection::factory()->create([
        'api_key_id' => 'key-id-abcd',
        'api_key_secret' => 'super-secret-value',
    ]);

    // The three ways a secret realistically escapes: an array cast in a log
    // line, a JSON encode in an exception context, and the API resource.
    expect($connection->toArray())->not->toHaveKeys(['api_key_id', 'api_key_secret'])
        ->and(json_encode($connection))->not->toContain('super-secret-value')
        ->and(json_encode($connection))->not->toContain('key-id-abcd');

    $resource = (new \App\Http\Resources\Morning\MorningConnectionResource($connection))
        ->toArray(request());

    expect($resource)->not->toHaveKeys(['api_key_id', 'api_key_secret'])
        ->and(json_encode($resource))->not->toContain('super-secret-value');
});

it('derives a masked fingerprint on every write', function () {
    $connection = MorningConnection::factory()->create(['api_key_id' => 'abcdefgh1234']);

    expect($connection->credential_fingerprint)->toBe('1234');

    $connection->forceFill(['api_key_id' => 'zzzzzzzz9876'])->save();

    expect($connection->fresh()->credential_fingerprint)->toBe('9876');
});

it('treats only a verified, present connection as usable', function () {
    expect(MorningConnection::factory()->create(['status' => MorningConnection::STATUS_PENDING])->isUsable())->toBeFalse()
        ->and(MorningConnection::factory()->invalid()->create()->isUsable())->toBeFalse()
        ->and(MorningConnection::factory()->revoked()->create()->isUsable())->toBeFalse()
        ->and(MorningConnection::factory()->create(['status' => MorningConnection::STATUS_PLAN_PAUSED])->isUsable())->toBeFalse()
        ->and(MorningConnection::factory()->verified()->create()->isUsable())->toBeTrue();

    // A disconnected connection is soft-deleted so history survives, but it
    // must stop being usable the moment it is trashed.
    $trashed = MorningConnection::factory()->verified()->create();
    $trashed->delete();
    expect($trashed->isUsable())->toBeFalse();
});

it('retains connection history when soft deleted', function () {
    $connection = MorningConnection::factory()->verified()->create();
    $connection->delete();

    expect(MorningConnection::withTrashed()->find($connection->id))->not->toBeNull()
        ->and(MorningConnection::find($connection->id))->toBeNull();
});

it('restricts credential management to workspace admins', function () {
    $admin = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($admin);
    $connection = MorningConnection::factory()->create(['workspace_id' => $workspace->id]);

    expect($admin->can('manageCredentials', $connection))->toBeTrue();

    // A member of the same workspace who is not an admin.
    $member = User::factory()->create();
    $member->workspaces()->sync([$workspace->id => ['role' => 'user']], false);
    expect($member->can('manageCredentials', $connection->fresh()))->toBeFalse()
        ->and($member->can('view', $connection->fresh()))->toBeFalse();

    // Someone in a different workspace entirely.
    $outsider = User::factory()->create();
    $this->createUserWorkspace($outsider);
    expect($outsider->can('view', $connection->fresh()))->toBeFalse()
        ->and($outsider->can('delete', $connection->fresh()))->toBeFalse();
});

it('stores only a hash of the approval callback token', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    [$attempt, $state] = MorningPartnerConnectionAttempt::start(
        $workspace,
        $user,
        MorningConnection::ENVIRONMENT_SANDBOX,
        ' Owner@Example.COM ',
    );

    expect(strlen($state))->toBe(MorningPartnerConnectionAttempt::TOKEN_LENGTH)
        ->and($attempt->email)->toBe('owner@example.com')
        ->and($attempt->state_hash)->not->toBe($state)
        ->and($attempt->state_hash)->toBe(hash('sha256', $state));

    $raw = DB::table('morning_partner_connection_attempts')->where('id', $attempt->id)->first();
    expect($raw->state_hash)->not->toContain($state);
});

it('lets exactly one concurrent callback claim an approval request', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    [$attempt] = MorningPartnerConnectionAttempt::start(
        $workspace,
        $user,
        MorningConnection::ENVIRONMENT_SANDBOX,
        'owner@example.com',
    );

    // Two request handlers that both loaded the row before either wrote.
    $first = MorningPartnerConnectionAttempt::find($attempt->id);
    $second = MorningPartnerConnectionAttempt::find($attempt->id);

    expect($first->claim())->toBeTrue()
        ->and($second->claim())->toBeFalse();

    expect($attempt->fresh()->status)->toBe(MorningPartnerConnectionAttempt::STATUS_CONSUMED);
});

it('keeps an approval request open for Morning\'s three days plus a short grace', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    [$attempt] = MorningPartnerConnectionAttempt::start(
        $workspace,
        $user,
        MorningConnection::ENVIRONMENT_SANDBOX,
        'owner@example.com',
    );

    expect($attempt->expires_at->diffInHours($attempt->created_at, true))->toEqual(72.0);

    // Just past the advertised window: no longer shown as waiting, but an
    // approval clicked in the last minute still lands.
    $this->travel(72 * 60 + 30)->minutes();
    expect($attempt->fresh()->isPending())->toBeFalse()
        ->and($attempt->fresh()->displayStatus())->toBe(MorningPartnerConnectionAttempt::STATUS_EXPIRED)
        ->and($attempt->fresh()->isRedeemable())->toBeTrue();

    // Past the grace too: refused.
    $this->travel(31)->minutes();
    expect($attempt->fresh()->isRedeemable())->toBeFalse()
        ->and($attempt->fresh()->claim())->toBeFalse();
});
