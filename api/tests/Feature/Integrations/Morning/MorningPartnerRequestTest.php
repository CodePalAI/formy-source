<?php

use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningPartnerConnectionAttempt;
use App\Models\User;
use App\Mail\MorningEmailOwnershipCodeMail;
use App\Service\Morning\Partner\MorningEmailOwnership;
use Illuminate\Http\Client\Request as ClientRequest;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/*
|--------------------------------------------------------------------------
| Asking a Morning user to approve a connection
|--------------------------------------------------------------------------
|
| `POST /partners/users/connection {email, url}` makes Morning send the owner
| a real email and spends one unit of Formy's daily connection quota, shared
| by every customer. These tests pin who may ask, what Formy sends, and that
| every answer Morning documents turns into its own next step.
|
*/

beforeEach(function () {
    morningPartnerConfigure();
    Cache::flush();
    Http::preventStrayRequests();
});

function morningPartnerWorkspace(object $test, bool $staff = false, bool $proven = true): array
{
    // Logging in twice in one test is refused, so a second user is switched to
    // directly.
    if (auth()->check()) {
        $user = $test->createEnterpriseUser();
        $test->actingAs($user);
    } else {
        $user = $test->actingAsEnterpriseUser();
    }
    $workspace = $test->createUserWorkspace($user);

    if ($staff) {
        config(['opnform.admin_emails' => [$user->email]]);
    }

    // Most tests here are about what Morning answers, so the addresses they
    // use are already proven to be this requester's (the ownership tests at
    // the end start from nothing proven).
    if ($proven) {
        $addresses = ['owner@example.com', 'other@example.com', 'first@example.com', 'second@example.com',
            'third@example.com', 'sandbox@example.com', 'production@example.com', 'customer@example.com'];
        foreach (range(1, 15) as $i) {
            $addresses[] = "owner{$i}@example.com";
            $addresses[] = "test{$i}@example.com";
        }
        foreach ($addresses as $address) {
            app(MorningEmailOwnership::class)->remember($user, $workspace, $address);
        }
    }

    return [$user, $workspace];
}

function morningPartnerRequests(): array
{
    return collect(Http::recorded())
        ->map(fn ($pair) => $pair[0])
        ->filter(fn (ClientRequest $request) => str_contains($request->url(), '/partners/users/connection'))
        ->values()
        ->all();
}

it('offers a customer a calm request-help state until the customer switch flips', function () {
    [, $workspace] = morningPartnerWorkspace($this);

    $this->getJson(route('open.workspaces.morning-connections.connect', $workspace->id))
        ->assertSuccessful()
        ->assertJsonPath('data.mode', 'help')
        ->assertJsonPath('data.environments', [])
        ->assertJsonPath('data.staff', false);

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(403);

    expect(morningPartnerRequests())->toBeEmpty()
        ->and(MorningPartnerConnectionAttempt::count())->toBe(0);
});

it('lets staff connect the sandbox before any customer can, and sends Morning exactly the documented request', function () {
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    [$user, $workspace] = morningPartnerWorkspace($this, staff: true);

    $this->getJson(route('open.workspaces.morning-connections.connect', $workspace->id))
        ->assertSuccessful()
        ->assertJsonPath('data.mode', 'approval')
        ->assertJsonPath('data.environments', ['sandbox', 'production'])
        ->assertJsonPath('data.staff', true)
        ->assertJsonPath('data.default_email', $user->email);

    $response = $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => '  Owner@Example.COM ',
    ])->assertStatus(201)
        ->assertJsonPath('outcome', 'sent')
        ->assertJsonPath('data.status', 'pending')
        ->assertJsonPath('data.email', 'owner@example.com')
        ->assertJsonPath('data.environment', 'sandbox');

    $requests = morningPartnerRequests();
    expect($requests)->toHaveCount(1);

    /** @var ClientRequest $request */
    $request = $requests[0];
    $body = json_decode($request->body(), true);

    expect($request->method())->toBe('POST')
        ->and($request->url())->toBe('https://sandbox.d.greeninvoice.co.il/api/v1/partners/users/connection')
        // The code is already Base64 of id:secret and goes out verbatim.
        ->and($request->header('Authorization')[0])->toBe('Basic ' . morningPartnerCode('sandbox'))
        ->and(array_keys($body))->toEqualCanonicalizing(['email', 'url'])
        ->and($body['email'])->toBe('owner@example.com')
        ->and($body['url'])->toMatch('#^https://formy\.test/api/morning/partner/callback/[A-Za-z0-9]{48}$#');

    // The token in that URL is stored only as a hash.
    $token = substr($body['url'], -48);
    $attempt = MorningPartnerConnectionAttempt::findOrFail($response->json('data.id'));
    expect($attempt->state_hash)->toBe(hash('sha256', $token))
        ->and(json_encode($attempt->getAttributes()))->not->toContain($token)
        ->and($response->content())->not->toContain($token)
        ->and($attempt->expires_at->diffInHours($attempt->created_at, true))->toEqual(72.0)
        ->and($attempt->request_sent_at)->not->toBeNull();
});

it('lets a staff member reach production before the customer switch, but never a customer', function () {
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    [, $workspace] = morningPartnerWorkspace($this, staff: true);

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
        'environment' => 'production',
    ])->assertStatus(201);

    expect(morningPartnerRequests()[0]->url())->toBe('https://api.greeninvoice.co.il/api/v1/partners/users/connection')
        ->and(morningPartnerRequests()[0]->header('Authorization')[0])->toBe('Basic ' . morningPartnerCode('production'));
});

