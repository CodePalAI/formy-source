<?php

use App\Http\Resources\Morning\MorningConnectionResource;
use App\Jobs\Morning\DisconnectMorningPartnerUserJob;
use App\Jobs\Morning\VerifyMorningPartnerConnectionJob;
use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningPartnerConnectionAttempt;
use App\Models\Workspace;
use App\Notifications\Morning\MorningAccountConnectedNotification;
use App\Service\Observability\SentryUrlScrubber;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Notification;
use Illuminate\Testing\TestResponse;

/*
|--------------------------------------------------------------------------
| Morning's approval callback
|--------------------------------------------------------------------------
|
| A public URL that receives a live API key for a customer's business. These
| tests pin the order of trust: the token must name a real request, the
| signature over the raw bytes must check out, the body must be exactly the
| documented shape, and only then is anything stored — once, encrypted, for
| the email that was asked about.
|
*/

beforeEach(function () {
    morningPartnerConfigure();
    Cache::flush();
    Http::preventStrayRequests();
    Notification::fake();
    Bus::fake([VerifyMorningPartnerConnectionJob::class, DisconnectMorningPartnerUserJob::class]);
});

/**
 * @return array{0: Workspace, 1: MorningPartnerConnectionAttempt, 2: string}
 */
function morningCallbackRequest(object $test, string $environment = 'sandbox', string $email = 'owner@example.com'): array
{
    if (auth()->check()) {
        $user = $test->createEnterpriseUser();
        $test->actingAs($user);
    } else {
        $user = $test->actingAsEnterpriseUser();
    }
    $workspace = $test->createUserWorkspace($user);

    [$attempt, $token] = MorningPartnerConnectionAttempt::start($workspace, $user, $environment, $email);
    $attempt->forceFill(['request_sent_at' => now()])->save();

    return [$workspace, $attempt, $token];
}

function morningCallback(
    object $test,
    string $token,
    string $raw,
    ?string $signature = null,
    string $contentType = 'application/json',
): TestResponse {
    $server = ['CONTENT_TYPE' => $contentType, 'HTTP_ACCEPT' => 'application/json'];
    if ($signature !== null) {
        $server['HTTP_X_DATA_SIGNATURE'] = $signature;
    }

    return $test->call('POST', route('morning.partner.callback', $token), [], [], [], $server, $raw);
}

function morningSignedCallback(object $test, string $token, array $payload, string $environment = 'sandbox'): TestResponse
{
    $raw = json_encode($payload);

    return morningCallback($test, $token, $raw, morningPartnerSign($raw, $environment));
}

it('stores an approved key encrypted, with the Morning identity, and checks it on the queue', function () {
    [$workspace, $attempt, $token] = morningCallbackRequest($this);

    morningSignedCallback($this, $token, morningPartnerCallbackPayload(['email' => 'Owner@Example.com']))
        ->assertStatus(200)
        ->assertExactJson(['ok' => true]);

    $connection = MorningConnection::firstOrFail();
    expect($connection->workspace_id)->toBe($workspace->id)
        ->and($connection->auth_mode)->toBe(MorningConnection::AUTH_MODE_PARTNER)
        ->and($connection->environment)->toBe('sandbox')
        ->and($connection->status)->toBe(MorningConnection::STATUS_PENDING)
        ->and($connection->morning_user_id)->toBe('a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4')
        ->and($connection->morning_business_id)->toBe('business-123')
        ->and($connection->morning_email)->toBe('owner@example.com')
        ->and($connection->name)->toBe('owner@example.com')
        ->and($connection->api_key_id)->toBe('partner-key-id-1234')
        ->and($connection->api_key_secret)->toBe('partner-key-secret-value')
        ->and($connection->partner_attempt_id)->toBe($attempt->id);

    $raw = DB::table('morning_connections')->where('id', $connection->id)->first();
    expect($raw->api_key_secret)->not->toContain('partner-key-secret-value')
        ->and($raw->api_key_id)->not->toContain('partner-key-id-1234');

    expect($attempt->fresh()->status)->toBe(MorningPartnerConnectionAttempt::STATUS_CONSUMED)
        ->and($attempt->fresh()->morning_connection_id)->toBe($connection->id)
        ->and($attempt->fresh()->callback_count)->toBe(1);

    Bus::assertDispatched(VerifyMorningPartnerConnectionJob::class, fn ($job) => $job->connectionId === $connection->id);
    Notification::assertSentTo($workspace->owners()->get(), MorningAccountConnectedNotification::class);
});

