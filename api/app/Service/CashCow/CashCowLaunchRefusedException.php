<?php

namespace App\Service\CashCow;

use RuntimeException;

/** A valid launch Formy will not serve: the switch is off or the store is not on the list. */
final class CashCowLaunchRefusedException extends RuntimeException
{
    public function __construct(public readonly string $reason)
    {
        parent::__construct('CashCow launch refused: '.$reason);
    }
}
