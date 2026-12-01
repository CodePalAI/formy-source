<?php

use App\Enums\SettingsKey;
use App\Jobs\Fireberry\FireberryWriteBackJob;
use App\Mail\Fireberry\FireberryTrialRecapMail;
use App\Models\AdminAuditLog;
use App\Models\Fireberry\FireberryIdentity;
use App\Models\Fireberry\FireberryReturn;
use App\Models\Forms\FillLink;
use App\Models\Partners\PartnerConnection;
use App\Models\Setting;
use App\Service\Fireberry\Billing\PartnerTrialService;
use App\Service\Fireberry\FireberryAvailability;
use App\Service\Fireberry\FireberryPause;
use App\Service\Fireberry\Returns\FireberryWriteBack;
use App\Service\Plans\NativeEntitlementManifest;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;

/*
|--------------------------------------------------------------------------
| The runtime pause: Fireberry's fast stop
|--------------------------------------------------------------------------
|
| `php artisan fireberry:pause --on` closes every gate FIREBERRY_INTEGRATION_ENABLED
| closes, the same way, without a deploy and without touching the sealed
| native entitlement state. It fails closed, and nothing outside Fireberry
| ever asks it.
|
*/

const PAUSE_ORIGIN = 'https://1-22222222-3333-4444-5555-666666666666.apps.fireberry.com';
const PAUSE_ORG = '6faa241f-590b-47d8-bff9-9f61076c8ee2';

beforeEach(function () {
    config([
        'fireberry.enabled' => true,
        'fireberry.org_allowlist' => [],
        'fireberry.component_origins' => [PAUSE_ORIGIN],
        'opnform.admin_emails' => ['ops@formy.test'],
    ]);
    Mail::fake();
    Cache::forget(FireberryPause::CACHE_KEY);
    app()->forgetScopedInstances();
    $this->admin = $this->createUser(['email' => 'ops@formy.test', 'name' => 'Ops Person']);
});

function pauseHeaders(): array
{
    return ['Origin' => PAUSE_ORIGIN, 'X-Formy-Fireberry' => '1'];
}

function pauseRead(): void
{
    // The next read starts fresh, as a new request (or the next job) would.
    Cache::forget(FireberryPause::CACHE_KEY);
    app()->forgetScopedInstances();
}

function pauseConnection(): PartnerConnection
{
    return PartnerConnection::query()->create([
        'partner' => 'fireberry', 'external_org_id' => PAUSE_ORG, 'status' => 'verified',
        'session_version' => 1, 'test_completions' => 0,
    ]);
}

function pauseReturn(PartnerConnection $connection): FireberryReturn
{
    return FireberryReturn::query()->create([
        'fill_link_id' => (string) Str::ulid(), 'partner_connection_id' => $connection->id,
        'object_type' => 1, 'record_id' => '9b48a43f-1597-430e-a61d-f5a5921b376e', 'targets' => [],
        'status' => FireberryReturn::STATUS_PENDING,
    ]);
}

it('pauses and resumes from the command line, only under an admin, with a note, audited', function () {
    $this->artisan('fireberry:pause --status')->expectsOutputToContain('pause: off')->assertSuccessful();
    expect(Setting::query()->where('key', SettingsKey::FIREBERRY_PAUSED->value)->exists())->toBeFalse();

    $this->artisan('fireberry:pause --on --note=incident')->assertFailed();
    $this->createUser(['email' => 'someone@formy.test']);
    $this->artisan('fireberry:pause --on --by=someone@formy.test --note=incident')->assertFailed();
    $this->artisan('fireberry:pause --on --by=ops@formy.test')->assertFailed();
    $this->artisan('fireberry:pause --on --off --by=ops@formy.test --note=x')->assertFailed();
    expect(Setting::query()->where('key', SettingsKey::FIREBERRY_PAUSED->value)->exists())->toBeFalse();

    $this->artisan('fireberry:pause --on --by=ops@formy.test --note="answers look wrong"')
        ->expectsOutputToContain('pause: on')->assertSuccessful();
    pauseRead();
    expect(FireberryAvailability::enabled())->toBeFalse()
        ->and(FireberryPause::stored())->toMatchArray(['paused' => true, 'by' => 'ops@formy.test', 'note' => 'answers look wrong']);
    $audit = AdminAuditLog::query()->where('action', 'fireberry.pause')->sole();
    expect($audit->actor_id)->toBe($this->admin->id)
        ->and($audit->actor_email)->toBe('ops@formy.test')
        ->and($audit->created_at)->not->toBeNull()
        ->and($audit->summary)->toContain('answers look wrong')
        ->and($audit->meta['before'])->toBe(['paused' => false])
        ->and($audit->meta['after'])->toMatchArray(['paused' => true, 'by' => 'ops@formy.test', 'note' => 'answers look wrong'])
        ->and($audit->meta['via'])->toBe('artisan');

    // --status reads and changes nothing.
    $this->artisan('fireberry:pause --status')->expectsOutputToContain('pause: on')->assertSuccessful();
    expect(AdminAuditLog::query()->where('action', 'like', 'fireberry.%')->count())->toBe(1);

    $this->artisan('fireberry:pause --off --by=ops@formy.test --note=fixed')
        ->expectsOutputToContain('pause: off')->assertSuccessful();
    pauseRead();
    expect(FireberryAvailability::enabled())->toBeTrue()
        ->and(AdminAuditLog::query()->where('action', 'fireberry.resume')->sole()->summary)->toContain('fixed');
});

