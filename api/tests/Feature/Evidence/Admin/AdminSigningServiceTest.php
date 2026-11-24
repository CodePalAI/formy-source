<?php

declare(strict_types=1);

use App\Mail\Evidence\Admin\EvidenceAdminAlertMail;
use App\Models\AdminAuditLog;
use App\Models\AdminSecurityKey;
use App\Models\Evidence\EvidenceControlChange;
use App\Models\Evidence\EvidenceRequest;
use App\Models\Evidence\EvidenceStepUp;
use App\Models\Evidence\EvidenceStatusNotice;
use App\Models\User;
use App\Services\Evidence\Alerts\EvidenceAlerts;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Plane\FakeEvidencePlane;
use App\Services\Evidence\Plane\PlaneException;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;
use Laragear\TwoFactor\Models\TwoFactorAuthentication;
use Tests\Support\Evidence\WebAuthnTestAuthenticator;

beforeEach(function () {
    config([
        'opnform.admin_emails' => ['admin@example.test'],
        'evidence.enabled' => true,
        'evidence.environment' => 'development',
        'evidence.plane_driver' => 'fake',
        'evidence.webauthn.rp_id' => 'example.test',
        'evidence.webauthn.rp_name' => 'Formy Test',
        'evidence.webauthn.allowed_origins' => ['https://example.test'],
        'evidence.alert_emails' => ['ops@example.test'],
        'evidence.binding.secret' => str_repeat('a', 32),
        'evidence.change_delay_hours' => 24,
    ]);
    Mail::fake();
});

function adminUser(array $attributes = []): User
{
    return User::factory()->create(array_merge(['email' => 'admin@example.test', 'password' => Hash::make('correct-password')], $attributes));
}

function emergencyUser(): User
{
    config(['evidence.emergency_contacts' => ['backup@example.test']]);
    $user = User::factory()->create(['email' => 'backup@example.test', 'password' => Hash::make('correct-password')]);
    TwoFactorAuthentication::factory()->for($user, 'authenticatable')->create(['enabled_at' => now()]);

    return $user;
}


function apiAs(User $user): \Tests\TestCase
{
    return test()->withToken(auth()->login($user));
}

function grantSecurityKey(User $user, ?WebAuthnTestAuthenticator $authenticator = null): WebAuthnTestAuthenticator
{
    $authenticator ??= new WebAuthnTestAuthenticator();
    $user->refresh();
    apiAs($user)
        ->postJson('/admin/signing-service/security-keys/options', ['password' => 'correct-password'])
        ->assertOk();
    $optionsResponse = test()->postJson('/admin/signing-service/security-keys/options', ['password' => 'correct-password'])->json();
    $attestation = $authenticator->attestation($optionsResponse['options']['challenge'], 'https://example.test', 'example.test');
    test()->postJson('/admin/signing-service/security-keys', [
        'challenge_id' => $optionsResponse['challenge_id'],
        'name' => 'Primary key',
        'credential' => $attestation,
    ])->assertCreated();

    return $authenticator;
}

function webauthnStepUp(User $user, WebAuthnTestAuthenticator $authenticator, string $purpose, array $payload): string
{
    $options = apiAs($user)->postJson('/admin/signing-service/step-up/options', ['purpose' => $purpose, 'payload' => $payload])->assertOk()->json();
    $assertion = $authenticator->assertion($options['options']['challenge'], 'https://example.test', 'example.test');

    return test()->postJson('/admin/signing-service/step-up/verify', ['challenge_id' => $options['challenge_id'], 'credential' => $assertion])->assertOk()->json('step_up_id');
}

function stepUpRow(User $user, string $purpose, array $body, ?Carbon\CarbonInterface $expiresAt = null): EvidenceStepUp
{
    $copy = $body;
    unset($copy['step_up_id']);

    return EvidenceStepUp::query()->create([
        'user_id' => $user->id,
        'purpose' => $purpose,
        'payload_digest' => Digest::ofValue($copy),
        'verified_at' => now(),
        'expires_at' => $expiresAt ?? now()->addMinutes(5),
        'ip_address' => '127.0.0.1',
        'user_agent' => 'test',
    ]);
}

function makeEvidenceRequest(array $attributes = []): EvidenceRequest
{
    return EvidenceRequest::query()->create(array_merge([
        'workspace_id' => 1,
        'form_id' => 1,
        'form_submission_id' => null,
        'profile' => EvidenceRequest::PROFILE_PROTECTED,
        'environment' => 'development',
        'status' => EvidenceRequest::STATUS_ATTENTION_REQUIRED,
        'purpose_code' => 'business_agreement',
        'allowlist_version' => 'allowlist/v1',
        'signer_capacity' => 'self',
        'attempts' => 0,
    ], $attributes));
}

