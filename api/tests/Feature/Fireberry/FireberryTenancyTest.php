<?php

use App\Mail\Fireberry\FireberryConnectCodeMail;
use App\Models\Fireberry\FireberryCredential;
use App\Models\Fireberry\FireberryHandoff;
use App\Models\Fireberry\FireberryIdentity;
use App\Models\Fireberry\FireberryRefreshToken;
use App\Models\Fireberry\FireberryReturn;
use App\Models\Forms\FillLink;
use App\Models\Partners\PartnerConnection;
use App\Models\User;
use App\Models\Workspace;
use App\Jobs\Fireberry\FireberryWriteBackJob;
use App\Service\Fireberry\Auth\FireberryRefreshTokens;
use App\Service\Fireberry\Auth\FireberrySessionTokens;
use App\Service\Fireberry\Returns\FireberryWriteBack;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

/*
|--------------------------------------------------------------------------
| A Fireberry organization belongs to one workspace at a time
|--------------------------------------------------------------------------
|
| Disconnecting ends everyone's access, and a reconnection, to another
| workspace or the same one, starts with nobody signed in and nobody holding
| an earlier role. The answers and signed documents stay with the workspace
| they were sent from: only a connection to that workspace sees them.
|
*/

const TEN_ORIGIN = 'https://1-33333333-4444-5555-6666-777777777777.apps.fireberry.com';
const TEN_ORG = '6faa241f-590b-47d8-bff9-9f61076c8ee2';
const TEN_RECORD = '9b48a43f-1597-430e-a61d-f5a5921b376e';

beforeEach(function () {
    config([
        'fireberry.enabled' => true,
        'fireberry.org_allowlist' => [],
        'fireberry.component_origins' => [TEN_ORIGIN],
        'app.front_url' => 'https://formy.co.il',
    ]);
    Mail::fake();

    $this->ownerOne = $this->createUser(['email' => 'one@example.test', 'email_verified_at' => now()]);
    $this->workspaceOne = $this->createUserWorkspace($this->ownerOne);
    $this->connection = PartnerConnection::query()->create([
        'partner' => 'fireberry', 'external_org_id' => TEN_ORG, 'workspace_id' => $this->workspaceOne->id,
        'owner_user_id' => $this->ownerOne->id, 'status' => 'verified', 'verified_at' => now(),
        'first_seen_at' => now(), 'session_version' => 1, 'test_completions' => 0,
    ]);
    $this->ownerIdentity = tenIdentity($this->connection, 'a6a54dd6-9cfe-4a3e-9135-a9ffc3a662f6', 'one@example.test', 'owner', $this->ownerOne->id);
    $this->senderIdentity = tenIdentity($this->connection, 'b7b65ee7-0aaf-4b4f-8246-b0aa0b773b07', 'sender@example.test', 'sender');

    $form = $this->createForm($this->ownerOne, $this->workspaceOne);
    $this->link = FillLink::query()->create([
        'form_id' => $form->id, 'workspace_id' => $this->workspaceOne->id, 'token_hash' => FillLink::hashToken(Str::random(32)),
        'status' => FillLink::STATUS_COMPLETED, 'channel' => 'copy', 'is_test' => false, 'expires_at' => now()->addDays(30),
        'external_partner' => 'fireberry', 'external_record_id' => TEN_RECORD, 'partner_connection_id' => $this->connection->id,
        'external_ref' => ['partner' => 'fireberry', 'connection_id' => $this->connection->id, 'object_type' => 1, 'record_id' => TEN_RECORD],
        'sent_at' => now(), 'completed_at' => now(), 'recipient_name' => 'שמרית נרקיס',
    ]);
    $this->return = FireberryReturn::query()->create([
        'fill_link_id' => $this->link->id, 'partner_connection_id' => $this->connection->id, 'object_type' => 1, 'record_id' => TEN_RECORD,
        'targets' => [['target' => 'self', 'object_type' => 1, 'record_id' => TEN_RECORD, 'fields' => [
            ['fb_field' => 'telephone1', 'fb_type' => 'telephone', 'label' => 'טלפון', 'value' => '0501234567', 'display' => '050-1234567', 'action' => 'pending'],
        ]]],
        'status' => FireberryReturn::STATUS_PENDING, 'file_status' => 'skipped', 'note_status' => 'pending',
    ]);
});