it('opens production to customers once the switch is on and the code exists', function () {
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    config(['morning.partner.customers_enabled' => true]);
    [, $workspace] = morningPartnerWorkspace($this);

    $this->getJson(route('open.workspaces.morning-connections.connect', $workspace->id))
        ->assertJsonPath('data.mode', 'approval')
        ->assertJsonPath('data.environments', ['production'])
        ->assertJsonPath('data.staff', false);

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(201)->assertJsonPath('data.environment', 'production');

    // Never the sandbox, whatever the client asks for.
    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'other@example.com',
        'environment' => 'sandbox',
    ])->assertStatus(403);
});

it('keeps customers in the help state when the switch is on but the production code is missing', function () {
    $logged = [];
    Log::listen(function ($message) use (&$logged) {
        $logged[] = [$message->level, $message->message, $message->context];
    });
    config([
        'morning.partner.customers_enabled' => true,
        'morning.partner.auth_codes.production' => null,
    ]);
    [, $workspace] = morningPartnerWorkspace($this);

    $this->getJson(route('open.workspaces.morning-connections.connect', $workspace->id))
        ->assertJsonPath('data.mode', 'help');

    expect(collect($logged)->contains(fn ($entry) => $entry[0] === 'error'
        && $entry[1] === 'morning.partner.misconfigured'
        && $entry[2]['reason'] === 'customers_enabled_without_production_code'))->toBeTrue();
});

it('lets a user id on the sandbox allowlist connect the sandbox', function () {
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    [$user, $workspace] = morningPartnerWorkspace($this);
    config(['morning.partner.sandbox_user_ids' => [$user->id]]);

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(201)->assertJsonPath('data.environment', 'sandbox');
});

it('turns every refusal Morning documents into its own outcome', function (int $status, ?int $code, string $outcome) {
    Http::fake(['*/partners/users/connection' => Http::response(
        $code === null ? ['message' => 'nope'] : ['errorCode' => $code, 'errorMessage' => 'טקסט ממורנינג'],
        $status,
    )]);
    [, $workspace] = morningPartnerWorkspace($this, staff: true);

    $response = $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(422)->assertJsonPath('outcome', $outcome);

    expect($response->json('message'))->toBeString()->not->toBe('');

    $attempt = MorningPartnerConnectionAttempt::latest('id')->first();
    expect($attempt->status)->toBe(MorningPartnerConnectionAttempt::STATUS_FAILED)
        ->and($attempt->failure_reason)->toBe($outcome)
        ->and($attempt->last_error_code)->toBe($code !== null ? (string) $code : $outcome);
})->with([
    'not a Morning user' => [400, 2003, 'not_a_morning_user'],
    'account not active yet' => [400, 2000, 'account_not_active'],
    'user blocked' => [400, 2001, 'user_blocked'],
    'cannot activate' => [400, 3008, 'cannot_activate'],
    'renew the subscription' => [400, 1006, 'subscription_renewal'],
    'debt on the account' => [400, 1015, 'account_debt'],
    'higher plan required' => [400, 1012, 'plan_too_low'],
    'no active business' => [400, 1003, 'no_active_business'],
    'bad email' => [400, 1102, 'invalid_email'],
    'bad email domain' => [400, 1120, 'invalid_email'],
    'daily quota' => [400, 3007, 'daily_quota'],
    'inactive partner account' => [403, null, 'partner_unavailable'],
    'rejected partner code' => [401, null, 'partner_misconfigured'],
    'rate limited' => [429, null, 'rate_limited'],
    'anything else' => [400, 9999, 'rejected'],
]);

it('says what Morning said when it refuses for a reason Formy does not know', function () {
    Http::fake(['*/partners/users/connection' => Http::response(['errorCode' => 9999, 'errorMessage' => 'סיבה שלא מופתה'], 400)]);
    [, $workspace] = morningPartnerWorkspace($this, staff: true);
    app()->setLocale('he');

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(422)
        ->assertJsonPath('outcome', 'rejected')
        ->assertJsonPath('message', 'מורנינג לא אישרה את הבקשה: סיבה שלא מופתה');
});

it('raises an error on the daily quota and stops asking Morning until tomorrow', function (?string $start) {
    // Whenever the suite runs: a new Israeli day can be more than the 24 hours an address stays
    // proven - a minute after midnight, and the night the clocks go back, which has 25 (October 25,
    // 2026: run at 00:53, "tomorrow" was 24 hours and 8 minutes away, and the address had to be proven
    // again, 202 instead of 201).
    if ($start !== null) {
        $this->travelTo(Carbon\CarbonImmutable::parse($start, 'Asia/Jerusalem'));
    }
    $logged = [];
    Log::listen(function ($message) use (&$logged) {
        $logged[] = [$message->level, $message->message];
    });
    Http::fake(['*/partners/users/connection' => Http::sequence()
        ->push(['errorCode' => 3007, 'errorMessage' => 'מכסת החיבורים היומית הסתיימה'], 400)
        ->push('', 200)]);
    [$user, $workspace] = morningPartnerWorkspace($this, staff: true);

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'first@example.com',
    ])->assertStatus(422)->assertJsonPath('outcome', 'daily_quota');

    expect($logged)->toContain(['error', 'morning.partner.quota_exhausted']);

    Cache::flush();

    // The next request does not spend another call that cannot succeed.
    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'second@example.com',
    ])->assertStatus(422)->assertJsonPath('outcome', 'daily_quota');
    expect(morningPartnerRequests())->toHaveCount(1);

    $this->travelTo(now('Asia/Jerusalem')->addDay()->startOfDay()->addMinute());
    // What tomorrow is about is the quota, not the proof: the address proven as it is that day.
    app(MorningEmailOwnership::class)->remember($user, $workspace, 'third@example.com');

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'third@example.com',
    ])->assertStatus(201);
    expect(morningPartnerRequests())->toHaveCount(2);
})->with([
    'as the suite runs' => [null],
    'at noon' => ['2026-10-20 12:00:00'],
    'a minute before midnight' => ['2026-10-20 23:59:30'],
    'just after midnight' => ['2026-10-20 00:00:30'],
    'the night the clocks go back (a 25-hour day)' => ['2026-10-25 00:30:00'],
    'the night the clocks go forward (a 23-hour day)' => ['2027-03-26 00:30:00'],
]);