it('has the required middleware on every signing-service route', function () {
    foreach (Route::getRoutes() as $route) {
        if (! str_starts_with($route->uri(), 'admin/signing-service')) {
            continue;
        }
        $middleware = $route->gatherMiddleware();
        expect($middleware)->toContain('auth:api', 'evidence.operator', 'evidence.no-impersonation')
            ->and(collect($middleware)->contains(fn (string $m): bool => $m === ThrottleRequests::class.':formy.admin' || $m === 'throttle:formy.admin'))->toBeTrue($route->uri());
    }
});

it('I-16 registers a real WebAuthn key and verifies a real assertion with standard options JSON', function () {
    $user = adminUser();
    TwoFactorAuthentication::factory()->for($user, 'authenticatable')->create(['enabled_at' => now()]);
    $authenticator = new WebAuthnTestAuthenticator();

    $options = apiAs($user)->postJson('/admin/signing-service/security-keys/options', ['password' => 'correct-password'])->assertOk()->json();
    expect($options['options'])->toHaveKeys(['rp', 'user', 'challenge', 'pubKeyCredParams', 'excludeCredentials'])
        ->and($options['options']['user']['id'])->toBeString()
        ->and($options['options']['authenticatorSelection']['userVerification'])->toBe('required')
        ->and($options['options']['pubKeyCredParams'])->toContain(['type' => 'public-key', 'alg' => -7]);

    $this->postJson('/admin/signing-service/security-keys', [
        'challenge_id' => $options['challenge_id'],
        'name' => 'Primary key',
        'credential' => $authenticator->attestation($options['options']['challenge'], 'https://example.test', 'example.test'),
    ])->assertCreated();

    $payload = ['reason_code' => 'drill', 'note' => 'testing pause'];
    $stepUpId = webauthnStepUp($user, $authenticator, EvidenceStepUp::PURPOSE_PAUSE, $payload);
    expect($stepUpId)->toBeString()
        ->and(AdminSecurityKey::query()->first()->sign_count)->toBe(1);
});

it('I-16 rejects missing expired consumed other-purpose and other-payload step-ups and consumes atomically once', function () {
    $user = adminUser();
    $body = ['reason_code' => 'drill', 'note' => 'pause note'];

    apiAs($user)->postJson('/admin/signing-service/pause', $body)->assertForbidden()->assertJson(['code' => 'step_up_required']);

    $expired = stepUpRow($user, EvidenceStepUp::PURPOSE_PAUSE, $body, now()->subSecond());
    $this->postJson('/admin/signing-service/pause', $body + ['step_up_id' => $expired->id])->assertForbidden()->assertJson(['code' => 'step_up_required']);

    $consumed = stepUpRow($user, EvidenceStepUp::PURPOSE_PAUSE, $body);
    $consumed->forceFill(['consumed_at' => now()])->save();
    $this->postJson('/admin/signing-service/pause', $body + ['step_up_id' => $consumed->id])->assertForbidden()->assertJson(['code' => 'step_up_required']);

    $otherPurpose = stepUpRow($user, EvidenceStepUp::PURPOSE_RESUME, $body);
    $this->postJson('/admin/signing-service/pause', $body + ['step_up_id' => $otherPurpose->id])->assertForbidden()->assertJson(['code' => 'step_up_required']);

    $valid = stepUpRow($user, EvidenceStepUp::PURPOSE_PAUSE, $body);
    $this->postJson('/admin/signing-service/pause', ['reason_code' => 'other', 'note' => 'pause note', 'step_up_id' => $valid->id])->assertForbidden()->assertJson(['code' => 'step_up_required']);

    $single = stepUpRow($user, EvidenceStepUp::PURPOSE_PAUSE, $body);
    $this->postJson('/admin/signing-service/pause', $body + ['step_up_id' => $single->id])->assertOk();
    $this->postJson('/admin/signing-service/pause', $body + ['step_up_id' => $single->id])->assertForbidden()->assertJson(['code' => 'step_up_required']);
});

it('I-16 rejects counter regression and alerts', function () {
    $user = adminUser();
    TwoFactorAuthentication::factory()->for($user, 'authenticatable')->create(['enabled_at' => now()]);
    $authenticator = grantSecurityKey($user);

    webauthnStepUp($user, $authenticator, EvidenceStepUp::PURPOSE_PAUSE, ['reason_code' => 'drill', 'note' => 'one']);
    $options = $this->postJson('/admin/signing-service/step-up/options', ['purpose' => EvidenceStepUp::PURPOSE_PAUSE, 'payload' => ['reason_code' => 'drill', 'note' => 'two']])->assertOk()->json();
    $assertion = $authenticator->assertion($options['options']['challenge'], 'https://example.test', 'example.test', 1);
    $this->postJson('/admin/signing-service/step-up/verify', ['challenge_id' => $options['challenge_id'], 'credential' => $assertion])->assertForbidden()->assertJson(['code' => 'step_up_required']);
    Mail::assertQueued(EvidenceAdminAlertMail::class, fn (EvidenceAdminAlertMail $mail) => $mail->code === 'security_key_counter_regression');
});

