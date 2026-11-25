<?php

namespace App\Service\Mcp\Operations;

use RuntimeException;

/** Only a driver with positive evidence that no request was sent may use this. */
final class EffectNotSent extends RuntimeException
{
    public function __construct()
    {
        parent::__construct('The provider request was not sent.');
    }
}
