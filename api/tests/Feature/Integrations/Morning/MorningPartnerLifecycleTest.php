<?php

use App\Jobs\Morning\DisconnectMorningPartnerUserJob;
use App\Jobs\Morning\VerifyMorningPartnerConnectionJob;
use App\Models\Integration\FormIntegration;
use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningDocumentIssuance;
use App\Notifications\Morning\MorningAccountDisconnectedNotification;
use App\Notifications\Morning\MorningConnectionInvalidNotification;
use App\Service\Morning\MorningApiException;
use App\Service\Morning\MorningTokenProvider;
use App\Service\Morning\Partner\MorningConnectionDisconnector;
use App\Service\Morning\Partner\MorningPartnerClient;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request as ClientRequest;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Notification;

/*
|--------------------------------------------------------------------------
| A partner connection after it lands
|--------------------------------------------------------------------------
|
| Verification, noticing a connection removed inside Morning, disconnecting
| (and when Formy may ask Morning to remove it), moving forms to a new
| connection, the sample document, and the daily reconciliation.
|
*/

beforeEach(function () {
    morningPartnerConfigure();
    Cache::flush();
    Http::preventStrayRequests();
    Notification::fake();
});

function morningLifecycleWorkspace(object $test): array
{
    if (auth()->check()) {
        $user = $test->createEnterpriseUser();
        $test->actingAs($user);
    } else {
        $user = $test->actingAsEnterpriseUser();
    }

    return [$user, $test->createUserWorkspace($user)];
}

function morningDeletes(): array
{
    return collect(Http::recorded())
        ->map(fn ($pair) => $pair[0])
        ->filter(fn (ClientRequest $request) => $request->method() === 'DELETE')
        ->values()
        ->all();
}

function morningIntegrationFor(object $test, $user, $workspace, MorningConnection $connection, string $status = FormIntegration::STATUS_ACTIVE): FormIntegration
{
    $form = $test->createForm($user, $workspace);

    return FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'morning',
        'status' => $status,
        'logic' => [],
        'data' => ['connection_id' => $connection->id, 'document_type' => 10],
    ]);
}

// --- verification ----------------------------------------------------------

it('verifies a new key and records the business facts Morning reports', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->create(['workspace_id' => $workspace->id]);
    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody()),
        '*/documents/info*' => Http::response(morningDocumentInfoBody(['lastDocumentDate' => '2026-10-01'])),
    ]);

    VerifyMorningPartnerConnectionJob::dispatchSync($connection->id);

    $connection->refresh();
    expect($connection->status)->toBe(MorningConnection::STATUS_VERIFIED)
        ->and($connection->business['vat_rate'])->toBe(0.18)
        ->and($connection->business['next_document_number'])->toBe(50041)
        ->and($connection->business['last_document_date'])->toBe('2026-10-01')
        ->and($connection->business['tax_authority_connected'])->toBeTrue();
});

it('falls back to a quotation for a business that cannot issue tax invoices', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->create(['workspace_id' => $workspace->id]);
    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody()),
        '*/documents/info?type=305' => Http::response(['errorCode' => 2403, 'errorMessage' => 'סוג מסמך לא נתמך'], 400),
        '*/documents/info?type=10' => Http::response(morningDocumentInfoBody(['type' => 10, 'number' => 7])),
    ]);

    VerifyMorningPartnerConnectionJob::dispatchSync($connection->id);

    expect($connection->fresh()->business['document_type'])->toBe(10)
        ->and($connection->fresh()->business['next_document_number'])->toBe(7);
});

it('marks a new key Morning refuses as cancelled without emailing about a connection that never worked', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->create(['workspace_id' => $workspace->id]);
    Http::fake(['*/oauth/token' => Http::response(['error' => 'invalid_client'], 401)]);

    VerifyMorningPartnerConnectionJob::dispatchSync($connection->id);

    expect($connection->fresh()->status)->toBe(MorningConnection::STATUS_INVALID)
        ->and($connection->fresh()->last_error_code)->toBe('partner_cancelled');
    Notification::assertNothingSent();
});