it('audits a bad assertion response once and increments the failure counter once', function () {
    $user = adminUser();
    TwoFactorAuthentication::factory()->for($user, 'authenticatable')->create(['enabled_at' => now()]);
    $authenticator = grantSecurityKey($user);

    Cache::forget('evidence:step-up:failures:'.$user->id);
    $options = $this->postJson('/admin/signing-service/step-up/options', ['purpose' => EvidenceStepUp::PURPOSE_PAUSE, 'payload' => ['reason_code' => 'drill']])->assertOk()->json();

    $this->postJson('/admin/signing-service/step-up/verify', [
        'challenge_id' => $options['challenge_id'],
        'credential' => $authenticator->attestation($options['options']['challenge'], 'https://example.test', 'example.test'),
    ])->assertForbidden()->assertJson(['code' => 'step_up_required']);

    expect(Cache::get('evidence:step-up:failures:'.$user->id))->toBe(1)
        ->and(AdminAuditLog::query()->where('action', 'evidence.step_up.refused')->where('meta->reason', 'bad_assertion_response')->count())->toBe(1)
        ->and(AdminAuditLog::query()->where('action', 'evidence.step_up.refused')->count())->toBe(1);
});

it('rejects floats before digesting step-up payloads and changes', function () {
    $user = adminUser();
    apiAs($user)->postJson('/admin/signing-service/step-up/options', ['purpose' => 'pause', 'payload' => ['bad' => 1.1]])->assertUnprocessable()->assertJsonValidationErrors('payload.bad');
    $this->postJson('/admin/signing-service/changes', ['action' => 'key_change', 'scope' => [], 'parameters' => ['bad' => 1.1]])->assertUnprocessable()->assertJsonValidationErrors('parameters.bad');
});

it('refuses body step-ups when the submitted JSON includes unapproved extra keys', function () {
    $user = adminUser();

    $pause = ['reason_code' => 'drill', 'note' => 'approved'];
    apiAs($user)->postJson('/admin/signing-service/pause', $pause + ['extra' => 'not-approved', 'step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_PAUSE, $pause)->id])->assertForbidden()->assertJson(['code' => 'step_up_required']);
    $this->postJson('/admin/signing-service/pause', $pause + ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_PAUSE, $pause)->id])->assertOk();


    $hold = ['scope_type' => 'workspace', 'scope_ref' => '42', 'reason_code' => 'litigation', 'note' => 'hold note'];
    $this->postJson('/admin/signing-service/holds', $hold + ['extra' => 'not-approved', 'step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_HOLD_PLACE, $hold)->id])->assertForbidden()->assertJson(['code' => 'step_up_required']);
    $this->postJson('/admin/signing-service/holds', $hold + ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_HOLD_PLACE, $hold)->id])->assertCreated();

    $notice = ['level' => 'info', 'message_he' => 'בדיקה', 'message_en' => 'approved'];
    $this->postJson('/admin/signing-service/notices', $notice + ['extra' => 'not-approved', 'step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_NOTICE_POST, $notice)->id])->assertForbidden()->assertJson(['code' => 'step_up_required']);
    $this->postJson('/admin/signing-service/notices', $notice + ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_NOTICE_POST, $notice)->id])->assertCreated();

    $this->getJson('/admin/signing-service/incident-notice')->assertOk();
    $incident = ['sent_via' => 'email', 'reference' => 'INC-1'];
    $this->postJson('/admin/signing-service/incident-notice/mark-sent', $incident + ['extra' => 'not-approved', 'step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_INCIDENT_MARK_SENT, $incident)->id])->assertForbidden()->assertJson(['code' => 'step_up_required']);
    $this->postJson('/admin/signing-service/incident-notice/mark-sent', $incident + ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_INCIDENT_MARK_SENT, $incident)->id])->assertOk();
});