it('keeps ownership codes and proofs after the default cache is flushed', function () {
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    Illuminate\Support\Facades\Mail::fake();
    [$user, $workspace] = morningPartnerWorkspace($this, staff: true, proven: false);
    $route = route('open.workspaces.morning-connections.approval-requests.store', $workspace->id);

    $this->postJson($route, ['email' => 'books@example.com'])->assertStatus(202);
    $code = null;
    Illuminate\Support\Facades\Mail::assertSent(MorningEmailOwnershipCodeMail::class, function ($mail) use (&$code) {
        $code = $mail->code;

        return true;
    });

    Cache::flush();

    $this->postJson($route, ['email' => 'books@example.com', 'email_code' => $code])
        ->assertStatus(201)
        ->assertJsonPath('outcome', 'sent');

    Cache::flush();

    expect(app(MorningEmailOwnership::class)->requiresProof($user, $workspace, 'books@example.com'))->toBeFalse();
});

it('only stops asking Morning on a real daily-quota answer', function () {
    Http::fake(['*/partners/users/connection' => Http::sequence()
        ->push(['message' => 'slow down'], 429)
        ->push('', 200)]);
    [, $workspace] = morningPartnerWorkspace($this, staff: true);

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'first@example.com',
    ])->assertStatus(422)->assertJsonPath('outcome', 'rate_limited');

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'second@example.com',
    ])->assertStatus(201);
});

it('brings back the earlier request when Morning says one is already waiting', function () {
    Http::fake(['*/partners/users/connection' => Http::sequence()
        ->push('', 200)
        ->push(['errorCode' => 1010, 'errorMessage' => 'קיימת כבר בקשה עם נתונים זהים'], 400)]);
    [, $workspace] = morningPartnerWorkspace($this, staff: true);

    $first = $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(201);
    $firstId = $first->json('data.id');

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.cancel', [$workspace->id, $firstId]))
        ->assertSuccessful()
        ->assertJsonPath('data.status', 'cancelled');

    $this->travel(2)->minutes();

    // The approval email of the first request is still in the inbox, and
    // Morning will not send another: that request becomes live again.
    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(200)
        ->assertJsonPath('outcome', 'already_pending')
        ->assertJsonPath('data.id', $firstId)
        ->assertJsonPath('data.status', 'pending');
});

it('answers a second click with the request it already sent', function () {
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    [, $workspace] = morningPartnerWorkspace($this, staff: true);

    $first = $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(201);

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(200)->assertJsonPath('data.id', $first->json('data.id'));

    expect(morningPartnerRequests())->toHaveCount(1);
});

it('waits while Morning is still removing the same email\'s previous connection', function () {
    [, $workspace] = morningPartnerWorkspace($this, staff: true);
    $previous = MorningConnection::factory()->verified()->create([
        'workspace_id' => $workspace->id,
        'morning_email' => 'owner@example.com',
        'provider_disconnect' => MorningConnection::PROVIDER_DISCONNECT_PENDING,
        'status' => MorningConnection::STATUS_REVOKED,
    ]);
    $previous->delete();

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(422)->assertJsonPath('outcome', 'disconnect_in_progress');

    expect(morningPartnerRequests())->toBeEmpty();
});

it('does not ask Morning again for an account this workspace already holds a working key for', function () {
    // Live sandbox test: Morning emails an approval link for a second request
    // but the link does not work while a key is active.
    [, $workspace] = morningPartnerWorkspace($this, staff: true);
    $connection = MorningConnection::factory()->verified()->create([
        'workspace_id' => $workspace->id,
        'morning_email' => 'owner@example.com',
    ]);
    Http::fake(['*/oauth/token' => Http::response(morningTokenBody())]);
    app()->setLocale('he');

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(422)
        ->assertJsonPath('outcome', 'already_connected_here')
        ->assertJsonPath('message', trans('messages.morning.partner.outcomes.already_connected_here'));

    expect(morningPartnerRequests())->toBeEmpty()
        ->and(MorningPartnerConnectionAttempt::count())->toBe(0)
        ->and($connection->fresh()->status)->toBe(MorningConnection::STATUS_VERIFIED);
});

it('says the account is connected elsewhere when another workspace holds its working key', function () {
    [, $other] = morningPartnerWorkspace($this, staff: true);
    MorningConnection::factory()->verified()->create([
        'workspace_id' => $other->id,
        'morning_email' => 'owner@example.com',
    ]);
    [, $workspace] = morningPartnerWorkspace($this, staff: true);
    Http::fake(['*/oauth/token' => Http::response(morningTokenBody())]);

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(422)->assertJsonPath('outcome', 'already_connected_elsewhere');

    expect(morningPartnerRequests())->toBeEmpty();
});

it('asks again once the key the workspace holds was deleted inside Morning, and marks it cancelled', function () {
    [, $workspace] = morningPartnerWorkspace($this, staff: true);
    $deleted = MorningConnection::factory()->verified()->create([
        'workspace_id' => $workspace->id,
        'morning_email' => 'owner@example.com',
    ]);
    Http::fake([
        '*/oauth/token' => Http::response(['error' => 'invalid_client'], 401),
        '*/partners/users/connection' => Http::response('', 200),
    ]);

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(201)->assertJsonPath('outcome', 'sent');

    expect(morningPartnerRequests())->toHaveCount(1)
        ->and($deleted->fresh()->status)->toBe(MorningConnection::STATUS_INVALID)
        ->and($deleted->fresh()->last_error_code)->toBe('partner_cancelled');
});

