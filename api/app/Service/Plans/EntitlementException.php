<?php

namespace App\Service\Plans;

use RuntimeException;

final class EntitlementException extends RuntimeException
{
    public function __construct(public readonly EntitlementFailure $failure)
    {
        parent::__construct($failure->value);
    }
}