function tenIdentity(PartnerConnection $connection, string $fireberryUserId, string $email, string $role, ?int $userId = null): FireberryIdentity
{
    return FireberryIdentity::query()->create([
        'partner_connection_id' => $connection->id, 'fireberry_user_id' => $fireberryUserId, 'email' => $email,
        'full_name' => $email, 'role' => $role, 'status' => 'active', 'user_id' => $userId, 'verified_at' => now(),
        'session_version' => 1,
    ]);
}

function tenHeaders(FireberryIdentity $identity): array
{
    $identity = $identity->fresh();
    $token = FireberrySessionTokens::fromConfig()->mint($identity, $identity->connection)['token'];

    return ['Origin' => TEN_ORIGIN, 'X-Formy-Fireberry' => '1', FireberrySessionTokens::HEADER => $token];
}

function tenRefresh(string $cookie)
{
    return test()->withHeaders(['Origin' => TEN_ORIGIN, 'X-Formy-Fireberry' => '1'])
        ->withCredentials()->withUnencryptedCookie(FireberryRefreshTokens::cookieName(), $cookie)
        ->postJson('/fireberry/v1/session/refresh', ['org_id' => TEN_ORG]);
}

/** The organization connects again, to `$workspace`, by `$owner`, as the connect flow leaves it. */
function tenReconnect(PartnerConnection $connection, Workspace $workspace, User $owner): FireberryIdentity
{
    PartnerConnection::query()->whereKey($connection->id)->update([
        'workspace_id' => $workspace->id, 'owner_user_id' => $owner->id, 'status' => 'verified',
        'disconnected_at' => null, 'verified_at' => now(),
    ]);

    return tenIdentity($connection->fresh(), 'c8c76ff8-1bb0-4c50-9357-c1bb1c884c18', $owner->email, 'owner', $owner->id);
}

it('ends everyone\'s access on disconnect, and a reconnection elsewhere sees none of the previous workspace', function () {
    $this->getJson('/fireberry/v1/returns/' . $this->return->id, tenHeaders($this->ownerIdentity))->assertOk();
    $ownerCookie = FireberryRefreshTokens::make()->issue($this->ownerIdentity)['token'];
    $senderCookie = FireberryRefreshTokens::make()->issue($this->senderIdentity)['token'];
    $oldSession = tenHeaders($this->senderIdentity);
    FireberryHandoff::query()->create([
        'user_id' => $this->ownerOne->id, 'fireberry_identity_id' => $this->ownerIdentity->id,
        'token_hash' => hash('sha256', 'handoff'), 'next_path' => '/home', 'expires_at' => now()->addMinute(),
    ]);

    $this->withHeaders(tenHeaders($this->ownerIdentity))->deleteJson('/fireberry/v1/connection')->assertOk();

    expect(FireberryIdentity::query()->where('partner_connection_id', $this->connection->id)->count())->toBe(0)
        ->and(FireberryRefreshToken::query()->count())->toBe(0)
        ->and(FireberryHandoff::query()->count())->toBe(0);

    $ownerTwo = $this->createUser(['email' => 'two@example.test', 'email_verified_at' => now()]);
    $workspaceTwo = $this->createUserWorkspace($ownerTwo);
    $newOwner = tenReconnect($this->connection, $workspaceTwo, $ownerTwo);
    $headers = tenHeaders($newOwner);

    // The previous workspace's answers and signed document are not there.
    $this->getJson('/fireberry/v1/returns/' . $this->return->id, $headers)->assertNotFound();
    $this->getJson('/fireberry/v1/returns/' . $this->return->id . '/file', $headers)->assertNotFound();
    $this->withHeaders($headers)->postJson('/fireberry/v1/returns/' . $this->return->id . '/claim')->assertNotFound();
    $this->withHeaders($headers)->postJson('/fireberry/v1/returns/' . $this->return->id . '/decisions', [
        'decisions' => [['target' => 'self', 'fb_field' => 'telephone1', 'decision' => 'keep']],
    ])->assertNotFound();
    expect($this->getJson('/fireberry/v1/activity', $headers)->assertOk()->json('requests'))->toBe([])
        ->and($this->getJson('/fireberry/v1/activity?status=needs_attention', $headers)->assertOk()->json('requests'))->toBe([])
        ->and($this->getJson('/fireberry/v1/records/1/' . TEN_RECORD, $headers)->assertOk()->json('requests'))->toBe([]);
    $state = $this->getJson('/fireberry/v1/state', $headers)->assertOk();
    expect($state->json('counts.open_returns'))->toBe(0)
        ->and($state->json('usage.sent'))->toBe(0);

    // Old sign-ins are gone: cookies and sessions alike.
    tenRefresh($ownerCookie)->assertUnauthorized();
    tenRefresh($senderCookie)->assertUnauthorized();
    $this->getJson('/fireberry/v1/state', $oldSession)->assertUnauthorized();

    // Nobody holds an earlier role.
    expect(FireberryIdentity::query()->where('partner_connection_id', $this->connection->id)->whereIn('role', ['owner', 'editor'])->pluck('id')->all())
        ->toBe([$newOwner->id]);
});

