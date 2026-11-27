<?php

namespace App\Service\Studio\Power;

/**
 * The admin screen's Studio power switch; see config/studio_power.php.
 */
enum StudioPowerMode: string
{
    case Fixed = 'fixed';
    case Off = 'off';
    case Auto = 'auto';
    case AlwaysOn = 'always_on';

    /** @return list<string> */
    public static function values(): array
    {
        return array_map(static fn (self $mode) => $mode->value, self::cases());
    }

    /** Whether the switch, not the deploy, decides the counts. */
    public function managesCapacity(): bool
    {
        return $this !== self::Fixed;
    }
}
