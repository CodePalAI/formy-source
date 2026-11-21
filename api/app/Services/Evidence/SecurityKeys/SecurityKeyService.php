<?php

declare(strict_types=1);

namespace App\Services\Evidence\SecurityKeys;

use App\Models\AdminAuditLog;
use App\Models\AdminSecurityKey;
use App\Models\Evidence\EvidenceStepUp;
use App\Services\Evidence\Admin\EvidenceAdminAudit;
use App\Services\Evidence\Alerts\EvidenceAlerts;
use App\Services\Evidence\Core\Base64Url;
use App\Services\Evidence\StepUp\StepUpService;
use App\Services\Evidence\StepUp\WebAuthnCeremony;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\ValidationException;
use Throwable;
use Webauthn\AuthenticatorAttestationResponse;
use Webauthn\AuthenticatorAttestationResponseValidator;
use Webauthn\AuthenticatorSelectionCriteria;
use Webauthn\CredentialRecord;
use Webauthn\PublicKeyCredential;
use Webauthn\PublicKeyCredentialCreationOptions;
use Webauthn\PublicKeyCredentialDescriptor;
use Webauthn\PublicKeyCredentialParameters;
use Webauthn\PublicKeyCredentialRpEntity;
use Webauthn\PublicKeyCredentialUserEntity;

/**
 * Registers internal operator WebAuthn credentials.
 *
 * Attestation conveyance is set to "none" deliberately: for Formy operators the
 * security property we need is phishing-resistant proof of possession of the
 * private key at step-up time, not vendor/model attestation or device provenance.
 * Packed self-attestation is still supported and validated when a browser sends
 * it, but registration does not require an attestation certificate chain.
 *
 * The first key needs the password and two-factor. Every later key also needs a
 * step-up with a key the user already has (purpose security_key.add, G09 review
 * F2), so a stolen password and code can't quietly add a second key next to the
 * owner's. New keys then wait out the cooling-off period in StepUpService.
 */
final class SecurityKeyService
{
    private const CACHE_PREFIX = 'evidence:security-key:registration:';
    private const PASSWORD_THROTTLE_MAX = 5;
    private const PASSWORD_THROTTLE_DECAY_SECONDS = 900;

    public function __construct(
        private EvidenceAlerts $alerts,
        private EvidenceAdminAudit $audit,
        private WebAuthnCeremony $webAuthn,
        private StepUpService $stepUps,
    ) {
    }

    public function options(Request $request, string $password, ?string $stepUpId = null): array
    {
        $user = $request->user();
        $throttleKey = $this->passwordThrottleKey((int) $user->id);
        if (RateLimiter::tooManyAttempts($throttleKey, self::PASSWORD_THROTTLE_MAX)) {
            $retryAfter = RateLimiter::availableIn($throttleKey);
            $this->audit->record($request, 'security_key.options_throttled', ['retry_after' => $retryAfter], AdminAuditLog::STATUS_FAILURE);
            throw new HttpResponseException(response()->json(['code' => 'too_many_attempts', 'retry_after' => $retryAfter], 429));
        }
        if (! $user->hasTwoFactorEnabled()) {
            RateLimiter::hit($throttleKey, self::PASSWORD_THROTTLE_DECAY_SECONDS);
            $this->audit->record($request, 'security_key.options_refused', ['reason' => 'two_factor_required'], AdminAuditLog::STATUS_FAILURE);
            throw ValidationException::withMessages(['password' => ['two_factor_required']]);
        }
        if (! Hash::check($password, (string) $user->password)) {
            RateLimiter::hit($throttleKey, self::PASSWORD_THROTTLE_DECAY_SECONDS);
            $this->audit->record($request, 'security_key.options_refused', ['reason' => 'password_incorrect'], AdminAuditLog::STATUS_FAILURE);
            throw ValidationException::withMessages(['password' => ['password_incorrect']]);
        }
        RateLimiter::clear($throttleKey);

        $existing = AdminSecurityKey::query()
            ->where('user_id', $user->id)
            ->whereNull('revoked_at')
            ->get();
        if ($existing->isNotEmpty()) {
            if ($stepUpId === null || $stepUpId === '') {
                $this->audit->record($request, 'security_key.options_refused', ['reason' => 'step_up_required'], AdminAuditLog::STATUS_FAILURE);
                throw new HttpResponseException(response()->json(['code' => 'step_up_required', 'purpose' => EvidenceStepUp::PURPOSE_SECURITY_KEY_ADD], 403));
            }
            $this->stepUps->consume($request, EvidenceStepUp::PURPOSE_SECURITY_KEY_ADD, ['step_up_id' => $stepUpId]);
        }

        $challengeId = (string) \Illuminate\Support\Str::uuid();
        $exclude = $existing
            ->map(fn (AdminSecurityKey $key): PublicKeyCredentialDescriptor => $this->credentialRecord($key)->getPublicKeyCredentialDescriptor())
            ->all();
        $options = PublicKeyCredentialCreationOptions::create(
            rp: PublicKeyCredentialRpEntity::create((string) config('evidence.webauthn.rp_name', config('app.name')), (string) config('evidence.webauthn.rp_id')),
            user: PublicKeyCredentialUserEntity::create((string) $user->email, (string) $user->id, (string) ($user->name ?: $user->email)),
            challenge: random_bytes(32),
            pubKeyCredParams: [PublicKeyCredentialParameters::createPk(-7), PublicKeyCredentialParameters::createPk(-8), PublicKeyCredentialParameters::createPk(-257)],
            authenticatorSelection: AuthenticatorSelectionCriteria::create(userVerification: AuthenticatorSelectionCriteria::USER_VERIFICATION_REQUIREMENT_REQUIRED, residentKey: AuthenticatorSelectionCriteria::RESIDENT_KEY_REQUIREMENT_PREFERRED),
            attestation: PublicKeyCredentialCreationOptions::ATTESTATION_CONVEYANCE_PREFERENCE_NONE,
            excludeCredentials: $exclude,
            timeout: 300000,
        );
        $optionsJson = $this->json($options);
        Cache::put(self::CACHE_PREFIX.$challengeId, ['user_id' => $user->id, 'options' => $optionsJson], now()->addMinutes(5));

        return ['challenge_id' => $challengeId, 'options' => $optionsJson];
    }