it('I-17 enforces delayed changes, emergency execution, tamper failure and expiry', function () {
    $user = adminUser();

    $change = apiAs($user)->postJson('/admin/signing-service/changes', ['action' => 'key_change', 'scope' => [], 'parameters' => ['kid' => 'next']])->assertCreated()->json();
    $approve = stepUpRow($user, EvidenceStepUp::PURPOSE_CHANGE_APPROVE, ['id' => $change['id'], 'payload_digest' => $change['payload_digest']]);
    $this->postJson("/admin/signing-service/changes/{$change['id']}/approve", ['step_up_id' => $approve->id])->assertOk()->assertJsonPath('status', 'approved');
    $execute = stepUpRow($user, EvidenceStepUp::PURPOSE_CHANGE_EXECUTE, ['id' => $change['id'], 'payload_digest' => $change['payload_digest']]);
    $this->postJson("/admin/signing-service/changes/{$change['id']}/execute", ['step_up_id' => $execute->id])->assertStatus(409)->assertJson(['code' => 'change_delayed']);
    $this->travel(25)->hours();
    $execute2 = stepUpRow($user, EvidenceStepUp::PURPOSE_CHANGE_EXECUTE, ['id' => $change['id'], 'payload_digest' => $change['payload_digest']]);
    $this->postJson("/admin/signing-service/changes/{$change['id']}/execute", ['step_up_id' => $execute2->id])->assertOk()->assertJsonPath('status', 'executed');

    $emergency = $this->postJson('/admin/signing-service/changes', ['action' => 'trust_change', 'scope' => [], 'parameters' => [], 'emergency_reason' => 'urgent owner approved emergency'])->assertCreated()->json();
    Mail::assertQueued(EvidenceAdminAlertMail::class, fn (EvidenceAdminAlertMail $mail) => $mail->code === 'change_emergency');
    $this->postJson("/admin/signing-service/changes/{$emergency['id']}/approve", ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_CHANGE_APPROVE, ['id' => $emergency['id'], 'payload_digest' => $emergency['payload_digest']])->id])->assertOk();
    $this->postJson("/admin/signing-service/changes/{$emergency['id']}/execute", ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_CHANGE_EXECUTE, ['id' => $emergency['id'], 'payload_digest' => $emergency['payload_digest']])->id])->assertOk()->assertJsonPath('status', 'executed');

    $tampered = $this->postJson('/admin/signing-service/changes', ['action' => 'policy_change', 'scope' => [], 'parameters' => ['a' => 'b']])->assertCreated()->json();
    $model = EvidenceControlChange::find($tampered['id']);
    $model->forceFill(['parameters' => ['a' => 'changed']])->save();
    $this->postJson("/admin/signing-service/changes/{$tampered['id']}/approve", ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_CHANGE_APPROVE, ['id' => $tampered['id'], 'payload_digest' => $tampered['payload_digest']])->id])->assertOk()->assertJsonPath('status', 'failed');

    $expired = EvidenceControlChange::query()->create(['action' => 'key_change', 'scope' => [], 'parameters' => [], 'payload_digest' => Digest::ofValue(['action' => 'key_change', 'parameters' => [], 'scope' => []]), 'safety_direction' => 'reducing', 'status' => 'approved', 'proposed_by' => $user->id, 'approvers' => [], 'required_approvals' => 1, 'not_before' => now()->subDays(8), 'expires_at' => now()->subDay()]);
    $this->getJson('/admin/signing-service/changes')->assertOk();
    expect($expired->fresh()->status)->toBe('expired');
});

it('G09 F1 refuses hold-release proposals and legacy approved releases with operator_required', function () {
    $user = adminUser();
    $hold = app(\App\Services\Evidence\Holds\HoldRegistry::class)->place(['type' => 'workspace', 'ref' => '7'], 'litigation', null, ['id' => 'user:'.$user->id, 'role' => 'admin', 'display' => 'Admin']);
    apiAs($user)->postJson('/admin/signing-service/changes', ['action' => 'release_hold', 'scope' => ['hold_id' => $hold->id], 'parameters' => [], 'emergency_reason' => 'owner approved emergency release'])
        ->assertStatus(409)
        ->assertJson(['code' => 'operator_required', 'message' => __('evidence_admin.errors.operator_required')]);
    expect(EvidenceControlChange::query()->where('action', 'release_hold')->exists())->toBeFalse();

    // A release proposed and approved before the G09 review can no longer run.
    $scope = ['hold_id' => $hold->id];
    $legacy = EvidenceControlChange::query()->create([
        'action' => EvidenceControlChange::ACTION_RELEASE_HOLD,
        'scope' => $scope,
        'parameters' => [],
        'payload_digest' => Digest::ofValue(['action' => EvidenceControlChange::ACTION_RELEASE_HOLD, 'parameters' => [], 'scope' => $scope]),
        'safety_direction' => 'reducing',
        'status' => EvidenceControlChange::STATUS_APPROVED,
        'proposed_by' => $user->id,
        'approvers' => [['user_id' => $user->id, 'at' => now()->toJSON()]],
        'required_approvals' => 1,
        'not_before' => now()->subDay(),
        'expires_at' => now()->addDays(6),
    ]);
    $this->postJson("/admin/signing-service/changes/{$legacy->id}/execute", ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_CHANGE_EXECUTE, ['id' => $legacy->id, 'payload_digest' => $legacy->payload_digest])->id])
        ->assertStatus(409)
        ->assertJson(['code' => 'operator_required']);
    expect($legacy->fresh()->status)->toBe(EvidenceControlChange::STATUS_FAILED)
        ->and($legacy->fresh()->result)->toBe(['error' => 'operator_required'])
        ->and($hold->fresh()->released_at)->toBeNull()
        ->and(app(FakeEvidencePlane::class)->holds()[0]['released_at'])->toBeNull();
});

