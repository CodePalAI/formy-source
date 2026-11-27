<?php

namespace App\Service\FeatureFlags;

use InvalidArgumentException;

/**
 * Thrown when a caller tries to assign a flag that no registry entry declares.
 *
 * Writes fail loudly rather than storing the row, because a flag nothing reads
 * looks identical in the admin panel to one that works — and the operator who
 * typed it would have no way to tell that the customer was never granted
 * anything.
 */
class UnknownFeatureFlagException extends InvalidArgumentException
{
    public function __construct(public readonly string $flag)
    {
        parent::__construct("Unknown feature flag [{$flag}].");
    }
}