it('verifies the signature over the raw bytes, not a re-serialization', function () {
    [, , $token] = morningCallbackRequest($this);
    $payload = morningPartnerCallbackPayload();

    // Same JSON value, different bytes.
    $signedBytes = json_encode($payload, JSON_PRETTY_PRINT);
    morningCallback($this, $token, json_encode($payload), morningPartnerSign($signedBytes))->assertStatus(401);

    expect(MorningConnection::count())->toBe(0);
});

it('compares the Base64 signature exactly, since Base64 is case-sensitive', function () {
    [, , $token] = morningCallbackRequest($this);
    $raw = json_encode(morningPartnerCallbackPayload());

    morningCallback($this, $token, $raw, strtolower(morningPartnerSign($raw)))->assertStatus(401);
    morningCallback($this, $token, $raw, ' '.morningPartnerSign($raw).' ')->assertStatus(200);
});

it('never accepts an unsigned callback', function () {
    [, $attempt, $token] = morningCallbackRequest($this);
    $logged = [];
    Log::listen(function ($message) use (&$logged) {
        $logged[] = [$message->level, $message->message, $message->context];
    });

    morningCallback($this, $token, json_encode(morningPartnerCallbackPayload()))->assertStatus(401);

    expect(MorningConnection::count())->toBe(0)
        ->and($attempt->fresh()->status)->toBe(MorningPartnerConnectionAttempt::STATUS_PENDING)
        ->and(collect($logged)->contains(fn ($entry) => $entry[0] === 'error'
            && $entry[1] === 'morning.partner.callback_signature_invalid'
            && $entry[2]['reason'] === 'signature_missing'))->toBeTrue();
});

it('keys the signature with the code exactly as delivered, not its decoded id:secret', function () {
    [, , $token] = morningCallbackRequest($this);
    $raw = json_encode(morningPartnerCallbackPayload());

    $decoded = base64_decode(morningPartnerCode('sandbox'));
    morningCallback($this, $token, $raw, base64_encode(hash_hmac('sha256', $raw, $decoded, true)))->assertStatus(401);
    morningCallback($this, $token, $raw, base64_encode(hash_hmac('sha256', $raw, explode(':', $decoded)[1], true)))->assertStatus(401);

    expect(MorningConnection::count())->toBe(0);
});

it('rejects a hex signature: the encoding is pinned to Base64', function () {
    [, , $token] = morningCallbackRequest($this);
    $raw = json_encode(morningPartnerCallbackPayload());

    morningCallback($this, $token, $raw, hash_hmac('sha256', $raw, morningPartnerCode('sandbox')))->assertStatus(401);
    expect(MorningConnection::count())->toBe(0);
});

it('answers 404 to a token that names no request', function () {
    $raw = json_encode(morningPartnerCallbackPayload());

    morningCallback($this, str_repeat('a', 48), $raw, morningPartnerSign($raw))->assertStatus(404);
    morningCallback($this, 'short', $raw, morningPartnerSign($raw))->assertStatus(404);
});

it('refuses a body that is not the documented shape', function (array $payload) {
    [, , $token] = morningCallbackRequest($this);

    morningSignedCallback($this, $token, $payload)->assertStatus(400);

    expect(MorningConnection::count())->toBe(0);
})->with([
    'no key' => [['id' => 'abc', 'email' => 'owner@example.com']],
    'no secret' => [['id' => 'abc', 'email' => 'owner@example.com', 'key' => ['id' => 'k']]],
    'not an email' => [['id' => 'abc', 'email' => 'nope', 'key' => ['id' => 'k', 'secret' => 's']]],
    'no user id' => [['email' => 'owner@example.com', 'key' => ['id' => 'k', 'secret' => 's']]],
    'a list' => [[['id' => 'abc']]],
]);