it('refuses component sessions exactly like the deployment switch', function () {
    $state = fn () => $this->withHeaders(pauseHeaders())->getJson('/fireberry/v1/state');
    $refresh = fn () => $this->withHeaders(pauseHeaders())->postJson('/fireberry/v1/session/refresh', ['refresh_token' => str_repeat('r', 64)]);

    config(['fireberry.enabled' => false]);
    $disabled = [$state()->status(), $state()->json(), $refresh()->status(), $refresh()->json()];
    expect($disabled[0])->toBe(503)->and($disabled[1]['code'])->toBe('fireberry.unavailable');

    config(['fireberry.enabled' => true]);
    FireberryPause::switch(true, $this->admin, 'test');
    pauseRead();
    expect([$state()->status(), $state()->json(), $refresh()->status(), $refresh()->json()])->toBe($disabled);
});

it('reaches every server within the cache window', function () {
    expect(FireberryPause::CACHE_SECONDS)->toBeLessThanOrEqual(60);
    expect(FireberryAvailability::enabled())->toBeTrue();

    // Another server's switch: the setting changes, this server's cache does not.
    Setting::set(SettingsKey::FIREBERRY_PAUSED, ['paused' => true, 'by' => 'ops@formy.test', 'at' => now()->toIso8601String(), 'note' => 'elsewhere']);
    app()->forgetScopedInstances();
    expect(FireberryAvailability::enabled())->toBeTrue();

    $this->travel(FireberryPause::CACHE_SECONDS + 1)->seconds();
    app()->forgetScopedInstances();
    expect(FireberryAvailability::enabled())->toBeFalse();
});

it('closes bootstrap and connect exactly like the deployment switch', function () {
    $bootstrap = fn () => $this->getJson('/fireberry/v1/bootstrap?org=' . PAUSE_ORG, pauseHeaders())->assertOk();
    $connect = fn () => $this->withHeaders(pauseHeaders())->postJson('/fireberry/v1/connect/start', [
        'org_id' => PAUSE_ORG, 'user_id' => 'a6a54dd6-9cfe-4a3e-9135-a9ffc3a662f6', 'full_name' => 'תומר גל', 'email' => 'tomer@example.test',
    ]);

    config(['fireberry.enabled' => false]);
    $disabledBootstrap = $bootstrap()->json();
    $disabledConnect = $connect()->assertStatus(503)->json();

    config(['fireberry.enabled' => true]);
    FireberryPause::switch(true, $this->admin, 'test');
    pauseRead();

    expect($bootstrap()->json())->toBe($disabledBootstrap)
        ->and($bootstrap()->json('reason'))->toBe('unavailable');
    expect($connect()->assertStatus(503)->json())->toBe($disabledConnect);
    Mail::assertNothingSent();
});