it('binds id-scoped step-ups to the exact target id and payload digest', function () {
    $user = adminUser();

    $requestA = makeEvidenceRequest();
    $requestB = makeEvidenceRequest();
    apiAs($user)->postJson("/admin/signing-service/requests/{$requestA->id}/retry", ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_RETRY, ['id' => $requestB->id])->id])->assertForbidden()->assertJson(['code' => 'step_up_required']);
    $this->postJson("/admin/signing-service/requests/{$requestA->id}/retry", ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_RETRY, ['id' => $requestA->id])->id])->assertOk();

    $changeA = $this->postJson('/admin/signing-service/changes', ['action' => 'trust_change', 'scope' => [], 'parameters' => [], 'emergency_reason' => 'urgent owner approved emergency'])->assertCreated()->json();
    $changeB = $this->postJson('/admin/signing-service/changes', ['action' => 'key_change', 'scope' => [], 'parameters' => ['kid' => 'other']])->assertCreated()->json();
    $this->postJson("/admin/signing-service/changes/{$changeA['id']}/approve", ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_CHANGE_APPROVE, ['id' => $changeB['id'], 'payload_digest' => $changeB['payload_digest']])->id])->assertForbidden()->assertJson(['code' => 'step_up_required']);
    $this->postJson("/admin/signing-service/changes/{$changeA['id']}/approve", ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_CHANGE_APPROVE, ['id' => $changeA['id'], 'payload_digest' => $changeA['payload_digest']])->id])->assertOk();
    $this->postJson("/admin/signing-service/changes/{$changeA['id']}/execute", ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_CHANGE_EXECUTE, ['id' => $changeB['id'], 'payload_digest' => $changeB['payload_digest']])->id])->assertForbidden()->assertJson(['code' => 'step_up_required']);
    $this->postJson("/admin/signing-service/changes/{$changeA['id']}/execute", ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_CHANGE_EXECUTE, ['id' => $changeA['id'], 'payload_digest' => $changeA['payload_digest']])->id])->assertOk();

    $noticeA = EvidenceStatusNotice::query()->create(['level' => 'info', 'message_he' => 'א', 'message_en' => 'a', 'posted_by' => $user->id, 'posted_at' => now()]);
    $noticeB = EvidenceStatusNotice::query()->create(['level' => 'warning', 'message_he' => 'ב', 'message_en' => 'b', 'posted_by' => $user->id, 'posted_at' => now()]);
    $this->postJson("/admin/signing-service/notices/{$noticeA->id}/clear", ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_NOTICE_CLEAR, ['id' => $noticeB->id])->id])->assertForbidden()->assertJson(['code' => 'step_up_required']);
    $this->postJson("/admin/signing-service/notices/{$noticeA->id}/clear", ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_NOTICE_CLEAR, ['id' => $noticeA->id])->id])->assertOk();

    $keyA = AdminSecurityKey::query()->create(['user_id' => $user->id, 'name' => 'A', 'credential_id' => 'key-a', 'credential' => ['test' => true], 'sign_count' => 0]);
    $keyB = AdminSecurityKey::query()->create(['user_id' => $user->id, 'name' => 'B', 'credential_id' => 'key-b', 'credential' => ['test' => true], 'sign_count' => 0]);
    $this->deleteJson("/admin/signing-service/security-keys/{$keyA->id}", ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_SECURITY_KEY_DELETE, ['id' => $keyB->id])->id])->assertForbidden()->assertJson(['code' => 'step_up_required']);
    $this->deleteJson("/admin/signing-service/security-keys/{$keyA->id}", ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_SECURITY_KEY_DELETE, ['id' => $keyA->id])->id])->assertNoContent();
});