it('still asks when Morning cannot say whether the existing key works', function () {
    [, $workspace] = morningPartnerWorkspace($this, staff: true);
    MorningConnection::factory()->verified()->create([
        'workspace_id' => $workspace->id,
        'morning_email' => 'owner@example.com',
    ]);
    Http::fake([
        '*/oauth/token' => Http::response(['message' => 'down'], 503),
        '*/partners/users/connection' => Http::response('', 200),
    ]);

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(201)->assertJsonPath('outcome', 'sent');

    expect(morningPartnerRequests())->toHaveCount(1);
});

it('refuses to send a callback URL Morning could not reach securely', function () {
    config(['morning.partner.callback_base_url' => 'http://formy.test/api']);
    [, $workspace] = morningPartnerWorkspace($this, staff: true);

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
        'environment' => 'production',
    ])->assertStatus(422)->assertJsonPath('outcome', 'partner_misconfigured');

    expect(morningPartnerRequests())->toBeEmpty();
});

it('keeps asking for approval admin-only', function () {
    [, $workspace] = morningPartnerWorkspace($this, staff: true);

    $member = User::factory()->create();
    $member->workspaces()->sync([$workspace->id => ['role' => 'user']], false);
    $this->actingAs($member);

    $this->getJson(route('open.workspaces.morning-connections.connect', $workspace->id))
        ->assertSuccessful()
        ->assertJsonPath('data.mode', 'admin_required')
        ->assertJsonMissingPath('data.default_email');

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(403);
});

it('keeps asking for approval behind the Morning availability gate', function () {
    [, $workspace] = morningPartnerWorkspace($this, staff: true);
    config(['morning.enabled' => false]);

    $this->getJson(route('open.workspaces.morning-connections.connect', $workspace->id))
        ->assertJsonPath('data.mode', 'unavailable');

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(404);

    $user = $this->createUserOnTier('lite');
    $this->actingAs($user);
    $lite = $this->createUserWorkspace($user);
    config(['morning.enabled' => true, 'opnform.admin_emails' => [$user->email]]);

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $lite->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(403)->assertJsonPath('code', 'morning_integration');
});

it('lets a customer make ten requests an hour and staff enough for the live test', function () {
    $this->withMiddleware(Illuminate\Routing\Middleware\ThrottleRequests::class);
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    config(['morning.partner.customers_enabled' => true]);
    [, $workspace] = morningPartnerWorkspace($this);

    foreach (range(1, 10) as $i) {
        $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
            'email' => "owner{$i}@example.com",
        ])->assertStatus(201);
    }
    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner11@example.com',
    ])->assertStatus(429);

    [, $staffWorkspace] = morningPartnerWorkspace($this, staff: true);
    foreach (range(1, 15) as $i) {
        $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $staffWorkspace->id), [
            'email' => "test{$i}@example.com",
        ])->assertStatus(201);
    }
});

it('keeps an approval request private to its workspace', function () {
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    [, $workspace] = morningPartnerWorkspace($this, staff: true);
    $attemptId = $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->json('data.id');

    [, $other] = morningPartnerWorkspace($this, staff: true);

    $this->getJson(route('open.workspaces.morning-connections.approval-requests.show', [$other->id, $attemptId]))
        ->assertStatus(404);
    $this->postJson(route('open.workspaces.morning-connections.approval-requests.cancel', [$other->id, $attemptId]))
        ->assertStatus(404);

    expect(MorningPartnerConnectionAttempt::find($attemptId)->status)->toBe('pending');
});

it('lets an owner cancel even after Morning stops being available', function () {
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    [, $workspace] = morningPartnerWorkspace($this, staff: true);
    $attemptId = $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->json('data.id');

    config(['morning.enabled' => false]);

    $this->getJson(route('open.workspaces.morning-connections.approval-requests.show', [$workspace->id, $attemptId]))
        ->assertSuccessful()
        ->assertJsonPath('data.status', 'pending');

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.cancel', [$workspace->id, $attemptId]))
        ->assertSuccessful()
        ->assertJsonPath('data.status', 'cancelled');
});

it('refuses to ask Morning, or to ask again, for an account that never verified its email', function () {
    // FORMY-SEC-1c: whoever registered someone else's address could attach
    // their own Morning account, which would then issue that owner's documents.
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    config(['morning.partner.customers_enabled' => true]);
    [$user, $workspace] = morningPartnerWorkspace($this);
    $firstId = $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(201)->json('data.id');
    $user->forceFill(['email_verified_at' => null])->save();
    $this->actingAs($user->fresh());
    $this->travel(11)->minutes();

    $refused = fn ($response) => $response->assertForbidden()
        ->assertJsonPath('type', 'email_verification_required')
        ->assertJsonPath('code', 'connect_morning')
        ->assertJsonPath('feature', 'morning')
        ->assertJsonPath('message', trans('messages.email_verification.connect_morning'));
    $refused($this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'other@example.com',
    ]));
    $refused($this->postJson(route('open.workspaces.morning-connections.approval-requests.resend', [$workspace->id, $firstId])));

    expect(morningPartnerRequests())->toHaveCount(1)
        ->and(MorningPartnerConnectionAttempt::count())->toBe(1);
});

it('resends as a new request and keeps the first one valid', function () {
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    [, $workspace] = morningPartnerWorkspace($this, staff: true);
    $firstId = $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->json('data.id');

    $this->travel(11)->minutes();

    $secondId = $this->postJson(route('open.workspaces.morning-connections.approval-requests.resend', [$workspace->id, $firstId]))
        ->assertStatus(201)
        ->json('data.id');

    expect($secondId)->not->toBe($firstId)
        ->and(MorningPartnerConnectionAttempt::find($firstId)->status)->toBe('pending')
        ->and(MorningPartnerConnectionAttempt::find($secondId)->email)->toBe('owner@example.com')
        ->and(morningPartnerRequests())->toHaveCount(2);
});