it('refuses another content type, an oversized body, and accepts JSON without a declared type', function () {
    [, , $token] = morningCallbackRequest($this);
    $raw = json_encode(morningPartnerCallbackPayload());

    morningCallback($this, $token, $raw, morningPartnerSign($raw), 'application/x-www-form-urlencoded')->assertStatus(415);

    $huge = json_encode(morningPartnerCallbackPayload(['padding' => str_repeat('x', 20000)]));
    morningCallback($this, $token, $huge, morningPartnerSign($huge))->assertStatus(413);

    morningCallback($this, $token, $raw, morningPartnerSign($raw), '')->assertStatus(200);
});

it('answers 503 when the environment has no partner code, so a retry can still land', function () {
    [, $attempt, $token] = morningCallbackRequest($this);
    config(['morning.partner.auth_codes.sandbox' => null]);

    $raw = json_encode(morningPartnerCallbackPayload());
    morningCallback($this, $token, $raw, morningPartnerSign($raw))->assertStatus(503);

    expect($attempt->fresh()->status)->toBe(MorningPartnerConnectionAttempt::STATUS_PENDING);

    morningPartnerConfigure();
    morningCallback($this, $token, $raw, morningPartnerSign($raw))->assertStatus(200);
    expect(MorningConnection::count())->toBe(1);
});

it('settles a repeated delivery as a replay', function () {
    [, $attempt, $token] = morningCallbackRequest($this);

    morningSignedCallback($this, $token, morningPartnerCallbackPayload())->assertStatus(200);
    morningSignedCallback($this, $token, morningPartnerCallbackPayload())->assertStatus(200);

    expect(MorningConnection::count())->toBe(1)
        ->and($attempt->fresh()->callback_count)->toBe(2);
    // Once to the admins and once to the Morning account itself — not again
    // for the replay.
    Notification::assertSentToTimes($attempt->user, MorningAccountConnectedNotification::class, 1);
    Notification::assertSentOnDemandTimes(MorningAccountConnectedNotification::class, 1);
});

it('keeps notification dedupe after the default cache is flushed', function () {
    [, $attempt, $token] = morningCallbackRequest($this);

    morningSignedCallback($this, $token, morningPartnerCallbackPayload())->assertStatus(200);
    Cache::flush();
    morningSignedCallback($this, $token, morningPartnerCallbackPayload())->assertStatus(200);

    Notification::assertSentToTimes($attempt->user, MorningAccountConnectedNotification::class, 1);
    Notification::assertSentOnDemandTimes(MorningAccountConnectedNotification::class, 1);
});

it('lets a retry re-queue a check that never got queued', function () {
    [, , $token] = morningCallbackRequest($this);

    morningSignedCallback($this, $token, morningPartnerCallbackPayload())->assertStatus(200);
    morningSignedCallback($this, $token, morningPartnerCallbackPayload())->assertStatus(200);

    // The connection is still pending (the fake bus ran nothing), so the
    // replay queued its check again rather than leaving it stuck.
    Bus::assertDispatchedTimes(VerifyMorningPartnerConnectionJob::class, 2);
});