it('retries a check Morning could not answer, then says so instead of spinning', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->create(['workspace_id' => $workspace->id]);
    Http::fake(fn () => throw new ConnectionException('down'));

    $job = new VerifyMorningPartnerConnectionJob($connection->id);

    expect(fn () => $job->handle(app(App\Service\Morning\MorningConnectionVerifier::class)))
        ->toThrow(MorningApiException::class);
    expect($connection->fresh()->status)->toBe(MorningConnection::STATUS_PENDING);

    $job->failed(null);

    expect($connection->fresh()->status)->toBe(MorningConnection::STATUS_INVALID)
        ->and($connection->fresh()->last_error_code)->toBe('verification_unavailable');
});

// --- removed inside Morning ------------------------------------------------

it('notices a working connection removed inside Morning on its next token exchange', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);
    Http::fake(['*/oauth/token' => Http::response(['error' => 'invalid_client'], 401)]);

    expect(fn () => app(MorningTokenProvider::class)->token($connection))->toThrow(MorningApiException::class);
    expect(fn () => app(MorningTokenProvider::class)->token($connection->fresh()))->toThrow(MorningApiException::class);

    expect($connection->fresh()->status)->toBe(MorningConnection::STATUS_INVALID)
        ->and($connection->fresh()->last_error_code)->toBe('partner_cancelled');

    // It had been working, so the admins hear about it — once.
    Notification::assertSentTimes(MorningConnectionInvalidNotification::class, 1);
});

it('never turns a disconnected connection back into a broken one', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);
    $connection->forceFill(['status' => MorningConnection::STATUS_REVOKED])->save();
    $connection->delete();
    Http::fake(['*/oauth/token' => Http::response(['error' => 'invalid_client'], 401)]);

    expect(fn () => app(MorningTokenProvider::class)->token($connection))->toThrow(MorningApiException::class);

    expect(MorningConnection::withTrashed()->find($connection->id)->status)->toBe(MorningConnection::STATUS_REVOKED);
});

it('confirms a connection missing from Morning\'s list before marking it cancelled', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $listed = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id, 'morning_user_id' => 'listed-user']);
    $removed = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id, 'morning_user_id' => 'removed-user', 'api_key_id' => 'removed-key']);
    $stillWorks = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id, 'morning_user_id' => 'quirky-user', 'api_key_id' => 'quirky-key']);

    Http::fake([
        'sandbox.d.greeninvoice.co.il/api/v1/partners/users' => Http::response([
            ['id' => 'listed-user', 'email' => $listed->morning_email],
            ['id' => 'stranger', 'email' => 'stranger@example.com'],
        ]),
        'api.greeninvoice.co.il/api/v1/partners/users' => Http::response([]),
        '*/oauth/token' => function (ClientRequest $request) {
            return json_decode($request->body(), true)['client_id'] === 'removed-key'
                ? Http::response(['error' => 'invalid_client'], 401)
                : Http::response(morningTokenBody());
        },
    ]);

    $this->artisan('morning:partner-reconcile')->assertSuccessful();

    expect($listed->fresh()->status)->toBe(MorningConnection::STATUS_VERIFIED)
        ->and($removed->fresh()->status)->toBe(MorningConnection::STATUS_INVALID)
        ->and($removed->fresh()->last_error_code)->toBe('partner_cancelled')
        // Missing from the list but its key still works: reported, not broken.
        ->and($stillWorks->fresh()->status)->toBe(MorningConnection::STATUS_VERIFIED);
});