it('never writes the previous workspace\'s answers with the new workspace\'s token', function () {
    Http::fake();
    $this->withHeaders(tenHeaders($this->ownerIdentity))->deleteJson('/fireberry/v1/connection')->assertOk();
    $ownerTwo = $this->createUser(['email' => 'two@example.test', 'email_verified_at' => now()]);
    $workspaceTwo = $this->createUserWorkspace($ownerTwo);
    $newOwner = tenReconnect($this->connection, $workspaceTwo, $ownerTwo);
    FireberryCredential::query()->updateOrCreate(['partner_connection_id' => $this->connection->id], [
        'token' => 'new-workspace-token', 'token_fingerprint' => hash('sha256', 'new-workspace-token'),
        'status' => FireberryCredential::STATUS_VALID, 'revoked_at' => null, 'connected_by_identity_id' => $newOwner->id,
    ]);
    $run = fn (FireberryReturn $return) => (new FireberryWriteBackJob($return->id))->withFakeQueueInteractions()->handle(app(FireberryWriteBack::class));
    // Even as if a manager of the new connection had sent it (deleting the
    // old identities already stops their sends from being written).
    $this->link->forceFill(['sent_by_fireberry_identity_id' => $newOwner->id])->save();

    $run($this->return);

    Http::assertNothingSent();
    expect($this->return->fresh()->status)->toBe(FireberryReturn::STATUS_PENDING)
        ->and($this->return->fresh()->attempts)->toBe(0);

    // The same job does write an answer sent from the new workspace.
    $ownLink = $this->link->replicate(['token_hash'])->forceFill([
        'id' => (string) Str::ulid(), 'workspace_id' => $workspaceTwo->id, 'token_hash' => FillLink::hashToken(Str::random(32)),
        'form_id' => $this->createForm($ownerTwo, $workspaceTwo)->id, 'sent_by_fireberry_identity_id' => $newOwner->id,
    ]);
    $ownLink->save();
    $own = $this->return->replicate()->forceFill(['fill_link_id' => $ownLink->id]);
    $own->save();

    $run($own);

    Http::assertSent(fn ($request) => str_contains($request->url(), '/api/'));
    expect($own->fresh()->attempts)->toBe(1);
});

it('finds the answers again when the organization reconnects to the workspace they came from', function () {
    $this->withHeaders(tenHeaders($this->ownerIdentity))->deleteJson('/fireberry/v1/connection')->assertOk();
    $this->getJson('/fireberry/v1/returns/' . $this->return->id, tenHeaders(tenReconnect($this->connection, $this->workspaceOne, $this->ownerOne)))
        ->assertOk();
});