it('refuses an approval from a different email than the one asked about', function () {
    [, $attempt, $token] = morningCallbackRequest($this);

    morningSignedCallback($this, $token, morningPartnerCallbackPayload(['email' => 'someone-else@example.com']))
        ->assertStatus(409);

    expect(MorningConnection::count())->toBe(0)
        ->and($attempt->fresh()->status)->toBe(MorningPartnerConnectionAttempt::STATUS_FAILED)
        ->and($attempt->fresh()->failure_reason)->toBe('email_mismatch');

    // And again on a retry, rather than reading it as a late approval.
    morningSignedCallback($this, $token, morningPartnerCallbackPayload(['email' => 'someone-else@example.com']))
        ->assertStatus(409);

    // The key Morning made for the account that approved is never stored, and
    // Morning is asked to remove that connection — for that account, never
    // for the one that was asked about. The job itself skips the removal if
    // that account is connected to Formy some other way.
    Bus::assertDispatched(
        DisconnectMorningPartnerUserJob::class,
        fn (DisconnectMorningPartnerUserJob $job) => $job->email === 'someone-else@example.com',
    );
    Bus::assertNotDispatched(
        DisconnectMorningPartnerUserJob::class,
        fn (DisconnectMorningPartnerUserJob $job) => $job->email === 'owner@example.com',
    );
});

it('lets any approval email complete the request while the owner is still waiting', function () {
    [$workspace, $cancelled, $cancelledToken] = morningCallbackRequest($this);
    $cancelled->markCancelled();

    [$waiting] = MorningPartnerConnectionAttempt::start($workspace, null, 'sandbox', 'owner@example.com');
    $waiting->forceFill(['request_sent_at' => now()])->save();

    morningSignedCallback($this, $cancelledToken, morningPartnerCallbackPayload())->assertStatus(200);

    $connection = MorningConnection::firstOrFail();
    expect($waiting->fresh()->status)->toBe(MorningPartnerConnectionAttempt::STATUS_CONSUMED)
        ->and($waiting->fresh()->morning_connection_id)->toBe($connection->id)
        ->and($cancelled->fresh()->status)->toBe(MorningPartnerConnectionAttempt::STATUS_CANCELLED);
});

it('drops the key of an approval nobody is waiting for and asks Morning to remove the connection', function () {
    [, $attempt, $token] = morningCallbackRequest($this);
    $attempt->markCancelled();

    morningSignedCallback($this, $token, morningPartnerCallbackPayload())->assertStatus(200);

    expect(MorningConnection::withTrashed()->count())->toBe(0);
    Bus::assertDispatched(DisconnectMorningPartnerUserJob::class, fn ($job) => $job->email === 'owner@example.com'
        && $job->environment === 'sandbox'
        && $job->morningUserId === 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4'
        && $job->connectionId === null);
});

it('drops an approval that arrives after the window and its grace', function () {
    [, , $token] = morningCallbackRequest($this);

    $this->travel(72 * 60 + 61)->minutes();
    morningSignedCallback($this, $token, morningPartnerCallbackPayload())->assertStatus(200);

    expect(MorningConnection::count())->toBe(0);
    Bus::assertDispatched(DisconnectMorningPartnerUserJob::class);
});

it('still lands an approval clicked in the last minute of the window', function () {
    [, , $token] = morningCallbackRequest($this);

    $this->travel(72 * 60 + 30)->minutes();
    morningSignedCallback($this, $token, morningPartnerCallbackPayload())->assertStatus(200);

    expect(MorningConnection::count())->toBe(1);
});

it('drops a second approval of an email that is already connected, without touching Morning', function () {
    [$workspace, $first, $firstToken] = morningCallbackRequest($this);
    [$second, $secondToken] = MorningPartnerConnectionAttempt::start($workspace, null, 'sandbox', 'owner@example.com');
    $second->forceFill(['request_sent_at' => now()])->save();

    morningSignedCallback($this, $firstToken, morningPartnerCallbackPayload())->assertStatus(200);
    expect($second->fresh()->status)->toBe(MorningPartnerConnectionAttempt::STATUS_SUPERSEDED);

    morningSignedCallback($this, $secondToken, morningPartnerCallbackPayload(['key' => ['id' => 'second-key', 'secret' => 'second-secret']]))
        ->assertStatus(200);

    expect(MorningConnection::count())->toBe(1);
    Bus::assertNotDispatched(DisconnectMorningPartnerUserJob::class);
});