it('notices a key deleted inside Morning even though the user is still on the list', function () {
    // Live sandbox test: deleting Formy's key under כלים למפתחים › מפתחות API
    // left the user on GET /partners/users, so the key itself is checked.
    [, $workspace] = morningLifecycleWorkspace($this);
    $deleted = MorningConnection::factory()->verified()->create([
        'workspace_id' => $workspace->id,
        'morning_user_id' => 'listed-user',
        'api_key_id' => 'deleted-key',
    ]);

    Http::fake([
        'sandbox.d.greeninvoice.co.il/api/v1/partners/users' => Http::response([
            ['id' => 'listed-user', 'email' => $deleted->morning_email],
        ]),
        'api.greeninvoice.co.il/api/v1/partners/users' => Http::response([]),
        '*/oauth/token' => Http::response(['error' => 'invalid_client'], 401),
    ]);

    $this->artisan('morning:partner-reconcile')->assertSuccessful();

    expect($deleted->fresh()->status)->toBe(MorningConnection::STATUS_INVALID)
        ->and($deleted->fresh()->last_error_code)->toBe('partner_cancelled');
});

it('changes nothing when Morning will not list its connected users', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);
    Http::fake(['*/partners/users' => Http::response(['message' => 'down'], 503)]);

    $this->artisan('morning:partner-reconcile')->assertSuccessful();

    expect($connection->fresh()->status)->toBe(MorningConnection::STATUS_VERIFIED);
});

it('spends no token exchange on a dry run', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);
    Http::fake(['*/partners/users' => Http::response([])]);

    $this->artisan('morning:partner-reconcile', ['--dry-run' => true])->assertSuccessful();

    expect(collect(Http::recorded())->filter(fn ($pair) => str_contains($pair[0]->url(), 'oauth')))->toBeEmpty();
});

// --- disconnect --------------------------------------------------------------

it('asks Morning to remove a connection nobody else in Formy uses', function () {
    [$user, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);
    Http::fake(['*/partners/users/connection*' => Http::response('', 200)]);

    $response = $this->deleteJson(route('open.workspaces.morning-connections.destroy', [$workspace->id, $connection->id]))
        ->assertSuccessful();

    $deletes = morningDeletes();
    expect($deletes)->toHaveCount(1)
        ->and($deletes[0]->url())->toBe('https://sandbox.d.greeninvoice.co.il/api/v1/partners/users/connection?email=' . urlencode($connection->morning_email))
        ->and($deletes[0]->header('Authorization')[0])->toBe('Basic ' . morningPartnerCode('sandbox'));

    $revoked = MorningConnection::withTrashed()->find($connection->id);
    expect($revoked->status)->toBe(MorningConnection::STATUS_REVOKED)
        ->and($revoked->trashed())->toBeTrue()
        ->and($revoked->provider_disconnect)->toBe(MorningConnection::PROVIDER_DISCONNECT_DONE);

    Notification::assertSentTo($user, MorningAccountDisconnectedNotification::class);
    expect($response->json())->toHaveKeys(['message'])->not->toHaveKey('provider_disconnect');
});

it('keeps Morning\'s side when the same Morning user is still connected elsewhere, and says the same thing either way', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id, 'morning_user_id' => 'shared-user']);

    [, $otherWorkspace] = morningLifecycleWorkspace($this);
    MorningConnection::factory()->verified()->create(['workspace_id' => $otherWorkspace->id, 'morning_user_id' => 'shared-user']);

    [, $soloWorkspace] = morningLifecycleWorkspace($this);
    $solo = MorningConnection::factory()->verified()->create(['workspace_id' => $soloWorkspace->id]);
    Http::fake(['*/partners/users/connection*' => Http::response('', 200)]);

    $this->actingAs($workspace->owners()->first());
    $shared = $this->deleteJson(route('open.workspaces.morning-connections.destroy', [$workspace->id, $connection->id]))
        ->assertSuccessful();

    expect(morningDeletes())->toBeEmpty()
        ->and(MorningConnection::withTrashed()->find($connection->id)->provider_disconnect)
        ->toBe(MorningConnection::PROVIDER_DISCONNECT_KEPT_SHARED);

    $this->actingAs($soloWorkspace->owners()->first());
    $unshared = $this->deleteJson(route('open.workspaces.morning-connections.destroy', [$soloWorkspace->id, $solo->id]))
        ->assertSuccessful();

    // Identical answers: the difference would tell this workspace whether the
    // Morning account is connected somewhere else in Formy.
    expect($shared->json())->toBe($unshared->json());
});

