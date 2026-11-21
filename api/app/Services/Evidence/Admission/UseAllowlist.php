<?php

declare(strict_types=1);

namespace App\Services\Evidence\Admission;

final class UseAllowlist
{
    public function groupOf(string $code): string
    {
        $groups = (array) config('evidence.allowlist.groups', []);
        foreach (['allowed', 'lawyer_first', 'blocked', 'unlisted'] as $group) {
            if (in_array($code, (array) ($groups[$group] ?? []), true)) {
                return $group;
            }
        }

        return 'unlisted';
    }

    public function isBlocked(string $code): bool
    {
        return $this->groupOf($code) === 'blocked';
    }

    /** @return list<string> */
    public function capacityOptions(string $code): array
    {
        if ($this->groupOf($code) !== 'allowed') {
            return ['self'];
        }

        $options = [];
        foreach ((array) config('evidence.allowlist.capacity', []) as $capacity => $codes) {
            if (in_array('*', (array) $codes, true) || in_array($code, (array) $codes, true)) {
                $options[] = (string) $capacity;
            }
        }

        return $options === [] ? ['self'] : array_values($options);
    }

    /** @return list<string> */
    public function allCodes(): array
    {
        $codes = [];
        foreach ((array) config('evidence.allowlist.groups', []) as $groupCodes) {
            foreach ((array) $groupCodes as $code) {
                $codes[$code] = true;
            }
        }

        return array_keys($codes);
    }
}