it('keeps a second key from the same approval as its own connection, attached to nothing', function () {
    [$workspace, , $token] = morningCallbackRequest($this);

    morningSignedCallback($this, $token, morningPartnerCallbackPayload())->assertStatus(200);
    morningSignedCallback($this, $token, morningPartnerCallbackPayload([
        'bid' => 'business-456',
        'key' => ['id' => 'second-business-key', 'secret' => 'second-business-secret'],
    ]))->assertStatus(200);

    $connections = MorningConnection::orderBy('id')->get();
    expect($connections)->toHaveCount(2)
        ->and($connections[1]->api_key_id)->toBe('second-business-key')
        ->and($connections[1]->morning_email)->toBe('owner@example.com')
        ->and($connections[1]->isAdditionalKey())->toBeTrue()
        ->and($connections[0]->isAdditionalKey())->toBeFalse();

    $resource = (new MorningConnectionResource($connections[1]))->toArray(request());
    expect($resource['is_additional_key'])->toBeTrue();
});

it('drops a second key for the same Morning user and business as a duplicate approval', function () {
    [, , $token] = morningCallbackRequest($this);
    Log::spy();

    morningSignedCallback($this, $token, morningPartnerCallbackPayload())->assertStatus(200);
    morningSignedCallback($this, $token, morningPartnerCallbackPayload([
        'key' => ['id' => 'duplicate-business-key', 'secret' => 'duplicate-business-secret'],
    ]))->assertStatus(200);

    expect(MorningConnection::count())->toBe(1)
        ->and(MorningConnection::firstOrFail()->api_key_id)->toBe('partner-key-id-1234');

    Log::shouldHaveReceived('warning')->withArgs(
        fn (string $message, array $context) => $message === 'morning.partner.callback_late_discarded'
            && ($context['reason'] ?? null) === 'duplicate_business',
    );
});

it('keeps a different business id from the same approval as an additional connection', function () {
    [, , $token] = morningCallbackRequest($this);

    morningSignedCallback($this, $token, morningPartnerCallbackPayload())->assertStatus(200);
    morningSignedCallback($this, $token, morningPartnerCallbackPayload([
        'bid' => 987654,
        'key' => ['id' => 'second-business-key', 'secret' => 'second-business-secret'],
    ]))->assertStatus(200);

    $connections = MorningConnection::orderBy('id')->get();
    expect($connections)->toHaveCount(2)
        ->and($connections[1]->morning_business_id)->toBe('987654')
        ->and($connections[1]->isAdditionalKey())->toBeTrue();
});

it('keeps today’s additional-key behavior when the business id is absent', function () {
    [, , $token] = morningCallbackRequest($this);

    morningSignedCallback($this, $token, morningPartnerCallbackPayload(['bid' => null]))->assertStatus(200);
    morningSignedCallback($this, $token, morningPartnerCallbackPayload([
        'bid' => null,
        'key' => ['id' => 'second-key', 'secret' => 'second-secret'],
    ]))->assertStatus(200);

    expect(MorningConnection::count())->toBe(2);
});

it('replaces credentials in place when reconnecting the same Morning user and business', function () {
    [$workspace, $attempt, $token] = morningCallbackRequest($this);
    $old = MorningConnection::factory()->verified()->create([
        'workspace_id' => $workspace->id,
        'morning_user_id' => 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4',
        'morning_business_id' => 'business-123',
        'morning_email' => 'owner@example.com',
        'api_key_id' => 'old-key-id',
        'api_key_secret' => 'old-secret',
        'credential_version' => 4,
    ]);
    $attempt->forceFill(['reconnect_connection_id' => $old->id])->save();
    $tokenProvider = app(App\Service\Morning\MorningTokenProvider::class);
    Cache::put($tokenProvider->cacheKey($old), 'old-token', now()->addHour());

    morningSignedCallback($this, $token, morningPartnerCallbackPayload([
        'key' => ['id' => 'new-key-id', 'secret' => 'new-secret'],
    ]))->assertStatus(200);

    $fresh = $old->fresh();
    expect(MorningConnection::count())->toBe(1)
        ->and($attempt->fresh()->morning_connection_id)->toBe($old->id)
        ->and($fresh->api_key_id)->toBe('new-key-id')
        ->and($fresh->api_key_secret)->toBe('new-secret')
        ->and($fresh->credential_version)->toBe(5)
        ->and($fresh->status)->toBe(MorningConnection::STATUS_PENDING)
        ->and(Cache::has('morning:token:' . $old->id . ':4'))->toBeFalse();

    Bus::assertDispatched(VerifyMorningPartnerConnectionJob::class, fn ($job) => $job->connectionId === $old->id);
});