it('answers "send again" within ten minutes with the email already sent, without asking Morning', function () {
    // The day's count is keyed by Israel's calendar day: pin the clock to
    // midday, or a run between 23:51 and midnight crosses into the next day.
    $this->travelTo(now('Asia/Jerusalem')->setTime(12, 0));
    // Every request spends one of the day's partner requests at Morning,
    // shared by every customer, and Morning emails the owner a second,
    // identical approval request (live sandbox test).
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    [, $workspace] = morningPartnerWorkspace($this, staff: true);
    $firstId = $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->json('data.id');

    $this->travel(9)->minutes();

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.resend', [$workspace->id, $firstId]))
        ->assertStatus(200)
        ->assertJsonPath('outcome', 'sent')
        ->assertJsonPath('data.id', $firstId);
    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(200)->assertJsonPath('data.id', $firstId);

    expect(morningPartnerRequests())->toHaveCount(1)
        ->and(app(App\Service\Morning\Partner\MorningPartnerQuota::class)->sentToday('sandbox'))->toBe(1);
});

it('still asks Morning for a reconnect right after a new request to the same address', function () {
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    [, $workspace] = morningPartnerWorkspace($this, staff: true);
    $previous = MorningConnection::factory()->create([
        'workspace_id' => $workspace->id,
        'morning_email' => 'owner@example.com',
        'status' => MorningConnection::STATUS_INVALID,
        'last_error_code' => 'partner_cancelled',
    ]);
    $firstId = $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->json('data.id');

    $reconnect = $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
        'reconnect_connection_id' => $previous->id,
    ])->assertStatus(201);

    expect($reconnect->json('data.id'))->not->toBe($firstId)
        ->and($reconnect->json('data.reconnect_connection_id'))->toBe($previous->id)
        ->and(morningPartnerRequests())->toHaveCount(2);
});

it('counts the day\'s requests and warns once, in Sentry, at two thirds of Morning\'s quota', function () {
    // The day's count is keyed by Israel's calendar day: pin the clock to
    // midday, or a run between 23:51 and midnight crosses into the next day.
    $this->travelTo(now('Asia/Jerusalem')->setTime(12, 0));
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    config(['morning.partner.daily_quota.sandbox' => 3]);
    $transport = new class () implements Sentry\Transport\TransportInterface {
        /** @var list<Sentry\Event> */
        public array $events = [];

        public function send(Sentry\Event $event): Sentry\Transport\Result
        {
            $this->events[] = $event;

            return new Sentry\Transport\Result(Sentry\Transport\ResultStatus::success());
        }

        public function close(?int $timeout = null): Sentry\Transport\Result
        {
            return new Sentry\Transport\Result(Sentry\Transport\ResultStatus::success());
        }
    };
    $originalHub = Sentry\SentrySdk::getCurrentHub();
    Sentry\SentrySdk::setCurrentHub(new Sentry\State\Hub(
        Sentry\ClientBuilder::create(['dsn' => 'https://public@example.test/1'])->setTransport($transport)->getClient(),
    ));
    $logged = [];
    Log::listen(function ($message) use (&$logged) {
        $logged[] = [$message->level, $message->message];
    });

    try {
        [, $workspace] = morningPartnerWorkspace($this, staff: true);
        foreach (['owner1@example.com', 'owner2@example.com', 'owner3@example.com'] as $address) {
            $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
                'email' => $address,
            ])->assertStatus(201);
        }
    } finally {
        Sentry\SentrySdk::setCurrentHub($originalHub);
    }

    // Two of three is the warning level; the third request does not warn again.
    expect($transport->events)->toHaveCount(1)
        ->and((string) $transport->events[0]->getLevel())->toBe('warning')
        ->and($transport->events[0]->getMessage())->toContain('2 of 3')
        ->and($transport->events[0]->getMessage())->not->toContain('@')
        ->and(collect($logged)->where(1, 'morning.partner.quota_nearing')->count())->toBe(1)
        ->and(app(App\Service\Morning\Partner\MorningPartnerQuota::class)->sentToday('sandbox'))->toBe(3);

    // A new day in Israel starts the count again.
    $this->travelTo(now('Asia/Jerusalem')->addDay()->startOfDay()->addMinute());
    expect(app(App\Service\Morning\Partner\MorningPartnerQuota::class)->sentToday('sandbox'))->toBe(0);
});

it('shows a request that is still waiting when the screen reloads', function () {
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    [, $workspace] = morningPartnerWorkspace($this, staff: true);
    $attemptId = $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->json('data.id');

    $this->getJson(route('open.workspaces.morning-connections.connect', $workspace->id))
        ->assertJsonPath('data.attempt.id', $attemptId)
        ->assertJsonPath('data.attempt.status', 'pending');

    // Past the window it says so, rather than pretending to wait.
    $this->travel(73)->hours();
    $this->getJson(route('open.workspaces.morning-connections.connect', $workspace->id))
        ->assertJsonPath('data.attempt.status', 'expired');
});

it('keeps a request Morning never answered waiting, and says it may not have been sent', function (Closure $answer) {
    Http::fake(['*/partners/users/connection' => $answer]);
    [, $workspace] = morningPartnerWorkspace($this, staff: true);

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(202)
        ->assertJsonPath('outcome', 'morning_unavailable')
        ->assertJsonPath('data.status', 'pending')
        ->assertJsonPath('data.delivery_uncertain', true);

    $attempt = MorningPartnerConnectionAttempt::latest('id')->first();
    expect($attempt->status)->toBe(MorningPartnerConnectionAttempt::STATUS_PENDING)
        ->and($attempt->request_sent_at)->not->toBeNull()
        ->and($attempt->last_error_code)->toBe('morning_unavailable');
})->with([
    'a server error' => [fn () => fn () => Http::response('', 503)],
    'no answer at all' => [fn () => fn () => throw new Illuminate\Http\Client\ConnectionException('timed out')],
]);