it('asks Morning when the only other connection of that user is already disconnected', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id, 'morning_user_id' => 'user-1']);
    $old = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id, 'morning_user_id' => 'user-1']);
    $old->forceFill(['status' => MorningConnection::STATUS_REVOKED])->save();
    $old->delete();
    Http::fake(['*/partners/users/connection*' => Http::response('', 200)]);

    $this->deleteJson(route('open.workspaces.morning-connections.destroy', [$workspace->id, $connection->id]))
        ->assertSuccessful();

    expect(morningDeletes())->toHaveCount(1);
});

it('checks again right before asking Morning, in case a reconnect landed meanwhile', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id, 'morning_user_id' => 'user-1']);
    $connection->forceFill(['status' => MorningConnection::STATUS_REVOKED, 'provider_disconnect' => 'pending'])->save();
    $connection->delete();
    MorningConnection::factory()->create(['workspace_id' => $workspace->id, 'morning_user_id' => 'user-1']);
    Http::fake();

    (new DisconnectMorningPartnerUserJob('sandbox', (string) $connection->morning_email, 'user-1', $connection->id))
        ->handle(app(MorningPartnerClient::class));

    expect(morningDeletes())->toBeEmpty()
        ->and(MorningConnection::withTrashed()->find($connection->id)->provider_disconnect)
        ->toBe(MorningConnection::PROVIDER_DISCONNECT_KEPT_SHARED);
});

it('records a user Morning says is already gone as done', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);
    Http::fake(['*/partners/users/connection*' => Http::response(['errorCode' => 2003, 'errorMessage' => 'משתמש לא קיים'], 400)]);

    $this->deleteJson(route('open.workspaces.morning-connections.destroy', [$workspace->id, $connection->id]))
        ->assertSuccessful();

    expect(MorningConnection::withTrashed()->find($connection->id)->provider_disconnect)
        ->toBe(MorningConnection::PROVIDER_DISCONNECT_ALREADY);
});

it('retries Morning\'s removal and reports it if Morning never answers', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);
    $connection->forceFill(['status' => MorningConnection::STATUS_REVOKED, 'provider_disconnect' => 'pending'])->save();
    $connection->delete();
    Http::fake(['*/partners/users/connection*' => Http::response('', 503)]);
    $logged = [];
    Log::listen(function ($message) use (&$logged) {
        $logged[] = [$message->level, $message->message];
    });

    $job = new DisconnectMorningPartnerUserJob('sandbox', (string) $connection->morning_email, $connection->morning_user_id, $connection->id);

    expect(fn () => $job->handle(app(MorningPartnerClient::class)))->toThrow(MorningApiException::class);
    $job->failed(null);

    expect(MorningConnection::withTrashed()->find($connection->id)->provider_disconnect)
        ->toBe(MorningConnection::PROVIDER_DISCONNECT_FAILED)
        ->and($logged)->toContain(['warning', 'morning.partner.provider_disconnect_failed']);
});

it('never asks Morning about a connection made from a pasted key', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->legacyApiKey()->verified()->create(['workspace_id' => $workspace->id]);
    Http::fake();

    expect(app(MorningConnectionDisconnector::class)->disconnect($connection, null))
        ->toBe(MorningConnection::PROVIDER_DISCONNECT_NOT_APPLICABLE)
        ->and(morningDeletes())->toBeEmpty();
});

