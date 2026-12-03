<?php

use App\Models\CashCow\CashCowLinkRequest;
use App\Models\CashCow\CashCowStore;
use App\Notifications\CashCow\CashCowStoreConnectedNotification;
use App\Notifications\CashCow\CashCowStoreDisconnectedNotification;
use App\Service\CashCow\Api\CashCowApi;
use App\Service\CashCow\Api\FakeCashCowApi;
use App\Service\CashCow\Api\HttpCashCowApi;
use App\Service\CashCow\CashCowDates;
use App\Service\CashCow\CashCowSessionTokens;
use App\Service\CashCow\CashCowSignedRequest;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;

/*
|--------------------------------------------------------------------------
| Opening Formy inside CashCow, and linking the store to a workspace
|--------------------------------------------------------------------------
|
| CashCow frames the settings page from its own admin, so the page can never
| rely on Formy's cookies. It trades CashCow's signed_request for a store
| session, and a workspace admin approves the link in a first-party popup.
|
*/

beforeEach(function () {
    config([
        'cashcow.enabled' => true,
        'cashcow.app_id' => 8,
        'cashcow.app_token' => 'feature-test-app-token',
        'cashcow.store_allowlist' => [],
    ]);

    $this->app->instance(CashCowApi::class, new FakeCashCowApi());
    Notification::fake();
});

function cashcowLaunchRequest(string $token = 'XX-feature-account-token==', ?CarbonImmutable $at = null): string
{
    $at ??= CarbonImmutable::now();

    return CashCowSignedRequest::fromConfig()->encode(sprintf(
        '{app:8,account_token:"%s",device:"desktop",date:"%s", perms:"info,orders"}',
        $token,
        CashCowDates::toTicks($at),
    ));
}

/** @return array{token: string, state: array} */
function cashcowLaunch(string $token = 'XX-feature-account-token=='): array
{
    $response = test()->postJson('/cashcow/app/sessions', ['signed_request' => cashcowLaunchRequest($token)])
        ->assertOk();

    return ['token' => $response->json('session.token'), 'state' => $response->json('state')];
}

function cashcowHeaders(string $token): array
{
    return [CashCowSessionTokens::HEADER => $token];
}

it('trades a fresh signed_request for a store session and the page state', function () {
    $launch = cashcowLaunch();

    expect($launch['token'])->toBeString()->not->toBe('')
        ->and($launch['state']['available'])->toBeTrue()
        ->and($launch['state']['store']['cashcow_store_id'])->toBe(FakeCashCowApi::STORE_ID)
        ->and($launch['state']['store']['name'])->toBe('הסדנה של נועה')
        ->and($launch['state']['store']['url'])->toBe('https://www.noa-workshop.example.test')
        ->and($launch['state']['store']['has_api_access'])->toBeTrue()
        ->and($launch['state']['connection'])->toBeNull();

    $store = CashCowStore::query()->sole();

    // Encrypted at rest, and never in the payload.
    expect(DB::table('cashcow_stores')->value('account_token'))->not->toContain('feature-account-token')
        ->and($store->account_token)->toBe('XX-feature-account-token==')
        ->and(json_encode($launch['state']))->not->toContain('feature-account-token');
});

it('answers every bad signed_request the same way and stores nothing', function (string $signedRequest) {
    $this->postJson('/cashcow/app/sessions', ['signed_request' => $signedRequest])
        ->assertStatus(401)
        ->assertJsonPath('code', 'cashcow.launch_invalid');

    expect(CashCowStore::query()->count())->toBe(0);
})->with([
    'garbage' => ['not-a-request0'],
    'another app token' => [fn () => (new CashCowSignedRequest('other-token', 8, 900, 4096))
        ->encode('{app:8,account_token:"x",date:"'.CashCowDates::toTicks(CarbonImmutable::now()).'"}')],
    'stale' => [fn () => cashcowLaunchRequest(at: CarbonImmutable::now()->subDay())],
]);