it('I-18 allows and forbids the emergency contact matrix and alerts every use', function () {
    $user = emergencyUser();
    apiAs($user)->getJson('/admin/signing-service/status')->assertOk();
    $this->postJson('/admin/signing-service/notices', ['level' => 'info', 'message_he' => 'בדיקה', 'message_en' => 'test', 'step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_NOTICE_POST, ['level' => 'info', 'message_he' => 'בדיקה', 'message_en' => 'test'])->id])->assertCreated();
    $this->getJson('/admin/signing-service/incident-notice')->assertOk();

    foreach (['/admin/signing-service/resume', '/admin/signing-service/changes', '/admin/signing-service/holds', '/admin/signing-service/requests', '/admin/signing-service/audit'] as $uri) {
        (str_ends_with($uri, 'resume') || str_ends_with($uri, 'changes') || str_ends_with($uri, 'holds') ? $this->postJson($uri, []) : $this->getJson($uri))->assertForbidden()->assertJson(['code' => 'operator_forbidden']);
    }
    Mail::assertQueued(EvidenceAdminAlertMail::class, fn (EvidenceAdminAlertMail $mail) => $mail->code === 'emergency_operator_use');
});

it('pause uses the fake plane, resume needs the operator, and failed control rows and alerts are recorded', function () {
    $user = adminUser();
    $pauseBody = ['reason_code' => 'drill', 'note' => 'quarterly drill'];
    $pause = stepUpRow($user, EvidenceStepUp::PURPOSE_PAUSE, $pauseBody);
    $paused = apiAs($user)->postJson('/admin/signing-service/pause', $pauseBody + ['step_up_id' => $pause->id])->assertOk()->json();
    expect($paused['state'])->toBe('paused')->and($paused['epoch'])->toBeGreaterThan(1);

    // G09 F1: resuming reduces protection, so only the owner's operator session can do it.
    $resumeBody = ['remediation' => 'documented remediation more than twenty chars'];
    $this->postJson('/admin/signing-service/step-up/options', ['purpose' => EvidenceStepUp::PURPOSE_RESUME, 'payload' => $resumeBody])
        ->assertStatus(409)
        ->assertJson(['code' => 'operator_required']);
    $this->postJson('/admin/signing-service/resume', $resumeBody + ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_RESUME, $resumeBody)->id])
        ->assertStatus(409)
        ->assertJson(['code' => 'operator_required', 'message' => __('evidence_admin.errors.operator_required')]);
    expect(app(FakeEvidencePlane::class)->status()['state'])->toBe('paused')
        ->and(EvidenceControlChange::query()->where('action', 'resume')->exists())->toBeFalse()
        ->and(AdminAuditLog::query()->where('action', 'evidence.resume')->where('status', AdminAuditLog::STATUS_FAILURE)->count())->toBe(1);

    app(FakeEvidencePlane::class)->failNext('pause', PlaneException::unavailable('down'));
    $failBody = ['reason_code' => 'incident', 'note' => 'down'];
    $this->postJson('/admin/signing-service/pause', $failBody + ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_PAUSE, $failBody)->id])->assertStatus(503)->assertJson(['code' => 'plane_unreachable']);
    expect(EvidenceControlChange::query()->where('action', 'pause')->where('status', 'failed')->exists())->toBeTrue();
    Mail::assertQueued(EvidenceAdminAlertMail::class, fn (EvidenceAdminAlertMail $mail) => $mail->code === 'plane_control_failed');
});

it('returns admin and emergency status shapes with readiness keys', function () {
    $admin = adminUser();
    $adminStatus = apiAs($admin)->getJson('/admin/signing-service/status')->assertOk()->json();
    expect($adminStatus)->toHaveKeys(['enabled', 'environment', 'driver', 'plane', 'lease', 'backlog', 'pilot', 'notice', 'readiness', 'viewer'])
        ->and(collect($adminStatus['readiness']['checks'])->pluck('key')->all())->toEqualCanonicalizing(['service_enabled', 'production_driver', 'binding_secret', 'plane_reachable', 'plane_running', 'keys_active', 'trust_pinned', 'root_current', 'no_stale_attention', 'alert_channel', 'security_key']);

    $emergency = emergencyUser();
    $emergencyStatus = apiAs($emergency)->getJson('/admin/signing-service/status')->assertOk()->json();
    expect($emergencyStatus['pilot']['workspace_ids'])->toBe([])->and($emergencyStatus['plane']['keys'])->toBe([]);
});

it('requests expose no customer content and impersonation is rejected', function () {
    $user = adminUser();
    $request = makeEvidenceRequest(['attention_detail' => ['code' => 'x']]);
    $json = apiAs($user)->getJson("/admin/signing-service/requests/{$request->id}")->assertOk()->json();
    expect(json_encode($json))->not()->toContain('answer')->not()->toContain('email')->not()->toContain('name');

    $token = auth()->claims(['admin_impersonating' => true, 'impersonator_id' => 999])->login($user);
    $this->withToken($token)->getJson('/admin/signing-service/status')->assertForbidden()->assertExactJson(['code' => 'impersonation_not_allowed']);
});