it('gives someone who left the workspace a sender\'s access, never their earlier role', function () {
    $former = $this->createUser(['email' => 'former@example.test', 'email_verified_at' => now()]);
    $editor = tenIdentity($this->connection, 'd9d87009-2cc1-4d61-a468-d2cc2d995d29', 'former@example.test', 'editor', $former->id);

    $start = $this->withHeaders(['Origin' => TEN_ORIGIN, 'X-Formy-Fireberry' => '1'])->postJson('/fireberry/v1/connect/start', [
        'org_id' => TEN_ORG, 'user_id' => $editor->fireberry_user_id, 'full_name' => 'Former Editor', 'email' => 'former@example.test',
    ])->assertCreated();
    $code = null;
    Mail::assertSent(FireberryConnectCodeMail::class, function (FireberryConnectCodeMail $mail) use (&$code) {
        $code = $mail->code;

        return true;
    });

    $this->withHeaders(['Origin' => TEN_ORIGIN, 'X-Formy-Fireberry' => '1'])->postJson('/fireberry/v1/connect/verify', [
        'attempt_id' => $start->json('attempt_id'), 'code' => $code,
    ])->assertOk()->assertJsonPath('identity.role', 'sender');

    expect($editor->fresh()->role)->toBe('sender');
});

it('locks the connection row before anything else when it disconnects, as every sign-in does', function () {
    $statements = [];
    \Illuminate\Support\Facades\Event::listen(\Illuminate\Database\Events\TransactionBeginning::class, function () use (&$statements) {
        $statements[] = 'BEGIN';
    });
    \Illuminate\Support\Facades\DB::listen(function ($query) use (&$statements) {
        $statements[] = strtolower($query->sql);
    });

    $this->withHeaders(tenHeaders($this->ownerIdentity))->deleteJson('/fireberry/v1/connection')->assertOk();

    // The disconnect's transaction: the one that revokes the token.
    $revoke = collect($statements)->search(fn (string $sql) => str_starts_with($sql, 'update "fireberry_credentials"'));
    $begin = collect(array_slice($statements, 0, $revoke))->keys()->filter(fn ($i) => $statements[$i] === 'BEGIN')->last();
    expect($begin)->not->toBeNull()
        ->and($statements[$begin + 1])->toStartWith('select * from "partner_connections" where "partner_connections"."id" = ?');
});

it('gives a read-only guest of the workspace a sender\'s access, never an editor\'s', function () {
    $guest = $this->createUser(['email' => 'guest@example.test', 'email_verified_at' => now()]);
    $this->workspaceOne->users()->attach($guest->id, ['role' => 'readonly']);
    $colleague = $this->createUser(['email' => 'colleague@example.test', 'email_verified_at' => now()]);
    $this->workspaceOne->users()->attach($colleague->id, ['role' => 'user']);

    $join = function (string $userId, string $email) {
        $start = $this->withHeaders(['Origin' => TEN_ORIGIN, 'X-Formy-Fireberry' => '1'])->postJson('/fireberry/v1/connect/start', [
            'org_id' => TEN_ORG, 'user_id' => $userId, 'full_name' => $email, 'email' => $email,
        ])->assertCreated();
        $code = null;
        Mail::assertSent(FireberryConnectCodeMail::class, function (FireberryConnectCodeMail $mail) use (&$code) {
            $code = $mail->code;

            return true;
        });

        return $this->withHeaders(['Origin' => TEN_ORIGIN, 'X-Formy-Fireberry' => '1'])->postJson('/fireberry/v1/connect/verify', [
            'attempt_id' => $start->json('attempt_id'), 'code' => $code,
        ])->assertOk();
    };

    $join('e1e98119-3dd8-4e72-b579-e3dd3e0a6e3a', 'guest@example.test')
        ->assertJsonPath('identity.role', 'sender')->assertJsonPath('status', 'connected');
    Mail::fake();
    $join('f2f09220-4ee9-4f83-c68a-f4ee4f1b7f4b', 'colleague@example.test')->assertJsonPath('identity.role', 'editor');
});

/*
| Scopes another filter happens to mask today, pinned on their own: each of
| these tests fails if its scope is dropped, whatever else still filters.
*/