it('tells an owner what disconnecting would stop, and nothing about anyone else', function () {
    [$user, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);
    morningIntegrationFor($this, $user, $workspace, $connection);
    morningIntegrationFor($this, $user, $workspace, $connection, FormIntegration::STATUS_INACTIVE);
    $integration = morningIntegrationFor($this, $user, $workspace, $connection);
    MorningDocumentIssuance::factory()->create([
        'form_integration_id' => $integration->id,
        'workspace_id' => $workspace->id,
        'morning_connection_id' => $connection->id,
        'state' => MorningDocumentIssuance::STATE_UNCERTAIN,
    ]);

    $response = $this->getJson(route('open.workspaces.morning-connections.disconnect-impact', [$workspace->id, $connection->id]))
        ->assertSuccessful()
        ->assertJsonPath('data.forms_count', 3)
        ->assertJsonPath('data.active_forms_count', 2)
        ->assertJsonPath('data.uncertain_count', 1);

    expect(array_keys($response->json('data')))->toEqualCanonicalizing(['forms', 'forms_count', 'active_forms_count', 'uncertain_count']);
});

// --- moving forms after a reconnect -----------------------------------------

it('moves every form to the new connection after one confirmation, and keeps them issuing', function () {
    [$user, $workspace] = morningLifecycleWorkspace($this);
    $old = MorningConnection::factory()->invalid()->create(['workspace_id' => $workspace->id]);
    $new = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);
    $active = morningIntegrationFor($this, $user, $workspace, $old);
    $trashedForm = morningIntegrationFor($this, $user, $workspace, $old);
    $trashedForm->form->delete();
    $other = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);
    $untouched = morningIntegrationFor($this, $user, $workspace, $other);

    $this->postJson(route('open.workspaces.morning-connections.move-forms', [$workspace->id, $old->id]), [
        'to_connection_id' => $new->id,
    ])->assertStatus(422);

    $this->postJson(route('open.workspaces.morning-connections.move-forms', [$workspace->id, $old->id]), [
        'to_connection_id' => $new->id,
        'confirm' => true,
    ])->assertSuccessful()->assertJsonPath('moved', 2);

    expect((int) $active->fresh()->data->connection_id)->toBe($new->id)
        ->and($active->fresh()->status)->toBe(FormIntegration::STATUS_ACTIVE)
        ->and((int) FormIntegration::withTrashed()->find($trashedForm->id)->data->connection_id)->toBe($new->id)
        ->and((int) $untouched->fresh()->data->connection_id)->toBe($other->id);
});

it('refuses to move forms anywhere unsafe', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $old = MorningConnection::factory()->invalid()->create(['workspace_id' => $workspace->id]);
    $pending = MorningConnection::factory()->create(['workspace_id' => $workspace->id]);
    $production = MorningConnection::factory()->verified()->production()->create(['workspace_id' => $workspace->id]);

    $move = fn ($to) => $this->postJson(route('open.workspaces.morning-connections.move-forms', [$workspace->id, $old->id]), [
        'to_connection_id' => $to,
        'confirm' => true,
    ]);

    $move($old->id)->assertStatus(422);
    $move($pending->id)->assertStatus(422);
    $move($production->id)->assertStatus(422);

    [, $foreignWorkspace] = morningLifecycleWorkspace($this);
    $foreign = MorningConnection::factory()->verified()->create(['workspace_id' => $foreignWorkspace->id]);
    $this->actingAs($workspace->owners()->first());
    $move($foreign->id)->assertStatus(404);
});

// --- the sample document -----------------------------------------------------

it('renders a made-up quotation through a connection and creates nothing', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);
    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody()),
        '*/documents/preview' => Http::response(['file' => base64_encode('%PDF-sample')]),
    ]);

    $this->postJson(route('open.workspaces.morning-connections.sample-preview', [$workspace->id, $connection->id]))
        ->assertSuccessful()
        ->assertJsonPath('data.available', true)
        ->assertJsonPath('data.mime', 'application/pdf');

    $sent = collect(Http::recorded())->map(fn ($pair) => $pair[0])
        ->first(fn (ClientRequest $request) => str_ends_with($request->url(), '/documents/preview'));
    $body = json_decode($sent->body(), true);

    expect($body['type'])->toBe(10)
        ->and($body['currency'])->toBe('ILS')
        ->and($body['income'])->toHaveCount(1)
        ->and($body['client'])->not->toHaveKey('emails');

    expect(collect(Http::recorded())->filter(fn ($pair) => str_ends_with($pair[0]->url(), '/documents')))->toBeEmpty();
});