    public function store(Request $request, string $challengeId, string $name, array $credential): AdminSecurityKey
    {
        $cached = Cache::pull(self::CACHE_PREFIX.$challengeId);
        if (! is_array($cached) || (int) ($cached['user_id'] ?? 0) !== (int) $request->user()->id) {
            throw ValidationException::withMessages(['challenge_id' => ['invalid_challenge']]);
        }

        try {
            $serializer = $this->webAuthn->serializer();
            $publicKeyCredential = $serializer->denormalize($credential, PublicKeyCredential::class);
            if (! $publicKeyCredential instanceof PublicKeyCredential || ! $publicKeyCredential->response instanceof AuthenticatorAttestationResponse) {
                throw ValidationException::withMessages(['credential' => ['invalid_attestation']]);
            }
            $options = $serializer->denormalize($cached['options'], PublicKeyCredentialCreationOptions::class);
            $record = AuthenticatorAttestationResponseValidator::create($this->webAuthn->factory()->creationCeremony())->check(
                $publicKeyCredential->response,
                $options,
                (string) config('evidence.webauthn.rp_id'),
            );
        } catch (ValidationException $exception) {
            throw $exception;
        } catch (Throwable) {
            throw ValidationException::withMessages(['credential' => ['invalid_attestation']]);
        }

        $key = AdminSecurityKey::query()->create([
            'user_id' => $request->user()->id,
            'name' => $name,
            'credential_id' => Base64Url::encode($record->publicKeyCredentialId),
            'credential' => $this->json($record),
            'sign_count' => $record->counter,
        ]);
        $this->alerts->send('security_key_added', ['user_id' => $request->user()->id, 'key_id' => $key->id, 'scope_key' => $key->id]);

        return $key;
    }

    public function destroy(Request $request, AdminSecurityKey $key): void
    {
        if ((int) $key->user_id !== (int) $request->user()->id) {
            abort(response()->json(['code' => 'operator_forbidden'], 403));
        }
        $key->forceFill(['revoked_at' => now()])->save();
        $remaining = AdminSecurityKey::query()->where('user_id', $request->user()->id)->whereNull('revoked_at')->count();
        $this->alerts->send('security_key_removed', ['user_id' => $request->user()->id, 'key_id' => $key->id, 'last_key' => $remaining === 0, 'scope_key' => $key->id]);
    }

    private function credentialRecord(AdminSecurityKey $key): CredentialRecord
    {
        return $this->webAuthn->serializer()->denormalize($key->credential, CredentialRecord::class);
    }

    private function json(object $value): array
    {
        return json_decode($this->webAuthn->serializer()->serialize($value, 'json'), true, 512, JSON_THROW_ON_ERROR);
    }

    private function passwordThrottleKey(int $userId): string
    {
        return 'evidence:security-key:password:'.$userId;
    }
}
