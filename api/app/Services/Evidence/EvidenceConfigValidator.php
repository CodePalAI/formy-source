<?php

namespace App\Services\Evidence;

use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\TrustBundle;
use RuntimeException;
use Throwable;

class EvidenceConfigValidator
{
    /**
     * @return list<array{key: string, message: string}>
     */
    public function problems(): array
    {
        if (! (bool) config('evidence.enabled', false)) {
            return [];
        }

        $problems = [];
        $driver = (string) config('evidence.plane_driver', '');

        if (! in_array($driver, ['fake', 'http'], true)) {
            $problems[] = ['key' => 'evidence.plane_driver', 'message' => 'Evidence plane driver must be fake or http.'];
        }

        if (! $this->productionRulesApply()) {
            return $problems;
        }

        if ($driver !== 'http') {
            $problems[] = ['key' => 'evidence.plane_driver', 'message' => 'Production evidence must use the http plane driver.'];
        }

        foreach (['plane_url', 'plane_region', 'plane_capture_role_arn', 'plane_control_role_arn'] as $key) {
            if (trim((string) config("evidence.$key", '')) === '') {
                $problems[] = ['key' => "evidence.$key", 'message' => "Production evidence requires $key."];
            }
        }

        if ($this->secretLength((string) config('evidence.binding.secret', '')) < 32) {
            $problems[] = ['key' => 'evidence.binding.secret', 'message' => 'Production evidence requires a binding secret of at least 32 bytes.'];
        }

        if (app()->environment('production') && config('evidence.environment') !== 'production') {
            $problems[] = ['key' => 'evidence.environment', 'message' => 'FORMY_EVIDENCE_ENVIRONMENT must be production when APP_ENV is production.'];
        }

        if (count((array) config('evidence.alert_emails', [])) === 0) {
            $problems[] = ['key' => 'evidence.alert_emails', 'message' => 'Production evidence requires at least one alert email.'];
        }

        $trustPath = rtrim((string) config('evidence.trust.path'), DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR . (string) config('evidence.environment') . '.json';
        if (! is_file($trustPath) || ! is_readable($trustPath)) {
            $problems[] = ['key' => 'evidence.trust.path', 'message' => 'Production evidence requires a pinned trust bundle file.'];
        } else {
            try {
                $decoded = CanonicalJson::decodeCanonical(file_get_contents($trustPath) ?: '');
                $array = is_object($decoded) && method_exists($decoded, 'toArray') ? $decoded->toArray() : $decoded;
                if (! is_array($array) || ($array['environment'] ?? null) !== config('evidence.environment')) {
                    throw new RuntimeException('Pinned trust bundle environment mismatch.');
                }
                TrustBundle::fromValue($array);
            } catch (Throwable) {
                $problems[] = ['key' => 'evidence.trust.path', 'message' => 'Production evidence requires a valid canonical pinned trust bundle.'];
            }
        }

        return $problems;
    }

    public function assertValid(): void
    {
        $problems = $this->problems();

        if ($problems === []) {
            return;
        }

        throw new RuntimeException('Evidence configuration is invalid: ' . implode('; ', array_map(
            static fn (array $problem): string => $problem['key'] . ': ' . $problem['message'],
            $problems
        )));
    }

    private function productionRulesApply(): bool
    {
        return (bool) config('evidence.enabled', false)
            && (app()->environment('production') || config('evidence.environment') === 'production');
    }

    private function secretLength(string $secret): int
    {
        if (str_starts_with($secret, 'base64:')) {
            $decoded = base64_decode(substr($secret, 7), true);

            return $decoded === false ? 0 : strlen($decoded);
        }

        return strlen($secret);
    }
}