it('renews the workspace\'s connection in place when a fresh approval is for the same Morning user and business', function () {
    // Live sandbox test: after the owner deleted Formy's key inside Morning, a
    // new approval for the same account worked. It renews the existing card
    // (forms stay attached) instead of adding a second one.
    [$workspace, $attempt, $token] = morningCallbackRequest($this);
    $existing = MorningConnection::factory()->verified()->create([
        'workspace_id' => $workspace->id,
        'morning_user_id' => 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4',
        'morning_business_id' => 'business-123',
        'morning_email' => 'owner@example.com',
        'api_key_id' => 'deleted-key-id',
        'credential_version' => 2,
    ]);

    morningSignedCallback($this, $token, morningPartnerCallbackPayload([
        'key' => ['id' => 'fresh-key-id', 'secret' => 'fresh-secret'],
    ]))->assertStatus(200);

    expect(MorningConnection::count())->toBe(1)
        ->and($attempt->fresh()->morning_connection_id)->toBe($existing->id)
        ->and($existing->fresh()->api_key_id)->toBe('fresh-key-id')
        ->and($existing->fresh()->credential_version)->toBe(3);
});

it('accepts a signed approval whose business id is malformed, as if it had none', function () {
    [, , $token] = morningCallbackRequest($this);

    morningSignedCallback($this, $token, morningPartnerCallbackPayload(['bid' => ['not' => 'a string']]))
        ->assertStatus(200);

    expect(MorningConnection::count())->toBe(1)
        ->and(MorningConnection::firstOrFail()->morning_business_id)->toBeNull();
});

it('creates a new connection on reconnect when the business id differs', function () {
    [$workspace, $attempt, $token] = morningCallbackRequest($this);
    $old = MorningConnection::factory()->verified()->create([
        'workspace_id' => $workspace->id,
        'morning_user_id' => 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4',
        'morning_business_id' => 'old-business',
        'morning_email' => 'owner@example.com',
    ]);
    $attempt->forceFill(['reconnect_connection_id' => $old->id])->save();

    morningSignedCallback($this, $token, morningPartnerCallbackPayload([
        'bid' => 'new-business',
        'key' => ['id' => 'new-key-id', 'secret' => 'new-secret'],
    ]))->assertStatus(200);

    $connections = MorningConnection::orderBy('id')->get();
    expect($connections)->toHaveCount(2)
        ->and($attempt->fresh()->morning_connection_id)->not->toBe($old->id)
        ->and($connections[0]->api_key_id)->not->toBe('new-key-id')
        ->and($connections[1]->morning_business_id)->toBe('new-business');
});

it('refuses a different Morning user on a completed approval', function () {
    [, , $token] = morningCallbackRequest($this);

    morningSignedCallback($this, $token, morningPartnerCallbackPayload())->assertStatus(200);
    morningSignedCallback($this, $token, morningPartnerCallbackPayload([
        'id' => 'ffffffffffffffffffffffffffffffff',
        'key' => ['id' => 'other-key', 'secret' => 'other-secret'],
    ]))->assertStatus(409);

    expect(MorningConnection::count())->toBe(1);
});

it('completes an approval even if the workspace lost Morning in the meantime', function () {
    [, , $token] = morningCallbackRequest($this);
    config(['morning.enabled' => false]);

    morningSignedCallback($this, $token, morningPartnerCallbackPayload())->assertStatus(200);

    expect(MorningConnection::count())->toBe(1);
});