it('defers background write-back while paused, as the switch does, and resuming hands it back', function () {
    Http::fake();
    $connection = pauseConnection();
    $return = pauseReturn($connection);
    $run = function () use ($return): FireberryWriteBackJob {
        $job = (new FireberryWriteBackJob($return->id))->withFakeQueueInteractions();
        $job->handle(app(FireberryWriteBack::class));

        return $job;
    };

    config(['fireberry.enabled' => false]);
    $run()->assertReleased(900);

    config(['fireberry.enabled' => true]);
    FireberryPause::switch(true, $this->admin, 'test');
    pauseRead();
    $run()->assertReleased(900);

    expect($return->fresh()->status)->toBe(FireberryReturn::STATUS_PENDING);
    Http::assertNothingSent();

    // A long pause can outlast the job's retries; resuming dispatches every
    // open return again, so none is left behind.
    Queue::fake();
    $result = FireberryPause::switch(false, $this->admin, 'back');
    expect($result['redispatched'])->toBe(1);
    Queue::assertPushed(FireberryWriteBackJob::class, fn (FireberryWriteBackJob $job) => $job->returnId === $return->id);
});

it('sends no trial recap while paused, and one still due goes out once it is back', function () {
    config(['formy.pricing_enabled' => true]);
    $this->travelTo(Carbon::parse('2026-10-20 07:00:00', 'UTC'));
    $owner = $this->createUser(['email' => 'owner@example.test', 'email_verified_at' => now()]);
    $workspace = $this->createUserWorkspace($owner);
    $connection = PartnerConnection::query()->create([
        'partner' => 'fireberry', 'external_org_id' => PAUSE_ORG, 'workspace_id' => $workspace->id,
        'owner_user_id' => $owner->id, 'status' => 'verified', 'session_version' => 1, 'test_completions' => 0,
    ]);
    PartnerTrialService::make()->start($connection);
    $this->travel(9)->days();

    FireberryPause::switch(true, $this->admin, 'test');
    pauseRead();
    $this->artisan('fireberry:trial-recaps')->expectsOutputToContain('no recaps')->assertSuccessful();
    Mail::assertNothingSent();

    FireberryPause::switch(false, $this->admin, 'back');
    pauseRead();
    $this->artisan('fireberry:trial-recaps')->assertSuccessful();
    Mail::assertSent(FireberryTrialRecapMail::class, fn ($mail) => $mail->stage === 'day10');
});

it('fails closed when the switch cannot be read, and nothing outside Fireberry notices', function () {
    $owner = $this->createUser(['email' => 'owner@example.test', 'email_verified_at' => now()]);
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace, ['visibility' => 'public']);
    $token = str_repeat('A', 32);
    FillLink::query()->create([
        'form_id' => $form->id, 'workspace_id' => $workspace->id, 'token_hash' => FillLink::hashToken($token),
        'status' => 'sent', 'channel' => 'link', 'is_test' => false, 'expires_at' => now()->addDays(30),
    ]);

    DB::statement('ALTER TABLE settings RENAME TO settings_unreadable');
    pauseRead();

    expect(FireberryAvailability::enabled())->toBeFalse();
    $this->getJson('/fireberry/v1/bootstrap?org=' . PAUSE_ORG, pauseHeaders())
        ->assertOk()->assertJsonPath('available', false)->assertJsonPath('reason', 'unavailable');

    $this->postJson('/fill/' . $token . '/open')->assertOk()->assertJsonPath('form_slug', $form->slug);
    $this->postJson(route('forms.answer', $form->slug), [
        'expected_form_revision' => $form->fresh()->definition_revision,
    ])->assertSuccessful();

    DB::statement('ALTER TABLE settings_unreadable RENAME TO settings');
});

it('never touches the sealed entitlement state', function () {
    $fingerprint = app(NativeEntitlementManifest::class)->fingerprint();

    FireberryPause::switch(true, $this->admin, 'test');
    pauseRead();
    expect(app(NativeEntitlementManifest::class)->fingerprint())->toBe($fingerprint);
});