it('asks Morning again within a minute when it never answered the first time', function () {
    Http::fakeSequence('*/partners/users/connection')->push('', 503)->push('', 200);
    [, $workspace] = morningPartnerWorkspace($this, staff: true);
    $route = route('open.workspaces.morning-connections.approval-requests.store', $workspace->id);

    $this->postJson($route, ['email' => 'owner@example.com'])->assertStatus(202);
    $this->postJson($route, ['email' => 'owner@example.com'])->assertStatus(201);

    expect(morningPartnerRequests())->toHaveCount(2);
});

it('learns that an unanswered request did go out when Morning calls the next one a duplicate', function () {
    Http::fakeSequence('*/partners/users/connection')
        ->push('', 503)
        ->push(['errorCode' => 1010, 'errorMessage' => 'בקשה זהה כבר קיימת'], 400);
    [, $workspace] = morningPartnerWorkspace($this, staff: true);
    $route = route('open.workspaces.morning-connections.approval-requests.store', $workspace->id);

    $first = $this->postJson($route, ['email' => 'owner@example.com'])->assertStatus(202)->json('data.id');
    $this->travel(2)->minutes();

    $this->postJson($route, ['email' => 'owner@example.com'])
        ->assertStatus(200)
        ->assertJsonPath('outcome', 'already_pending')
        ->assertJsonPath('data.id', $first)
        ->assertJsonPath('data.delivery_uncertain', false);
});

it('warns instead of pointing at the inbox when the waiting request belongs to another workspace', function () {
    Http::fake(['*/partners/users/connection' => Http::response(['errorCode' => 1010, 'errorMessage' => 'כפול'], 400)]);
    [$other, $otherWorkspace] = morningPartnerWorkspace($this);
    [$theirs] = MorningPartnerConnectionAttempt::start($otherWorkspace, $other, 'sandbox', 'owner@example.com');
    $theirs->forceFill(['request_sent_at' => now()])->save();

    [, $workspace] = morningPartnerWorkspace($this, staff: true);
    Log::spy();

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(422)->assertJsonPath('outcome', 'requested_elsewhere');

    Log::shouldHaveReceived('warning')->withArgs(
        fn (string $message) => $message === 'morning.partner.requested_elsewhere',
    );
});

it('says nothing about an inbox when Morning reports a duplicate nobody here is waiting on', function () {
    Http::fake(['*/partners/users/connection' => Http::response(['errorCode' => 1010, 'errorMessage' => 'כפול'], 400)]);
    [, $workspace] = morningPartnerWorkspace($this, staff: true);

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(422)
        ->assertJsonPath('outcome', 'already_pending')
        ->assertJsonPath('data', null);
});

it('stops holding new requests back an hour after a removal at Morning stalled', function () {
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    [, $workspace] = morningPartnerWorkspace($this, staff: true);
    $stalled = MorningConnection::factory()->create([
        'workspace_id' => $workspace->id,
        'morning_email' => 'owner@example.com',
        'status' => MorningConnection::STATUS_REVOKED,
        'provider_disconnect' => MorningConnection::PROVIDER_DISCONNECT_PENDING,
    ]);
    $route = route('open.workspaces.morning-connections.approval-requests.store', $workspace->id);

    $this->postJson($route, ['email' => 'owner@example.com'])->assertStatus(422)->assertJsonPath('outcome', 'disconnect_in_progress');

    MorningConnection::withTrashed()->whereKey($stalled->id)->update(['updated_at' => now()->subMinutes(61)]);
    $this->postJson($route, ['email' => 'owner@example.com'])->assertStatus(201);
});

it('never turns a request back into a failure once its approval landed', function () {
    [, $workspace] = morningPartnerWorkspace($this, staff: true);
    Http::fake(['*/partners/users/connection' => function () {
        // The approval arrives while Morning's answer to the request is
        // still on its way back.
        MorningPartnerConnectionAttempt::latest('id')->first()->claim();

        return Http::response(['errorCode' => 2003, 'errorMessage' => 'לא קיים'], 400);
    }]);

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ]);

    expect(MorningPartnerConnectionAttempt::latest('id')->first()->status)->toBe(MorningPartnerConnectionAttempt::STATUS_CONSUMED);
});

it('cancels every request still waiting for the same email, and owns up when the approval won', function () {
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    [$user, $workspace] = morningPartnerWorkspace($this, staff: true);
    [$older] = MorningPartnerConnectionAttempt::start($workspace, $user, 'sandbox', 'owner@example.com');
    $older->forceFill(['request_sent_at' => now()])->save();
    [$newer] = MorningPartnerConnectionAttempt::start($workspace, $user, 'sandbox', 'owner@example.com');
    $newer->forceFill(['request_sent_at' => now()])->save();

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.cancel', [$workspace->id, $newer->id]))
        ->assertOk()
        ->assertJsonPath('data.status', 'cancelled');

    expect($older->fresh()->status)->toBe(MorningPartnerConnectionAttempt::STATUS_CANCELLED);

    [$won] = MorningPartnerConnectionAttempt::start($workspace, $user, 'sandbox', 'owner@example.com');
    $won->forceFill(['request_sent_at' => now()])->save();
    $won->claim();
    app()->setLocale('he');

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.cancel', [$workspace->id, $won->id]))
        ->assertOk()
        ->assertJsonPath('data.status', 'consumed')
        ->assertJsonPath('message', trans('messages.morning.partner.cancel_too_late'));
});

it('asks Morning straight away for the requester\'s own verified login email', function () {
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    Illuminate\Support\Facades\Mail::fake();
    [$user, $workspace] = morningPartnerWorkspace($this, staff: true, proven: false);
    $user->forceFill(['email_verified_at' => now()])->save();
    $this->actingAs($user->fresh());

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => strtoupper($user->email),
    ])->assertStatus(201)->assertJsonPath('outcome', 'sent');

    expect(morningPartnerRequests())->toHaveCount(1);
    Illuminate\Support\Facades\Mail::assertNothingSent();
});