it('never writes the body, the key, the partner code or the token to a log', function () {
    $written = [];
    Log::listen(function ($message) use (&$written) {
        $written[] = $message->message . ' ' . json_encode($message->context);
    });

    [, , $token] = morningCallbackRequest($this);
    $raw = json_encode(morningPartnerCallbackPayload());

    morningCallback($this, $token, $raw, 'not-a-signature')->assertStatus(401);
    morningCallback($this, $token, $raw, morningPartnerSign($raw))->assertStatus(200);
    $stranger = json_encode(morningPartnerCallbackPayload(['id' => 'other', 'key' => ['id' => 'stranger-key', 'secret' => 'stranger-secret']]));
    morningCallback($this, $token, $stranger, morningPartnerSign($stranger))->assertStatus(409);

    $all = implode("\n", $written);
    expect($written)->not->toBeEmpty()
        ->and($all)->not->toContain('partner-key-secret-value')
        ->and($all)->not->toContain('partner-key-id-1234')
        ->and($all)->not->toContain('stranger-secret')
        ->and($all)->not->toContain(morningPartnerCode('sandbox'))
        ->and($all)->not->toContain($token)
        ->and($all)->not->toContain('owner@example.com');
});

it('keeps the callback token and body out of Sentry', function () {
    $token = str_repeat('Ab3', 16);
    $url = "https://formy.co.il/api/morning/partner/callback/{$token}";

    expect(SentryUrlScrubber::scrubUrl($url))->toBe('https://formy.co.il/api/morning/partner/callback/[redacted]');

    $event = Sentry\Event::createEvent();
    $event->setRequest(['url' => $url, 'method' => 'POST', 'data' => ['key' => ['secret' => 'partner-key-secret-value']]]);
    $scrubbed = SentryUrlScrubber::scrubEvent($event);

    expect(json_encode($scrubbed->getRequest()))->not->toContain('partner-key-secret-value')
        ->and(json_encode($scrubbed->getRequest()))->not->toContain($token);
});

// --- follow-ups and security emails ----------------------------------------

it('answers 503 when queueing the removal of a dropped key fails, so a retry queues it again', function () {
    [, $attempt, $token] = morningCallbackRequest($this);
    $attempt->markCancelled();

    $handler = Mockery::mock(App\Service\Morning\Partner\MorningPartnerCallbackHandler::class, [app(App\Service\Morning\Partner\MorningPartnerClient::class)])
        ->makePartial();
    $handler->shouldReceive('afterCommit')->andThrow(new RuntimeException('queue down'));
    app()->instance(App\Service\Morning\Partner\MorningPartnerCallbackHandler::class, $handler);

    morningSignedCallback($this, $token, morningPartnerCallbackPayload())->assertStatus(503);
    expect(MorningConnection::withTrashed()->count())->toBe(0);
});

it('tells the Morning account itself, with who asked, when it is not a workspace admin', function () {
    [$workspace, $attempt, $token] = morningCallbackRequest($this);

    morningSignedCallback($this, $token, morningPartnerCallbackPayload())->assertStatus(200);

    Notification::assertSentOnDemand(
        MorningAccountConnectedNotification::class,
        function (MorningAccountConnectedNotification $notification, array $channels, object $notifiable) use ($attempt, $workspace) {
            $mail = $notification->toMail($notifiable);
            // Markdown-escaped in the mail; compare the text a reader sees.
            $text = str_replace('\\', '', implode("\n", $mail->introLines));

            return $notifiable->routes['mail'] === 'owner@example.com'
                && $notification->toMorningAccount
                && str_contains($text, $workspace->name)
                && str_contains($text, (string) $attempt->user->email);
        },
    );
});