it('offers the sample document only for a connection that works', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->create(['workspace_id' => $workspace->id]);

    $this->postJson(route('open.workspaces.morning-connections.sample-preview', [$workspace->id, $connection->id]))
        ->assertStatus(422);
});

it('says the connection stopped, and returns it, when Morning refuses the key behind a sample', function () {
    // The live sandbox test: a key the owner deleted inside Morning answered
    // the sample with "try again in a moment", which no retry could fix.
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);
    Http::fake(['*/oauth/token' => Http::response(['error' => 'invalid_client'], 401)]);

    $this->postJson(route('open.workspaces.morning-connections.sample-preview', [$workspace->id, $connection->id]))
        ->assertStatus(422)
        ->assertJsonPath('error_code', 'partner_cancelled')
        ->assertJsonPath('message', trans('messages.morning.partner.sample.connection_stopped'))
        ->assertJsonPath('connection.id', $connection->id)
        ->assertJsonPath('connection.status', MorningConnection::STATUS_INVALID)
        ->assertJsonPath('connection.last_error_code', 'partner_cancelled')
        ->assertJsonMissingPath('connection.api_key_secret');
});

it('keeps "try again" for a sample Morning could not render while the connection still works', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);
    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody()),
        '*/documents/preview' => Http::response('', 503),
    ]);
    $logged = [];
    Log::listen(function ($message) use (&$logged) {
        $logged[] = [$message->level, $message->message, $message->context];
    });

    $this->postJson(route('open.workspaces.morning-connections.sample-preview', [$workspace->id, $connection->id]))
        ->assertStatus(422)
        ->assertJsonPath('message', trans('messages.morning.partner.sample.failed'))
        ->assertJsonMissingPath('connection');

    expect($connection->fresh()->status)->toBe(MorningConnection::STATUS_VERIFIED);

    // The sample is fixed and made-up, so its failure is the connection's or
    // Morning's, never the owner's setup: an error, which Sentry sees.
    $failed = collect($logged)->first(fn ($entry) => $entry[1] === 'morning.partner.sample_failed');
    expect($failed)->not->toBeNull()
        ->and($failed[0])->toBe('error')
        ->and($failed[2]['connection_id'])->toBe($connection->id)
        ->and($failed[2]['connection_stopped'])->toBeFalse();
});

it('raises an error when a new connection cannot be checked after its retries', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->create(['workspace_id' => $workspace->id]);
    $logged = [];
    Log::listen(function ($message) use (&$logged) {
        $logged[] = [$message->level, $message->message];
    });

    (new VerifyMorningPartnerConnectionJob($connection->id))->failed(null);

    expect($connection->fresh()->last_error_code)->toBe('verification_unavailable')
        ->and($logged)->toContain(['error', 'morning.partner.verification_failed']);
});

// --- listing ---------------------------------------------------------------------

it('lists each connection with its Morning email and how many forms use it', function () {
    [$user, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id, 'morning_email' => 'books@example.com']);
    morningIntegrationFor($this, $user, $workspace, $connection);

    $this->getJson(route('open.workspaces.morning-connections.index', $workspace->id))
        ->assertSuccessful()
        ->assertJsonPath('data.0.morning_email', 'books@example.com')
        ->assertJsonPath('data.0.forms_count', 1)
        ->assertJsonPath('data.0.is_additional_key', false)
        ->assertJsonMissingPath('data.0.morning_user_id')
        ->assertJsonMissingPath('data.0.api_key_secret');
});

// --- review pass 1: verification must prove the key where documents issue --

it('does not call a key verified until Morning answers for it where documents are issued', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->create(['workspace_id' => $workspace->id]);
    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody()),
        '*/documents/info*' => Http::response('', 503),
    ]);

    $job = new VerifyMorningPartnerConnectionJob($connection->id);

    // No answer: the job tries again later rather than verify blindly.
    expect(fn () => $job->handle(app(App\Service\Morning\MorningConnectionVerifier::class)))
        ->toThrow(MorningApiException::class);
    expect($connection->fresh()->status)->toBe(MorningConnection::STATUS_PENDING);
});