it('says the service is unavailable while the kill switch is off', function () {
    config(['cashcow.enabled' => false]);

    $this->postJson('/cashcow/app/sessions', ['signed_request' => cashcowLaunchRequest()])
        ->assertStatus(503)
        ->assertJsonPath('code', 'cashcow.unavailable');
});

it('turns away a store outside the review allowlist', function () {
    config(['cashcow.store_allowlist' => [1]]);

    $this->postJson('/cashcow/app/sessions', ['signed_request' => cashcowLaunchRequest()])
        ->assertStatus(403)
        ->assertJsonPath('code', 'cashcow.unavailable');
});

it('tells a refused token apart from CashCow being down', function () {
    $this->postJson('/cashcow/app/sessions', ['signed_request' => cashcowLaunchRequest('revoked-token')])
        ->assertStatus(403)
        ->assertJsonPath('code', 'cashcow.access_refused');

    $this->app->instance(CashCowApi::class, HttpCashCowApi::fromConfig());
    Http::fake(['api.cashcow.co.il/*' => Http::response('', 503)]);

    $this->postJson('/cashcow/app/sessions', ['signed_request' => cashcowLaunchRequest()])
        ->assertStatus(502)
        ->assertJsonPath('code', 'cashcow.cashcow_unreachable');
});

it('reads the store from CashCow over HTTP, token in the query, and caches it between launches', function () {
    $this->app->instance(CashCowApi::class, HttpCashCowApi::fromConfig());
    Http::fake([
        'api.cashcow.co.il/Api/Accounts/Info*' => Http::response([
            'success' => true,
            'current_store_id' => 11832,
            'first_name' => 'יוסי',
            'last_name' => 'כהן',
            'email' => 'Yossi@Example.co.il',
            'company_name' => 'גרעיני עפולה',
            'store_urls' => 'www.garineiafula.co.il',
            'id' => '9001',
            'state_id' => 0,
        ]),
    ]);

    $first = cashcowLaunch();
    cashcowLaunch();

    expect($first['state']['store']['name'])->toBe('גרעיני עפולה')
        ->and($first['state']['store']['owner_email'])->toBe('yossi@example.co.il')
        ->and($first['state']['store']['url'])->toBe('https://www.garineiafula.co.il');

    Http::assertSentCount(1);
    Http::assertSent(fn ($request) => str_starts_with($request->url(), 'https://api.cashcow.co.il/Api/Accounts/Info?')
        && $request['token'] === 'XX-feature-account-token==');
});

it('picks up a rotated account token for the same store', function () {
    cashcowLaunch('XX-first-token==');
    cashcowLaunch('XX-second-token==');

    $store = CashCowStore::query()->sole();

    expect($store->account_token)->toBe('XX-second-token==')
        ->and($store->account_token_fingerprint)->toBe(hash('sha256', 'cashcow-account-token:XX-second-token=='));
});

it('admits no store request without a live session', function (?string $token) {
    $this->getJson('/cashcow/app/state', $token === null ? [] : cashcowHeaders($token))
        ->assertStatus(401)
        ->assertJsonPath('code', 'cashcow.session_expired');
})->with([
    'none' => [null],
    'forged' => ['eyJzaWQiOjF9.Zm9yZ2Vk'],
]);

it('expires a session after its lifetime', function () {
    $launch = cashcowLaunch();

    $this->travel(9)->hours();

    $this->getJson('/cashcow/app/state', cashcowHeaders($launch['token']))->assertStatus(401);
});