it('closes every other way in while paused: resend, finish, popup exchange and approval', function () {
    $attempt = fn (array $attributes) => \App\Models\Fireberry\FireberryConnectAttempt::query()->create(array_merge([
        'fireberry_org_id' => PAUSE_ORG, 'fireberry_user_id' => 'a6a54dd6-9cfe-4a3e-9135-a9ffc3a662f6',
        'email' => 'ops@formy.test', 'full_name' => 'Ops Person', 'expires_at' => now()->addMinutes(10),
    ], $attributes));
    $state = str_repeat('s', \App\Models\Fireberry\FireberryConnectAttempt::STATE_LENGTH);
    $code = $attempt(['method' => 'code', 'status' => 'pending']);
    $finishToken = str_repeat('f', \App\Models\Fireberry\FireberryConnectAttempt::STATE_LENGTH);
    $finishing = $attempt(['method' => 'code', 'status' => 'approved', 'state_hash' => \App\Models\Fireberry\FireberryConnectAttempt::hashState($finishToken), 'approved_at' => now()]);
    $popup = $attempt(['method' => 'popup', 'status' => 'pending', 'state_hash' => \App\Models\Fireberry\FireberryConnectAttempt::hashState($state), 'opener_origin' => PAUSE_ORIGIN]);
    $workspace = $this->createUserWorkspace($this->admin);

    FireberryPause::switch(true, $this->admin, 'test');
    pauseRead();
    Mail::fake();

    $this->withHeaders(pauseHeaders())->postJson('/fireberry/v1/connect/resend', ['attempt_id' => $code->id])
        ->assertStatus(503)->assertJsonPath('code', 'fireberry.unavailable');
    Mail::assertNothingSent();
    $this->withHeaders(pauseHeaders())->postJson('/fireberry/v1/connect/finish', ['attempt_id' => $finishing->id, 'finish_token' => $finishToken, 'workspace_id' => $workspace->id])
        ->assertStatus(503)->assertJsonPath('code', 'fireberry.unavailable');
    $this->getJson('/fireberry/v1/link-requests/' . $state)->assertStatus(503)->assertJsonPath('code', 'fireberry.unavailable');
    $this->actingAsUser($this->admin);
    $this->postJson('/fireberry/v1/link-requests/' . $state . '/approve', ['workspace_id' => $workspace->id])
        ->assertStatus(503)->assertJsonPath('code', 'fireberry.unavailable');
    expect($popup->fresh()->status)->toBe('pending');

    // An approval given just before the pause still cannot be exchanged during it.
    $popup->forceFill(['status' => 'approved', 'approved_by' => $this->admin->id, 'workspace_id' => $workspace->id, 'exchange_hash' => \App\Models\Fireberry\FireberryConnectAttempt::hashState($exchange = str_repeat('e', \App\Models\Fireberry\FireberryConnectAttempt::STATE_LENGTH))])->save();
    $this->withHeaders(pauseHeaders())->postJson('/fireberry/v1/connect/popup/exchange', ['attempt_id' => $popup->id, 'state' => $state, 'code' => $exchange])
        ->assertStatus(503)->assertJsonPath('code', 'fireberry.unavailable');
    expect(FireberryIdentity::query()->count())->toBe(0);
});

it('records the switch before making it, and makes none it cannot record', function () {
    $order = [];
    DB::listen(function ($query) use (&$order) {
        if (str_contains($query->sql, 'admin_audit_logs')) {
            $order[] = 'audit';
        } elseif (str_contains($query->sql, '"settings"') && ! str_starts_with(strtolower($query->sql), 'select')) {
            $order[] = 'switch';
        }
    });
    $this->artisan('fireberry:pause --on --by=ops@formy.test --note=incident')->assertSuccessful();
    expect(array_values(array_unique($order)))->toBe(['audit', 'switch']);

    // The audit cannot be written: nothing changes.
    DB::statement('ALTER TABLE admin_audit_logs RENAME TO admin_audit_logs_unwritable');
    $this->artisan('fireberry:pause --off --by=ops@formy.test --note=fixed')->expectsOutputToContain('Nothing changed')->assertFailed();
    DB::statement('ALTER TABLE admin_audit_logs_unwritable RENAME TO admin_audit_logs');
    expect(FireberryPause::stored()['paused'])->toBeTrue();
});

it('records and makes the switch together, or neither', function () {
    $failing = true;
    // The audit row is written, then the switch itself fails.
    DB::listen(function ($query) use (&$failing) {
        if ($failing && str_contains($query->sql, '"settings"') && ! str_starts_with(strtolower($query->sql), 'select')) {
            $failing = false;
            throw new RuntimeException('settings unwritable');
        }
    });

    $this->artisan('fireberry:pause --on --by=ops@formy.test --note=incident');

    expect($failing)->toBeFalse()
        ->and(AdminAuditLog::query()->where('action', 'like', 'fireberry.%')->count())->toBe(0)
        ->and(FireberryPause::stored()['paused'])->toBeFalse();
});
