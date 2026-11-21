<?php

declare(strict_types=1);

namespace App\Services\Evidence\StepUp;

use App\Models\AdminAuditLog;
use App\Models\AdminSecurityKey;
use App\Models\Evidence\EvidenceStepUp;
use App\Services\Evidence\Admin\EvidenceAdminAudit;
use App\Services\Evidence\Admin\OperatorAccess;
use App\Services\Evidence\Admin\RejectsFloatingPointPayloads;
use App\Services\Evidence\Alerts\EvidenceAlerts;
use App\Services\Evidence\Core\Digest;
use Illuminate\Http\Request;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;
use Webauthn\AuthenticatorAssertionResponse;
use Webauthn\AuthenticatorAssertionResponseValidator;
use Webauthn\CredentialRecord;
use Webauthn\Exception\CounterException;
use Webauthn\PublicKeyCredential;
use Webauthn\PublicKeyCredentialDescriptor;
use Webauthn\PublicKeyCredentialRequestOptions;

final class StepUpService
{
    use RejectsFloatingPointPayloads;

    private const CACHE_PREFIX = 'evidence:step-up:challenge:';

    public function __construct(
        private EvidenceAdminAudit $audit,
        private EvidenceAlerts $alerts,
        private OperatorAccess $access,
        private WebAuthnCeremony $webAuthn,
    ) {
    }

    public function options(Request $request, string $purpose, array $payload): array
    {
        $this->rejectFloats($payload);
        if (! in_array($purpose, EvidenceStepUp::PURPOSES, true)) {
            throw ValidationException::withMessages(['purpose' => ['invalid_purpose']]);
        }
        $ability = $this->abilityForPurpose($purpose);
        if (! $this->access->can((string) $request->attributes->get('evidence_role', 'unknown'), $ability)) {
            abort(response()->json(['code' => 'operator_forbidden'], 403));
        }
        if ($purpose === EvidenceStepUp::PURPOSE_RESUME) {
            abort(response()->json(['code' => 'operator_required', 'message' => __('evidence_admin.errors.operator_required')], 409));
        }

        $user = $request->user();
        $challenge = random_bytes(32);
        $challengeId = (string) \Illuminate\Support\Str::uuid();
        $payloadDigest = Digest::ofValue($payload);
        $keys = AdminSecurityKey::query()
            ->where('user_id', $user->id)
            ->whereNull('revoked_at')
            ->get();
        if (! in_array($purpose, EvidenceStepUp::NEW_KEY_PURPOSES, true)) {
            $mature = $keys->filter(fn (AdminSecurityKey $key): bool => $this->pastCoolingOff($key));
            if ($keys->isNotEmpty() && $mature->isEmpty()) {
                $notBefore = $this->coolingOffEnds($keys->sortBy('created_at')->first())->toJSON();
                $this->audit->record($request, 'step_up.cooling_off', ['purpose' => $purpose, 'not_before' => $notBefore], AdminAuditLog::STATUS_FAILURE);
                abort(response()->json(['code' => 'security_key_cooling_off', 'not_before' => $notBefore], 409));
            }
            $keys = $mature;
        }
        $allow = $keys
            ->map(fn (AdminSecurityKey $key): PublicKeyCredentialDescriptor => $this->credentialRecord($key)->getPublicKeyCredentialDescriptor())
            ->values()
            ->all();

        $options = PublicKeyCredentialRequestOptions::create(
            challenge: $challenge,
            rpId: (string) config('evidence.webauthn.rp_id'),
            allowCredentials: $allow,
            userVerification: PublicKeyCredentialRequestOptions::USER_VERIFICATION_REQUIREMENT_REQUIRED,
            timeout: 300000,
        );
        $optionsJson = $this->json($options);
        Cache::put(self::CACHE_PREFIX.$challengeId, [
            'user_id' => $user->id,
            'purpose' => $purpose,
            'payload_digest' => $payloadDigest,
            'options' => $optionsJson,
        ], now()->addMinutes(5));

        return ['challenge_id' => $challengeId, 'options' => $optionsJson];
    }

    public function verify(Request $request, string $challengeId, array $credential): EvidenceStepUp
    {
        $cached = Cache::pull(self::CACHE_PREFIX.$challengeId);
        if (! is_array($cached) || (int) ($cached['user_id'] ?? 0) !== (int) $request->user()->id) {
            $this->refused($request, 'unknown_challenge');
        }

        $key = AdminSecurityKey::query()
            ->where('user_id', $request->user()->id)
            ->where('credential_id', (string) ($credential['rawId'] ?? $credential['id'] ?? ''))
            ->whereNull('revoked_at')
            ->first();
        if (! $key) {
            $this->refused($request, 'unknown_key');
        }
        if (! in_array((string) $cached['purpose'], EvidenceStepUp::NEW_KEY_PURPOSES, true) && ! $this->pastCoolingOff($key)) {
            $this->refused($request, 'key_cooling_off');
        }

        try {
            $serializer = $this->webAuthn->serializer();
            $publicKeyCredential = $serializer->denormalize($credential, PublicKeyCredential::class);
            if (! $publicKeyCredential instanceof PublicKeyCredential || ! $publicKeyCredential->response instanceof AuthenticatorAssertionResponse) {
                $this->refused($request, 'bad_assertion_response');
            }
            $options = $serializer->denormalize($cached['options'], PublicKeyCredentialRequestOptions::class);
            $record = $this->credentialRecord($key);
            $updated = AuthenticatorAssertionResponseValidator::create($this->webAuthn->factory()->requestCeremony())->check(
                $record,
                $publicKeyCredential->response,
                $options,
                (string) config('evidence.webauthn.rp_id'),
                $record->userHandle,
            );
        } catch (CounterException $exception) {
            $this->alerts->send('security_key_counter_regression', ['user_id' => $request->user()->id, 'key_id' => $key->id, 'scope_key' => $key->id]);
            $this->refused($request, 'counter_regression');
        } catch (HttpResponseException|HttpExceptionInterface $exception) {
            throw $exception;
        } catch (Throwable) {
            $this->refused($request, 'assertion_failed');
        }

        $key->forceFill([
            'credential' => $this->json($updated),
            'sign_count' => $updated->counter,
            'last_used_at' => now(),
        ])->save();

        return EvidenceStepUp::query()->create([
            'user_id' => $request->user()->id,
            'admin_security_key_id' => $key->id,
            'purpose' => (string) $cached['purpose'],
            'payload_digest' => (string) $cached['payload_digest'],
            'verified_at' => now(),
            'expires_at' => now()->addSeconds((int) config('evidence.step_up.ttl_seconds', 300)),
            'ip_address' => $request->ip(),
            'user_agent' => substr((string) $request->userAgent(), 0, 1000),
        ]);
    }