it('deduplicates alerts and writes audit rows', function () {
    app(EvidenceAlerts::class)->send('request_attention', ['request_id' => 'r1', 'scope_key' => 'r1']);
    app(EvidenceAlerts::class)->send('request_attention', ['request_id' => 'r1', 'scope_key' => 'r1']);
    Mail::assertQueued(EvidenceAdminAlertMail::class, 1);

    $user = adminUser();
    $body = ['reason_code' => 'drill', 'note' => 'audit'];
    apiAs($user)->postJson('/admin/signing-service/pause', $body + ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_PAUSE, $body)->id])->assertOk();
    expect(AdminAuditLog::query()->where('action', 'evidence.pause')->exists())->toBeTrue();
});

it('throttles security-key password checks and clears the throttle after success', function () {
    $user = adminUser();
    TwoFactorAuthentication::factory()->for($user, 'authenticatable')->create(['enabled_at' => now()]);

    apiAs($user);
    for ($i = 0; $i < 4; $i++) {
        $this->postJson('/admin/signing-service/security-keys/options', ['password' => 'wrong'])->assertUnprocessable();
    }
    $this->postJson('/admin/signing-service/security-keys/options', ['password' => 'correct-password'])->assertOk();
    for ($i = 0; $i < 5; $i++) {
        $this->postJson('/admin/signing-service/security-keys/options', ['password' => 'wrong'])->assertUnprocessable();
    }
    $this->postJson('/admin/signing-service/security-keys/options', ['password' => 'correct-password'])->assertStatus(429)->assertJson(['code' => 'too_many_attempts']);
    expect(AdminAuditLog::query()->where('action', 'evidence.security_key.options_throttled')->exists())->toBeTrue();
});

it('security key registration requires 2FA and correct password, excludes existing keys and destroys only own keys', function () {
    $user = adminUser();
    apiAs($user)->postJson('/admin/signing-service/security-keys/options', ['password' => 'correct-password'])->assertUnprocessable();
    TwoFactorAuthentication::factory()->for($user, 'authenticatable')->create(['enabled_at' => now()]);
    $this->postJson('/admin/signing-service/security-keys/options', ['password' => 'wrong'])->assertUnprocessable();
    expect(AdminAuditLog::query()->where('action', 'evidence.security_key.options_refused')->exists())->toBeTrue();

    $authenticator = grantSecurityKey($user);
    $this->postJson('/admin/signing-service/security-keys/options', ['password' => 'correct-password'])
        ->assertForbidden()
        ->assertExactJson(['code' => 'step_up_required', 'purpose' => EvidenceStepUp::PURPOSE_SECURITY_KEY_ADD]);
    $addStepUp = stepUpRow($user, EvidenceStepUp::PURPOSE_SECURITY_KEY_ADD, []);
    $options = $this->postJson('/admin/signing-service/security-keys/options', ['password' => 'correct-password', 'step_up_id' => $addStepUp->id])->assertOk()->json('options');
    expect($options['excludeCredentials'][0]['id'])->toBe($authenticator->credentialId());

    $other = adminUser(['email' => 'other-admin@example.test']);
    config(['opnform.admin_emails' => ['admin@example.test', 'other-admin@example.test']]);
    $key = AdminSecurityKey::query()->where('user_id', $user->id)->first();
    apiAs($other)->deleteJson("/admin/signing-service/security-keys/{$key->id}", ['step_up_id' => 'irrelevant'])->assertForbidden();

    apiAs($user)->deleteJson("/admin/signing-service/security-keys/{$key->id}", ['step_up_id' => stepUpRow($user, EvidenceStepUp::PURPOSE_SECURITY_KEY_DELETE, ['id' => $key->id])->id])->assertNoContent();
    Mail::assertQueued(EvidenceAdminAlertMail::class, fn (EvidenceAdminAlertMail $mail) => $mail->code === 'security_key_removed' && ($mail->context['last_key'] ?? false) === true);
});

function registerAnotherSecurityKey(User $user, WebAuthnTestAuthenticator $existing, string $name): WebAuthnTestAuthenticator
{
    $stepUpId = webauthnStepUp($user, $existing, EvidenceStepUp::PURPOSE_SECURITY_KEY_ADD, []);
    $options = test()->postJson('/admin/signing-service/security-keys/options', ['password' => 'correct-password', 'step_up_id' => $stepUpId])->assertOk()->json();
    $added = new WebAuthnTestAuthenticator();
    test()->postJson('/admin/signing-service/security-keys', [
        'challenge_id' => $options['challenge_id'],
        'name' => $name,
        'credential' => $added->attestation($options['options']['challenge'], 'https://example.test', 'example.test'),
    ])->assertCreated();

    return $added;
}

