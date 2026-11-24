<?php

namespace App\Service\Plans;

use App\Service\FeatureFlags\FeatureFlags;
use Illuminate\Support\Arr;
use JsonException;

/** Private effective configuration; never put this manifest in a response or log. */
final class NativeEntitlementManifest
{
    /**
     * Top-level `plans` keys that decide what a workspace is entitled to: the
     * tier ladder, its limits, features and prices, and the seat and
     * integration rules PlanPolicy enforces. Changing one requires a re-seal.
     */
    public const FINGERPRINTED_PLAN_KEYS = [
        'currency',
        'default_tier',
        'extra_seat_price',
        'pro_integrations',
        'tier_order',
        'tiers',
    ];

    /**
     * Top-level `plans` keys that only decide when an owner is notified, never
     * what they may do. They stay out of the fingerprint so tuning one does not
     * stale the sealed state (2026-10-12: `storage_alert_thresholds` did).
     */
    public const EXEMPT_PLAN_KEYS = [
        'quota_alert_thresholds',
        'storage_alert_thresholds',
    ];

    public function fingerprint(): string
    {
        $flags = [];
        foreach (FeatureFlags::definitions() as $name => $definition) {
            $flags[$name] = [
                'plan_feature' => $definition['plan_feature'] ?? null,
                'deployment_flag' => $definition['deployment_flag'] ?? null,
                'deployment_enabled' => isset($definition['deployment_flag'])
                    ? (bool) config($definition['deployment_flag']) : null,
            ];
        }
        $manifest = [
            'writer_generation' => EntitlementProfile::WRITER_GENERATION,
            'profile_version' => EntitlementProfile::VERSION,
            'pricing_enabled' => pricing_enabled(),
            'pricing' => config(app()->environment('production') ? 'pricing.production' : 'pricing.test'),
            'plans' => $this->plans(),
            'timezone' => [config('app.timezone'), date_default_timezone_get()],
            'extra_pro' => config('opnform.extra_pro_users_emails'),
            'flags_enabled' => config('feature-flags.enabled'),
            'flags' => $flags,
            'definition_switches' => config('formy.upstream_v2'),
            'self_hosted' => config('app.self_hosted'),
            'custom_code_self_hosted' => \App\Service\Forms\FormCustomDomainPolicy::selfHostedRunsCustomCode(),
        ];
        try {
            $encoded = json_encode($this->ordered($manifest), JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION);
        } catch (JsonException) {
            throw new EntitlementException(EntitlementFailure::Unavailable);
        }
        if (strlen($encoded) > 262144) {
            throw new EntitlementException(EntitlementFailure::Unavailable);
        }

        return hash_hmac('sha256', 'formy-native-entitlements-v1:'.$encoded, app('encrypter')->getKey());
    }

    /**
     * A key in neither list stays fingerprinted, so a new one can only ever
     * stale the state until it is classified, never silently weaken the seal.
     */
    private function plans(): array
    {
        return Arr::except((array) config('plans'), self::EXEMPT_PLAN_KEYS);
    }

    private function ordered(mixed $value): mixed
    {
        if (! is_array($value)) {
            if (! is_scalar($value) && $value !== null) {
                throw new EntitlementException(EntitlementFailure::Unavailable);
            }

            return $value;
        }
        if (! array_is_list($value)) {
            ksort($value, SORT_STRING);
        }
        foreach ($value as $key => $child) {
            $value[$key] = $this->ordered($child);
        }

        return $value;
    }
}