it('links a store to a workspace through the popup, and tells the admins', function () {
    $launch = cashcowLaunch();

    $created = $this->postJson('/cashcow/app/link-requests', [], cashcowHeaders($launch['token']))
        ->assertCreated();

    $path = $created->json('link_request.connect_path');
    expect($path)->toStartWith('/cashcow/connect?state=');
    $state = substr($path, strlen('/cashcow/connect?state='));
    expect(strlen($state))->toBe(48);

    // The popup's first look, before anyone signs in: enough to prefill sign-up.
    $this->getJson('/cashcow/link-requests/'.$state)
        ->assertOk()
        ->assertJsonPath('store.name', 'הסדנה של נועה')
        ->assertJsonPath('store.owner_email', 'noa@example.test')
        ->assertJsonPath('link_request.status', 'pending');

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $this->postJson('/cashcow/link-requests/'.$state.'/approve', ['workspace_id' => $workspace->id])
        ->assertOk()
        ->assertJsonPath('workspace.id', $workspace->id);

    $store = CashCowStore::query()->sole();
    expect($store->workspace_id)->toBe($workspace->id)
        ->and($store->linked_by)->toBe($user->id);

    // The settings page learns it by polling, in case the popup lost its opener.
    $this->getJson('/cashcow/app/link-requests/'.$created->json('link_request.id'), cashcowHeaders($launch['token']))
        ->assertOk()
        ->assertJsonPath('link_request.status', 'approved')
        ->assertJsonPath('state.connection.workspace.id', $workspace->id)
        ->assertJsonPath('state.connection.workspace.name', 'Form Testing');

    Notification::assertSentTo($user, CashCowStoreConnectedNotification::class);

    // Approving again is harmless.
    $this->postJson('/cashcow/link-requests/'.$state.'/approve', ['workspace_id' => $workspace->id])->assertOk();
});

it('lets only an admin of the chosen workspace approve', function () {
    $launch = cashcowLaunch();
    $state = cashcowStateFrom($this->postJson('/cashcow/app/link-requests', [], cashcowHeaders($launch['token'])));

    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    $member = $this->createUser();
    $member->workspaces()->attach($workspace->id, ['role' => 'user']);
    $this->actingAsUser($member);

    $this->postJson('/cashcow/link-requests/'.$state.'/approve', ['workspace_id' => $workspace->id])
        ->assertStatus(403)
        ->assertJsonPath('code', 'cashcow.link.not_admin');

    // A workspace the user does not belong to reads the same.
    $stranger = $this->createUserWorkspace($this->createUser());
    $this->postJson('/cashcow/link-requests/'.$state.'/approve', ['workspace_id' => $stranger->id])
        ->assertStatus(403);

    expect(CashCowStore::query()->sole()->workspace_id)->toBeNull();
});

it('refuses an expired, unknown or superseded request', function () {
    $launch = cashcowLaunch();
    $first = cashcowStateFrom($this->postJson('/cashcow/app/link-requests', [], cashcowHeaders($launch['token'])));
    $second = cashcowStateFrom($this->postJson('/cashcow/app/link-requests', [], cashcowHeaders($launch['token'])));

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    // Starting again cancels the earlier request.
    $this->postJson('/cashcow/link-requests/'.$first.'/approve', ['workspace_id' => $workspace->id])
        ->assertStatus(410)->assertJsonPath('code', 'cashcow.link.expired');

    $this->postJson('/cashcow/link-requests/'.str_repeat('a', 48).'/approve', ['workspace_id' => $workspace->id])
        ->assertStatus(404)->assertJsonPath('code', 'cashcow.link.not_found');

    $this->travel(16)->minutes();

    $this->postJson('/cashcow/link-requests/'.$second.'/approve', ['workspace_id' => $workspace->id])
        ->assertStatus(410);
});

it('will not move a linked store to another workspace', function () {
    $launch = cashcowLaunch();
    $user = $this->actingAsUser();
    $first = $this->createUserWorkspace($user);
    $second = $this->createUserWorkspace($user);

    $this->postJson('/cashcow/link-requests/'.cashcowStateFrom($this->postJson('/cashcow/app/link-requests', [], cashcowHeaders($launch['token']))).'/approve', ['workspace_id' => $first->id])
        ->assertOk();

    $this->postJson('/cashcow/link-requests/'.cashcowStateFrom($this->postJson('/cashcow/app/link-requests', [], cashcowHeaders($launch['token']))).'/approve', ['workspace_id' => $second->id])
        ->assertStatus(409)
        ->assertJsonPath('code', 'cashcow.link.linked_elsewhere');

    expect(CashCowStore::query()->sole()->workspace_id)->toBe($first->id);
});