/** A completed request and its pending return, sent from `$workspace` through this connection. */
function tenForeignReturn(PartnerConnection $connection, Workspace $workspace, User $owner, array $attributes = []): FireberryReturn
{
    $form = test()->createForm($owner, $workspace);
    $link = FillLink::query()->create([
        'form_id' => $form->id, 'workspace_id' => $workspace->id, 'token_hash' => FillLink::hashToken(Str::random(32)),
        'status' => FillLink::STATUS_COMPLETED, 'channel' => 'copy', 'is_test' => false, 'expires_at' => now()->addDays(30),
        'external_partner' => 'fireberry', 'external_record_id' => TEN_RECORD, 'partner_connection_id' => $connection->id,
        'sent_at' => now(), 'completed_at' => now(),
    ]);

    return FireberryReturn::query()->create(array_merge([
        'fill_link_id' => $link->id, 'partner_connection_id' => $connection->id, 'object_type' => 1, 'record_id' => TEN_RECORD,
        'targets' => [], 'status' => FireberryReturn::STATUS_PENDING, 'file_status' => 'skipped', 'note_status' => 'pending',
    ], $attributes));
}

it('pins the needs-attention scope to the connected workspace', function () {
    $other = $this->createUserWorkspace($this->createUser());
    $foreign = tenForeignReturn($this->connection, $other, $this->ownerOne, ['status' => FireberryReturn::STATUS_NEEDS_APPROVAL]);

    $links = FireberryReturn::query()->needingAttention($this->connection->fresh())->pluck('fill_link_id')->all();

    expect($links)->toContain($this->link->id)
        ->and($links)->not->toContain($foreign->fill_link_id);
});

it('pins the token catch-up to returns of the connected workspace still awaiting write-back', function () {
    \Illuminate\Support\Facades\Queue::fake();
    Http::fake(['*' => Http::response(['success' => true, 'data' => [['crmuserid' => $this->ownerIdentity->fireberry_user_id, 'fullname' => 'תומר גל']]])]);
    $other = $this->createUserWorkspace($this->createUser());
    $foreign = tenForeignReturn($this->connection, $other, $this->ownerOne);
    $abandoned = tenForeignReturn($this->connection, $this->workspaceOne, $this->ownerOne, [
        'status' => FireberryReturn::STATUS_CLAIMED, 'claim_token_hash' => 'x', 'claim_expires_at' => now()->subMinute(),
    ]);
    $applied = tenForeignReturn($this->connection, $this->workspaceOne, $this->ownerOne, ['status' => FireberryReturn::STATUS_APPLIED]);

    $this->withHeaders(tenHeaders($this->ownerIdentity))->postJson('/fireberry/v1/token', ['token' => str_repeat('a', 36)])->assertCreated();

    $pushed = collect(\Illuminate\Support\Facades\Queue::pushed(FireberryWriteBackJob::class))->map(fn ($job) => $job->returnId)->sort()->values()->all();
    expect($pushed)->toBe(collect([$this->return->id, $abandoned->id])->sort()->values()->all())
        ->and($pushed)->not->toContain($foreign->id)
        ->and($pushed)->not->toContain($applied->id);
});

it('pins the trial recap to what the connected workspace sent', function () {
    config(['formy.pricing_enabled' => true]);
    $this->travelTo(\Illuminate\Support\Carbon::parse('2026-10-20 07:00:00', 'UTC'));
    // Only what is sent below counts: the request from the setup predates the trial.
    FillLink::query()->whereKey($this->link->id)->update(['created_at' => now()->subDays(30)]);
    \App\Service\Fireberry\Billing\PartnerTrialService::make()->start($this->connection->fresh());
    $this->travel(1)->hours();
    $other = $this->createUserWorkspace($this->createUser());
    // Sent through this organization's connection, but from another workspace.
    tenForeignReturn($this->connection, $other, $this->ownerOne);
    tenForeignReturn($this->connection, $other, $this->ownerOne);
    // Sent from the connected workspace.
    tenForeignReturn($this->connection, $this->workspaceOne, $this->ownerOne);
    $this->travel(9)->days();

    $this->artisan('fireberry:trial-recaps')->assertSuccessful();

    $sent = null;
    Mail::assertSent(\App\Mail\Fireberry\FireberryTrialRecapMail::class, function ($mail) use (&$sent) {
        $sent = $mail->stats['sent'];

        return $mail->stage === 'day10';
    });
    expect($sent)->toBe(1);
});
