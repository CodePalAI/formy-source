<?php

namespace App\Service\Costs;

use RuntimeException;

/**
 * A check that cannot produce numbers, carrying the result to record instead.
 * The message is the short code only: nothing a provider sent ends up here.
 */
final class CheckFailed extends RuntimeException
{
    public function __construct(public readonly CheckResult $result)
    {
        parent::__construct((string) $result->errorCode);
    }

    public static function error(string $code): self
    {
        return new self(CheckResult::error($code));
    }

    public static function setup(string $code): self
    {
        return new self(CheckResult::setupNeeded($code));
    }
}