it('G09 F2 adds a second key only after a step-up with a key the user already has', function () {
    $user = adminUser();
    TwoFactorAuthentication::factory()->for($user, 'authenticatable')->create(['enabled_at' => now()]);
    $first = grantSecurityKey($user);

    $this->postJson('/admin/signing-service/security-keys/options', ['password' => 'correct-password'])
        ->assertForbidden()
        ->assertExactJson(['code' => 'step_up_required', 'purpose' => EvidenceStepUp::PURPOSE_SECURITY_KEY_ADD]);
    expect(AdminAuditLog::query()->where('action', 'evidence.security_key.options_refused')->where('meta->reason', 'step_up_required')->exists())->toBeTrue();

    $wrongPurpose = stepUpRow($user, EvidenceStepUp::PURPOSE_PAUSE, []);
    $this->postJson('/admin/signing-service/security-keys/options', ['password' => 'correct-password', 'step_up_id' => $wrongPurpose->id])
        ->assertForbidden()->assertJson(['code' => 'step_up_required']);
    $wrongPassword = stepUpRow($user, EvidenceStepUp::PURPOSE_SECURITY_KEY_ADD, []);
    $this->postJson('/admin/signing-service/security-keys/options', ['password' => 'wrong', 'step_up_id' => $wrongPassword->id])->assertUnprocessable();
    expect($wrongPassword->fresh()->consumed_at)->toBeNull();

    // The first key is minutes old: adding a key is allowed during its cooling-off.
    $second = registerAnotherSecurityKey($user, $first, 'Backup key');

    expect(AdminSecurityKey::query()->where('user_id', $user->id)->whereNull('revoked_at')->pluck('credential_id')->all())
        ->toEqualCanonicalizing([$first->credentialId(), $second->credentialId()]);
    Mail::assertQueued(EvidenceAdminAlertMail::class, fn (EvidenceAdminAlertMail $mail) => $mail->code === 'security_key_added');
});

it('G09 F2 lets a new key approve only protective actions until its cooling-off ends', function () {
    config(['evidence.security_keys.cooling_off_hours' => 24]);
    $user = adminUser();
    TwoFactorAuthentication::factory()->for($user, 'authenticatable')->create(['enabled_at' => now()]);
    $first = grantSecurityKey($user);
    $registeredAt = AdminSecurityKey::query()->where('user_id', $user->id)->firstOrFail()->created_at;

    foreach ([EvidenceStepUp::PURPOSE_PAUSE, EvidenceStepUp::PURPOSE_HOLD_PLACE] as $purpose) {
        expect(webauthnStepUp($user, $first, $purpose, ['reason_code' => 'drill']))->toBeString();
    }
    $change = ['id' => (string) Str::uuid(), 'payload_digest' => 'sha-256:'.str_repeat('0', 64)];
    foreach ([EvidenceStepUp::PURPOSE_CHANGE_APPROVE, EvidenceStepUp::PURPOSE_SECURITY_KEY_DELETE, EvidenceStepUp::PURPOSE_CHANGE_EXECUTE, EvidenceStepUp::PURPOSE_NOTICE_CLEAR] as $purpose) {
        $this->postJson('/admin/signing-service/step-up/options', ['purpose' => $purpose, 'payload' => $change])
            ->assertStatus(409)
            ->assertExactJson(['code' => 'security_key_cooling_off', 'not_before' => $registeredAt->addHours(24)->toJSON()]);
    }
    expect(AdminAuditLog::query()->where('action', 'evidence.step_up.cooling_off')->count())->toBe(4);

    $this->travel(24)->hours();
    $this->travel(1)->minutes();
    $second = registerAnotherSecurityKey($user, $first, 'Second key');

    // Only the first key is old enough now, so it is the only one offered.
    $options = $this->postJson('/admin/signing-service/step-up/options', ['purpose' => EvidenceStepUp::PURPOSE_CHANGE_APPROVE, 'payload' => $change])->assertOk()->json();
    expect(collect($options['options']['allowCredentials'])->pluck('id')->all())->toBe([$first->credentialId()]);
    Cache::forget('evidence:step-up:failures:'.$user->id);
    $this->postJson('/admin/signing-service/step-up/verify', [
        'challenge_id' => $options['challenge_id'],
        'credential' => $second->assertion($options['options']['challenge'], 'https://example.test', 'example.test'),
    ])->assertForbidden()->assertJson(['code' => 'step_up_required']);
    expect(AdminAuditLog::query()->where('action', 'evidence.step_up.refused')->where('meta->reason', 'key_cooling_off')->count())->toBe(1);

    expect(webauthnStepUp($user, $first, EvidenceStepUp::PURPOSE_CHANGE_APPROVE, $change))->toBeString();

    $this->travel(24)->hours();
    expect(webauthnStepUp($user, $second, EvidenceStepUp::PURPOSE_CHANGE_APPROVE, $change))->toBeString();
});