it('disconnects from inside CashCow, forgets the token and retires older sessions', function () {
    $launch = cashcowLaunch();
    $other = cashcowLaunch();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $this->postJson('/cashcow/link-requests/'.cashcowStateFrom($this->postJson('/cashcow/app/link-requests', [], cashcowHeaders($launch['token']))).'/approve', ['workspace_id' => $workspace->id])
        ->assertOk();

    $response = $this->deleteJson('/cashcow/app/connection', [], cashcowHeaders($launch['token']))
        ->assertOk()
        ->assertJsonPath('state.connection', null)
        ->assertJsonPath('state.store.has_api_access', false);

    $store = CashCowStore::query()->sole();
    expect($store->workspace_id)->toBeNull()
        ->and($store->status)->toBe(CashCowStore::STATUS_DISCONNECTED)
        ->and($store->account_token)->toBeNull();

    // The page that disconnected carries on with its new session; the rest stop.
    $this->getJson('/cashcow/app/state', cashcowHeaders($response->json('session.token')))->assertOk();
    $this->getJson('/cashcow/app/state', cashcowHeaders($other['token']))->assertStatus(401);

    Notification::assertSentTo($user, CashCowStoreDisconnectedNotification::class);

    // Opening the app again brings the credential back.
    cashcowLaunch();
    expect(CashCowStore::query()->sole()->account_token)->not->toBeNull();
});

it('lists and disconnects stores from Formy workspace settings, for admins only', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $store = CashCowStore::factory()->linkedTo($workspace, $user)->create(['name' => 'חנות הקרמיקה']);

    $this->getJson("/open/workspaces/{$workspace->id}/cashcow-stores")
        ->assertOk()
        ->assertJsonPath('stores.0.name', 'חנות הקרמיקה')
        ->assertJsonMissingPath('stores.0.account_token');

    expect(collect($this->getJson("/open/workspaces")->json())->firstWhere("id", $workspace->id)["has_cashcow_stores"] ?? null)->toBeTrue();

    $this->deleteJson("/open/workspaces/{$workspace->id}/cashcow-stores/{$store->id}")
        ->assertOk();

    expect($store->fresh()->workspace_id)->toBeNull();
    Notification::assertSentTo($user, CashCowStoreDisconnectedNotification::class);

    $member = $this->createUser();
    $member->workspaces()->attach($workspace->id, ['role' => 'user']);
    $this->postJson('/logout');
    $this->actingAsUser($member);

    $this->getJson("/open/workspaces/{$workspace->id}/cashcow-stores")->assertStatus(403);
});

it('keeps the workspace tab reachable with the kill switch off', function () {
    config(['cashcow.enabled' => false]);
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    CashCowStore::factory()->linkedTo($workspace, $user)->create();

    $this->getJson("/open/workspaces/{$workspace->id}/cashcow-stores")
        ->assertOk()
        ->assertJsonPath('available', false)
        ->assertJsonCount(1, 'stores');
});

it('advertises the integration in the public feature flags', function () {
    $this->getJson('/content/feature-flags')->assertJsonPath('integrations.cashcow', true);

    config(['cashcow.enabled' => false]);
    \Illuminate\Support\Facades\Cache::flush();

    $this->getJson('/content/feature-flags')->assertJsonPath('integrations.cashcow', false);
});

it('cancels a pending request from the settings page', function () {
    $launch = cashcowLaunch();
    $created = $this->postJson('/cashcow/app/link-requests', [], cashcowHeaders($launch['token']));

    $this->postJson('/cashcow/app/link-requests/'.$created->json('link_request.id').'/cancel', [], cashcowHeaders($launch['token']))
        ->assertOk()
        ->assertJsonPath('state.pending_link', null);

    expect(CashCowLinkRequest::query()->sole()->status)->toBe(CashCowLinkRequest::STATUS_CANCELLED);
});

function cashcowStateFrom($response): string
{
    return substr($response->json('link_request.connect_path'), strlen('/cashcow/connect?state='));
}
