<?php

declare(strict_types=1);

namespace App\Services\Messaging;

use InvalidArgumentException;
use LogicException;

final readonly class ProviderResponseObservation
{
    private function __construct(public int $httpStatus, public bool $acknowledgementWasString)
    {
    }

    public static function capture(mixed $status, mixed $acknowledgementWasString): self
    {
        if (!is_int($status) || $status < 100 || $status > 599 || !is_bool($acknowledgementWasString)) {
            throw new InvalidArgumentException('Invalid provider response observation.');
        }

        return new self($status, $acknowledgementWasString);
    }

    public function __serialize(): array
    {
        throw new LogicException('Provider observations are local to their actual driver result.');
    }
}