it('asks an unverified login to verify its email before any code or request goes out', function () {
    // FORMY-SEC-1c: the email verification gate runs before the ownership
    // proof, so an unverified login is sent to verify its email rather than
    // offered a code that would let it attach a Morning account.
    Http::fake();
    Illuminate\Support\Facades\Mail::fake();
    [$user, $workspace] = morningPartnerWorkspace($this, staff: true, proven: false);
    $user->forceFill(['email_verified_at' => null])->save();
    // An unverified address no longer makes anyone staff (see
    // StaffRoleVerificationTest), so this requester is staff by user id.
    config(['morning.partner.sandbox_user_ids' => [$user->id]]);
    // The session still holds the user as it was at login.
    $this->actingAs($user->fresh());

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => $user->email,
    ])->assertForbidden()->assertJsonPath('code', 'connect_morning');

    expect(morningPartnerRequests())->toBeEmpty()
        ->and(MorningPartnerConnectionAttempt::count())->toBe(0);
    Illuminate\Support\Facades\Mail::assertNothingSent();
});

it('proves any other address with a code before Morning hears about it', function () {
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    Illuminate\Support\Facades\Mail::fake();
    [, $workspace] = morningPartnerWorkspace($this, staff: true, proven: false);
    $route = route('open.workspaces.morning-connections.approval-requests.store', $workspace->id);

    $this->postJson($route, ['email' => 'Books@Example.com'])
        ->assertStatus(202)
        ->assertJsonPath('outcome', 'email_code_sent')
        ->assertJsonPath('email', 'books@example.com')
        ->assertJsonPath('data', null);

    expect(morningPartnerRequests())->toBeEmpty()
        ->and(MorningPartnerConnectionAttempt::count())->toBe(0);

    $code = null;
    Illuminate\Support\Facades\Mail::assertSent(MorningEmailOwnershipCodeMail::class, function ($mail) use (&$code) {
        $code = $mail->code;

        return $mail->hasTo('books@example.com') && preg_match('/^\d{6}$/', $mail->code) === 1;
    });

    $this->postJson($route, ['email' => 'books@example.com', 'email_code' => $code])
        ->assertStatus(201)
        ->assertJsonPath('outcome', 'sent');

    expect(morningPartnerRequests())->toHaveCount(1);
});

it('refuses a wrong code, counts down, and never calls Morning', function () {
    Http::fake();
    Illuminate\Support\Facades\Mail::fake();
    [, $workspace] = morningPartnerWorkspace($this, staff: true, proven: false);
    $route = route('open.workspaces.morning-connections.approval-requests.store', $workspace->id);
    $this->postJson($route, ['email' => 'books@example.com'])->assertStatus(202);

    $this->postJson($route, ['email' => 'books@example.com', 'email_code' => '000000x'])
        ->assertStatus(422)
        ->assertJsonPath('outcome', 'email_code_invalid')
        ->assertJsonPath('attempts_left', 4);

    expect(morningPartnerRequests())->toBeEmpty();
});

it('locks a code after five wrong guesses, even against the right one', function () {
    Http::fake();
    Illuminate\Support\Facades\Mail::fake();
    [, $workspace] = morningPartnerWorkspace($this, staff: true, proven: false);
    $route = route('open.workspaces.morning-connections.approval-requests.store', $workspace->id);
    $this->postJson($route, ['email' => 'books@example.com'])->assertStatus(202);
    $code = null;
    Illuminate\Support\Facades\Mail::assertSent(MorningEmailOwnershipCodeMail::class, function ($mail) use (&$code) {
        $code = $mail->code;

        return true;
    });
    $wrong = $code === '111111' ? '222222' : '111111';

    foreach (range(1, 5) as $ignored) {
        $this->postJson($route, ['email' => 'books@example.com', 'email_code' => $wrong])->assertStatus(422);
    }

    $this->postJson($route, ['email' => 'books@example.com', 'email_code' => $code])
        ->assertStatus(422)
        ->assertJsonPath('outcome', 'email_code_locked');
    expect(morningPartnerRequests())->toBeEmpty();
});

it('refuses an expired code and a code already used', function () {
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    Illuminate\Support\Facades\Mail::fake();
    [$user, $workspace] = morningPartnerWorkspace($this, staff: true, proven: false);
    $route = route('open.workspaces.morning-connections.approval-requests.store', $workspace->id);
    $codes = [];
    $capture = function () use (&$codes) {
        Illuminate\Support\Facades\Mail::assertSent(MorningEmailOwnershipCodeMail::class, function ($mail) use (&$codes) {
            $codes[] = $mail->code;

            return true;
        });
    };

    $this->postJson($route, ['email' => 'books@example.com'])->assertStatus(202);
    $capture();
    $this->travel(11)->minutes();
    $this->postJson($route, ['email' => 'books@example.com', 'email_code' => end($codes)])
        ->assertStatus(422)
        ->assertJsonPath('outcome', 'email_code_expired');

    $this->postJson($route, ['email' => 'books@example.com'])->assertStatus(202);
    $codes = [];
    $capture();
    $fresh = end($codes);
    $this->postJson($route, ['email' => 'books@example.com', 'email_code' => $fresh])->assertStatus(201);

    // The address is proven for a while, so the same code is never asked
    // for again — and once that proof is gone, the old code does not work.
    App\Service\Morning\Partner\MorningDurableCache::store()->forget('morning:email-proof:proven:' . $workspace->id . ':' . $user->id . ':' . hash('sha256', 'books@example.com'));
    $this->travel(2)->minutes();
    $this->postJson($route, ['email' => 'books@example.com', 'email_code' => $fresh])
        ->assertStatus(422)
        ->assertJsonPath('outcome', 'email_code_expired');
    expect(morningPartnerRequests())->toHaveCount(1);
});