it('marks a key the document API refuses as needing a reconnect', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->create(['workspace_id' => $workspace->id]);
    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody()),
        '*/documents/info*' => Http::response(['errorCode' => 2700, 'errorMessage' => 'מפתח לא תקין'], 400),
    ]);

    VerifyMorningPartnerConnectionJob::dispatchSync($connection->id);

    expect($connection->fresh()->status)->toBe(MorningConnection::STATUS_INVALID)
        ->and($connection->fresh()->last_error_code)->toBe('key_invalid');
});

it('records a check refused for both document types as failed, not verified', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->create(['workspace_id' => $workspace->id]);
    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody()),
        '*/documents/info*' => Http::response(['errorCode' => 2403, 'errorMessage' => 'לא נתמך'], 400),
    ]);

    VerifyMorningPartnerConnectionJob::dispatchSync($connection->id);

    expect($connection->fresh()->status)->toBe(MorningConnection::STATUS_INVALID)
        ->and($connection->fresh()->last_error_code)->toBe('verification_failed');
});

it('does not fall back to a quotation when the tax-invoice read failed for another reason', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->create(['workspace_id' => $workspace->id]);
    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody()),
        '*/documents/info?type=305' => Http::response(['errorCode' => 2701, 'errorMessage' => 'מצב מפתח'], 400),
        '*/documents/info?type=10' => Http::response(morningDocumentInfoBody(['type' => 10])),
    ]);

    VerifyMorningPartnerConnectionJob::dispatchSync($connection->id);

    expect($connection->fresh()->last_error_code)->toBe('key_state_invalid');
    Http::assertNotSent(fn (ClientRequest $request) => str_contains($request->url(), 'type=10'));
});

it('stops issuing through a connection whose key Morning no longer accepts', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);
    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody()),
        '*/documents/info*' => Http::response(['errorCode' => 2702, 'errorMessage' => 'נדרש אימות'], 400),
    ]);

    expect(fn () => app(App\Service\Morning\MorningClient::class)->get($connection, 'documents/info', ['type' => 10]))
        ->toThrow(MorningApiException::class);

    expect($connection->fresh()->status)->toBe(MorningConnection::STATUS_INVALID)
        ->and($connection->fresh()->last_error_code)->toBe('key_extra_authentication');
});

it('reads a refusal that is not an OAuth answer as a passing fault, not a cancelled connection', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);
    Http::fake(['*/oauth/token' => Http::response('<html>blocked</html>', 403)]);

    try {
        app(MorningTokenProvider::class)->token($connection);
        $this->fail('Expected a token failure.');
    } catch (MorningApiException $e) {
        expect($e->isRetryable())->toBeTrue()
            ->and($e->errorCode)->toBe('token_temporary_failure');
    }

    expect($connection->fresh()->status)->toBe(MorningConnection::STATUS_VERIFIED);
});

it('reads invalid_client on a 403 as cancelled in Morning too', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);
    Http::fake(['*/oauth/token' => Http::response(['error' => 'invalid_client'], 403)]);

    expect(fn () => app(MorningTokenProvider::class)->token($connection))->toThrow(MorningApiException::class);

    expect($connection->fresh()->last_error_code)->toBe('partner_cancelled');
});

// --- review pass 1: removals at Morning -------------------------------------

