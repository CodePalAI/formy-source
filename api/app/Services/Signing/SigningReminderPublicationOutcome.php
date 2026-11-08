<?php

declare(strict_types=1);

namespace App\Services\Signing;

use App\Models\Forms\SigningReminderPublication;
use InvalidArgumentException;

final readonly class SigningReminderPublicationOutcome
{
    public function __construct(public string $publicationUuid, public string $state)
    {
        if (!in_array($state, [
            SigningReminderPublication::PENDING,
            SigningReminderPublication::CLAIMED,
            SigningReminderPublication::ATTEMPT_STARTED,
            ...SigningReminderPublication::TERMINAL,
        ], true)) {
            throw new InvalidArgumentException('Invalid reminder publication outcome.');
        }
    }
}
