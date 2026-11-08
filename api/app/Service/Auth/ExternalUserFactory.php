<?php

namespace App\Service\Auth;

use App\Models\User;
use App\Service\Acquisition\AcquisitionAttributionService;
use App\Service\Acquisition\SignupRefAttribution;

class ExternalUserFactory
{
    public function __construct(
        private AcquisitionAttributionService $attribution,
    ) {
    }

    public function createExternalUser(
        string $name,
        string $email,
        string $provider,
        ?string $providerUserId = null,
        ?array $utmData = null,
        ?array $acquisition = null,
        bool $emailVerified = true,
        ?array $signupRef = null,
    ): User {
        $normalizedEmail = strtolower($email);

        return User::create([
            'name' => $name ?: $normalizedEmail,
            'email' => $normalizedEmail,
            'password' => null,
            // Callers pass the provider's own verification claim. Defaulting to
            // true keeps the common case (a provider that vouches) a one-liner,
            // while letting the OAuth path refuse to mint a verified account off
            // an address the provider would not stand behind.
            'email_verified_at' => $emailVerified ? now() : null,
            'utm_data' => $utmData,
            'meta' => [
                'registration_ip' => request()->ip(),
                'registration_user_agent' => mb_substr((string) request()->userAgent(), 0, 500),
                'marketing_consent' => request()->headers->get(\App\Service\Marketing\MetaConversions::MARKETING_CONSENT_HEADER) === 'granted'
                    || ($acquisition['marketing_consent'] ?? null) === true,
                'signup_provider' => $provider,
                'signup_provider_user_id' => $providerUserId,
            ],
            ...SignupRefAttribution::apply($this->attribution->normalize($acquisition, $utmData), $signupRef),
        ]);
    }
}