it('holds back a removal at Morning while an approval email for that address is still out', function () {
    [$user, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);
    [$attempt] = App\Models\Morning\MorningPartnerConnectionAttempt::start($workspace, $user, 'sandbox', $connection->morning_email);
    $attempt->forceFill(['request_sent_at' => now()])->save();
    Http::fake(['*/partners/users/connection*' => Http::response('', 200)]);

    $this->deleteJson(route('open.workspaces.morning-connections.destroy', [$workspace->id, $connection->id]))
        ->assertSuccessful();

    expect(morningDeletes())->toHaveCount(0)
        ->and(MorningConnection::withTrashed()->find($connection->id)->provider_disconnect)
        ->toBe(MorningConnection::PROVIDER_DISCONNECT_PENDING);

    // Once the approval window is over, the daily run removes it.
    $attempt->forceFill(['expires_at' => now()->subDays(1)])->save();
    $this->travel(2)->hours();
    Http::fake([
        '*/partners/users' => Http::response([]),
        '*/partners/users/connection*' => Http::response('', 200),
    ]);
    $this->artisan('morning:partner-reconcile')->assertSuccessful();

    expect(morningDeletes())->toHaveCount(1)
        ->and(MorningConnection::withTrashed()->find($connection->id)->provider_disconnect)
        ->toBe(MorningConnection::PROVIDER_DISCONNECT_DONE);
});

it('re-queues a removal whose job was lost, and stops blocking new requests after an hour', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->create([
        'workspace_id' => $workspace->id,
        'status' => MorningConnection::STATUS_REVOKED,
        'provider_disconnect' => MorningConnection::PROVIDER_DISCONNECT_PENDING,
    ]);
    $connection->delete();
    MorningConnection::withTrashed()->whereKey($connection->id)->update(['updated_at' => now()->subHours(3)]);

    Http::fake([
        '*/partners/users' => Http::response([]),
        '*/partners/users/connection*' => Http::response('', 200),
    ]);
    $this->artisan('morning:partner-reconcile')->assertSuccessful();

    expect(morningDeletes())->toHaveCount(1)
        ->and(MorningConnection::withTrashed()->find($connection->id)->provider_disconnect)
        ->toBe(MorningConnection::PROVIDER_DISCONNECT_DONE);
});

it('still disconnects when the removal at Morning cannot be queued', function () {
    [, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);
    Illuminate\Support\Facades\Bus::shouldReceive('dispatch')->andThrow(new RuntimeException('queue down'));
    Log::spy();

    $decision = app(MorningConnectionDisconnector::class)->disconnect($connection, null);

    expect($decision)->toBe(MorningConnection::PROVIDER_DISCONNECT_PENDING)
        ->and(MorningConnection::withTrashed()->find($connection->id)->status)->toBe(MorningConnection::STATUS_REVOKED);
    Log::shouldHaveReceived('warning')->withArgs(
        fn (string $message, array $context) => $message === 'morning.partner.provider_disconnect_failed'
            && $context['code'] === 'dispatch_failed',
    );
});

it('releases each Morning user at Morning when its workspace is deleted', function () {
    [$user, $workspace] = morningLifecycleWorkspace($this);
    MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id, 'morning_email' => 'one@example.com', 'morning_user_id' => 'u-1']);
    MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id, 'morning_email' => 'one@example.com', 'morning_user_id' => 'u-1']);
    MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id, 'morning_email' => 'two@example.com', 'morning_user_id' => 'u-2']);
    Illuminate\Support\Facades\Bus::fake([DisconnectMorningPartnerUserJob::class]);

    // A second workspace keeps the owner a member somewhere.
    $this->createUserWorkspace($user);
    $workspace->delete();

    Illuminate\Support\Facades\Bus::assertDispatchedTimes(DisconnectMorningPartnerUserJob::class, 2);
    Illuminate\Support\Facades\Bus::assertDispatched(
        DisconnectMorningPartnerUserJob::class,
        fn (DisconnectMorningPartnerUserJob $job) => $job->email === 'one@example.com' && $job->morningUserId === 'u-1',
    );
});

it('counts forms in the trash for moves and one-tap removal', function () {
    [$user, $workspace] = morningLifecycleWorkspace($this);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);
    $integration = morningIntegrationFor($this, $user, $workspace, $connection);
    $integration->form->delete();

    $this->getJson(route('open.workspaces.morning-connections.index', $workspace->id))
        ->assertOk()
        ->assertJsonPath('data.0.forms_count', 0)
        ->assertJsonPath('data.0.trashed_forms_count', 1);
});
