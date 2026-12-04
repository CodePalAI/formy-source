<?php

namespace App\Service\Plans;

final class EntitlementLimits
{
    public function get(string $name): int
    {
        [$default, $ceiling] = match ($name) {
            'max_workspace_roots' => [32, 128],
            'max_user_roots' => [256, 1024],
            'max_membership_edges' => [4096, 16384],
            'max_fact_rows' => [4096, 16384],
            default => throw new EntitlementException(EntitlementFailure::Unavailable),
        };
        $value = config('native-entitlements.'.$name, $default);
        if (! is_int($value) || $value < 1 || $value > $ceiling) {
            throw new EntitlementException(EntitlementFailure::Unavailable);
        }

        return $value;
    }
}