it('limits code sends per requester, and per address across every Formy account', function () {
    Http::fake();
    Illuminate\Support\Facades\Mail::fake();
    config(['morning.partner.email_proof.resend_cooldown_seconds' => 0]);
    [, $workspace] = morningPartnerWorkspace($this, staff: true, proven: false);
    $route = route('open.workspaces.morning-connections.approval-requests.store', $workspace->id);

    foreach (range(1, 4) as $ignored) {
        $this->postJson($route, ['email' => 'victim@example.com'])->assertStatus(202);
    }
    $this->postJson($route, ['email' => 'victim@example.com'])
        ->assertStatus(429)
        ->assertJsonPath('outcome', 'email_code_throttled');

    // Another requester, another workspace: the same address is still capped.
    [, $other] = morningPartnerWorkspace($this, staff: true, proven: false);
    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $other->id), ['email' => 'victim@example.com'])
        ->assertStatus(429)
        ->assertJsonPath('outcome', 'email_code_throttled');

    Illuminate\Support\Facades\Mail::assertSentCount(4);
    expect(morningPartnerRequests())->toBeEmpty();
});

it('answers a second click within the cooldown without sending another code', function () {
    Http::fake();
    Illuminate\Support\Facades\Mail::fake();
    [, $workspace] = morningPartnerWorkspace($this, staff: true, proven: false);
    $route = route('open.workspaces.morning-connections.approval-requests.store', $workspace->id);

    $this->postJson($route, ['email' => 'books@example.com'])->assertStatus(202);
    $this->postJson($route, ['email' => 'books@example.com'])
        ->assertStatus(429)
        ->assertJsonPath('outcome', 'email_code_cooldown');

    Illuminate\Support\Facades\Mail::assertSentCount(1);
});

it('says nothing about another workspace waiting on an address until it is proven', function () {
    Http::fake(['*/partners/users/connection' => Http::response(['errorCode' => 1010, 'errorMessage' => 'כפול'], 400)]);
    Illuminate\Support\Facades\Mail::fake();
    [$other, $otherWorkspace] = morningPartnerWorkspace($this);
    [$theirs] = MorningPartnerConnectionAttempt::start($otherWorkspace, $other, 'sandbox', 'victim@example.com');
    $theirs->forceFill(['request_sent_at' => now()])->save();

    [, $workspace] = morningPartnerWorkspace($this, staff: true, proven: false);

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'victim@example.com',
    ])->assertStatus(202)->assertJsonPath('outcome', 'email_code_sent');

    expect(morningPartnerRequests())->toBeEmpty();
});

it('keeps names typed by the requester from becoming links in the code email', function () {
    $mail = new MorningEmailOwnershipCodeMail(
        code: '123456',
        ttlMinutes: 10,
        requesterName: 'Dana [אשרו כאן](https://evil.example/approve)',
        workspaceName: 'Studio www.evil.example',
    );

    $html = $mail->render();

    expect($html)->toContain('123456')
        ->and($html)->not->toContain('href="https://evil.example')
        ->and($html)->not->toContain('href="http://www.evil.example');
});

it('makes whoever sends a request again prove the address too', function () {
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    Illuminate\Support\Facades\Mail::fake();
    [$first, $workspace] = morningPartnerWorkspace($this, staff: true);
    [$attempt] = MorningPartnerConnectionAttempt::start($workspace, $first, 'sandbox', 'owner@example.com');
    $attempt->forceFill(['request_sent_at' => now(), 'reconnect_connection_id' => null])->save();

    // A second admin of the same workspace, who never proved that address.
    $second = $this->createEnterpriseUser();
    $workspace->users()->attach($second->id, ['role' => 'admin']);
    config(['opnform.admin_emails' => [$first->email, $second->email]]);
    $this->actingAs($second);

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.resend', [$workspace->id, $attempt->id]))
        ->assertStatus(202)
        ->assertJsonPath('outcome', 'email_code_sent')
        ->assertJsonPath('email', 'owner@example.com');

    expect(morningPartnerRequests())->toBeEmpty();
});

it('asks the original requester again for a code once the day-long proof is over', function () {
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    Illuminate\Support\Facades\Mail::fake();
    [$user, $workspace] = morningPartnerWorkspace($this, staff: true);
    $id = $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'owner@example.com',
    ])->assertStatus(201)->json('data.id');

    $this->travel(25)->hours();
    MorningPartnerConnectionAttempt::whereKey($id)->update(['expires_at' => now()->addDay()]);

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.resend', [$workspace->id, $id]))
        ->assertStatus(202)
        ->assertJsonPath('outcome', 'email_code_sent');

    expect(morningPartnerRequests())->toHaveCount(1);
});

it('only sends again a request that is open, ran out or was refused', function () {
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);
    [$user, $workspace] = morningPartnerWorkspace($this, staff: true);
    [$cancelled] = MorningPartnerConnectionAttempt::start($workspace, $user, 'sandbox', 'owner@example.com');
    $cancelled->forceFill(['request_sent_at' => now()])->save();
    $cancelled->markCancelled();

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.resend', [$workspace->id, $cancelled->id]))
        ->assertStatus(409);
    expect(morningPartnerRequests())->toBeEmpty();
});

it('tells the connect screen about a code it is still waiting on', function () {
    Http::fake();
    Illuminate\Support\Facades\Mail::fake();
    [, $workspace] = morningPartnerWorkspace($this, staff: true, proven: false);

    $this->postJson(route('open.workspaces.morning-connections.approval-requests.store', $workspace->id), [
        'email' => 'books@example.com',
    ])->assertStatus(202);

    $this->getJson(route('open.workspaces.morning-connections.connect', $workspace->id))
        ->assertOk()
        ->assertJsonPath('data.email_code.email', 'books@example.com');
});