it('does not send the account owner a second email when they are a workspace admin', function () {
    [, $attempt, $token] = morningCallbackRequest($this);
    $owner = $attempt->user;

    // The admin approved with their own Formy address.
    $attempt->forceFill(['email' => strtolower($owner->email)])->save();
    morningSignedCallback($this, $token, morningPartnerCallbackPayload(['email' => $owner->email]))->assertStatus(200);

    Notification::assertSentToTimes($owner, MorningAccountConnectedNotification::class, 1);
    Notification::assertSentOnDemandTimes(MorningAccountConnectedNotification::class, 0);
});

it('keeps a security email that failed to queue unsent, so the retry sends it', function () {
    [, $attempt, $token] = morningCallbackRequest($this);
    morningSignedCallback($this, $token, morningPartnerCallbackPayload())->assertStatus(200);
    $connection = MorningConnection::firstOrFail();

    // Simulate the first send having failed after the dedupe key was taken.
    App\Service\Morning\Partner\MorningDurableCache::store()->forget('morning:partner:notified-connected:' . $connection->id);
    Notification::fake();

    morningSignedCallback($this, $token, morningPartnerCallbackPayload())->assertStatus(200);

    Notification::assertSentToTimes($attempt->user, MorningAccountConnectedNotification::class, 1);
});

it('records the field names of the key object too, never the values', function () {
    [, , $token] = morningCallbackRequest($this);
    Log::spy();

    morningSignedCallback($this, $token, morningPartnerCallbackPayload())->assertStatus(200);

    Log::shouldHaveReceived('info')->withArgs(function (string $message, array $context) {
        return $message === 'morning.partner.callback_accepted'
            && $context['fields'] === 'bid,email,id,key,key.creationDate,key.description,key.id,key.lastUpdateDate,key.name,key.secret';
    });
});

// --- review pass 1: keys arriving after the approval ------------------------

it('keeps another key only shortly after the approval, never long after', function () {
    [, $attempt, $token] = morningCallbackRequest($this);
    morningSignedCallback($this, $token, morningPartnerCallbackPayload())->assertStatus(200);

    $this->travel(App\Service\Morning\Partner\MorningPartnerCallbackHandler::ADDITIONAL_KEY_WINDOW_MINUTES + 5)->minutes();
    morningSignedCallback($this, $token, morningPartnerCallbackPayload(['key' => ['id' => 'second-key', 'secret' => 'second-secret']]))
        ->assertStatus(200);

    expect(MorningConnection::count())->toBe(1);
    // The user is connected, so nothing is removed at Morning.
    Bus::assertNotDispatched(DisconnectMorningPartnerUserJob::class);
});

it('does not bring back a connection the owner disconnected when a new key arrives for it', function () {
    [, $attempt, $token] = morningCallbackRequest($this);
    morningSignedCallback($this, $token, morningPartnerCallbackPayload())->assertStatus(200);
    $connection = MorningConnection::firstOrFail();
    $connection->forceFill(['status' => MorningConnection::STATUS_REVOKED])->save();
    $connection->delete();

    morningSignedCallback($this, $token, morningPartnerCallbackPayload(['key' => ['id' => 'second-key', 'secret' => 'second-secret']]))
        ->assertStatus(200);

    expect(MorningConnection::count())->toBe(0);
    Bus::assertDispatched(
        DisconnectMorningPartnerUserJob::class,
        fn (DisconnectMorningPartnerUserJob $job) => $job->email === 'owner@example.com',
    );
});

it('accepts a callback whose URL carries a query string', function () {
    // Pinned by the live sandbox test: Morning keeps a query string on the
    // callback URL, and the token in the path still decides.
    [, , $token] = morningCallbackRequest($this);

    $raw = json_encode(morningPartnerCallbackPayload());
    $this->call('POST', route('morning.partner.callback', $token) . '?source=morning', [], [], [], [
        'CONTENT_TYPE' => 'application/json',
        'HTTP_ACCEPT' => 'application/json',
        'HTTP_X_DATA_SIGNATURE' => morningPartnerSign($raw),
    ], $raw)->assertStatus(200);

    expect(MorningConnection::count())->toBe(1);
});