    public function consume(Request $request, string $purpose, array $body): EvidenceStepUp
    {
        $this->rejectFloats($body, 'body');
        $stepUpId = $body['step_up_id'] ?? null;
        unset($body['step_up_id']);
        if (! is_string($stepUpId) || $stepUpId === '') {
            abort(response()->json(['code' => 'step_up_required'], 403));
        }

        $digest = Digest::ofValue($body);
        $affected = EvidenceStepUp::query()
            ->whereKey($stepUpId)
            ->where('user_id', $request->user()->id)
            ->where('purpose', $purpose)
            ->where('payload_digest', $digest)
            ->where('expires_at', '>', now())
            ->whereNull('consumed_at')
            ->update(['consumed_at' => now()]);

        if ($affected !== 1) {
            $this->audit->record($request, 'step_up.consume_refused', ['purpose' => $purpose, 'payload_digest' => $digest], AdminAuditLog::STATUS_FAILURE, $stepUpId);
            abort(response()->json(['code' => 'step_up_required'], 403));
        }

        return EvidenceStepUp::query()->findOrFail($stepUpId);
    }

    public function bodyPayload(Request $request): array
    {
        $body = $request->json()->all();
        if (! is_array($body) || $body === []) {
            $body = $request->all();
        }
        return $body;
    }

    private function refused(Request $request, string $reason): never
    {
        $key = 'evidence:step-up:failures:'.$request->user()->id;
        $failures = Cache::increment($key);
        Cache::put($key, $failures, now()->addMinutes(10));
        $this->audit->record($request, 'step_up.refused', ['reason' => $reason], AdminAuditLog::STATUS_FAILURE);
        if ($failures >= 3) {
            $this->alerts->send('step_up_repeated_failures', ['user_id' => $request->user()->id, 'reason' => $reason, 'scope_key' => $request->user()->id]);
        }

        abort(response()->json(['code' => 'step_up_required'], 403));
    }

    private function abilityForPurpose(string $purpose): string
    {
        return match ($purpose) {
            EvidenceStepUp::PURPOSE_PAUSE => 'pause',
            EvidenceStepUp::PURPOSE_RESUME => 'resume',
            EvidenceStepUp::PURPOSE_RETRY => 'retry',
            EvidenceStepUp::PURPOSE_CHANGE_APPROVE => 'changes.approve',
            EvidenceStepUp::PURPOSE_CHANGE_EXECUTE => 'changes.execute',
            EvidenceStepUp::PURPOSE_HOLD_PLACE => 'holds.place',
            EvidenceStepUp::PURPOSE_NOTICE_POST => 'notices.post',
            EvidenceStepUp::PURPOSE_NOTICE_CLEAR => 'notices.clear',
            EvidenceStepUp::PURPOSE_INCIDENT_MARK_SENT => 'incident.mark_sent',
            EvidenceStepUp::PURPOSE_SECURITY_KEY_DELETE => 'security-keys.delete',
            EvidenceStepUp::PURPOSE_SECURITY_KEY_ADD => 'security-keys.store',
            EvidenceStepUp::PURPOSE_ENTERPRISE_MONEY, EvidenceStepUp::PURPOSE_ENTERPRISE_DESTRUCTIVE => 'enterprise',
            default => 'step-up',
        };
    }

    private function pastCoolingOff(AdminSecurityKey $key): bool
    {
        return $key->created_at !== null && $this->coolingOffEnds($key)->lessThanOrEqualTo(now());
    }

    private function coolingOffEnds(AdminSecurityKey $key): \Carbon\CarbonImmutable
    {
        return \Carbon\CarbonImmutable::parse($key->created_at)->addHours((int) config('evidence.security_keys.cooling_off_hours', 24));
    }

    private function credentialRecord(AdminSecurityKey $key): CredentialRecord
    {
        return $this->webAuthn->serializer()->denormalize($key->credential, CredentialRecord::class);
    }

    private function json(object $value): array
    {
        return json_decode($this->webAuthn->serializer()->serialize($value, 'json'), true, 512, JSON_THROW_ON_ERROR);
    }
}
