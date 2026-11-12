<?php

declare(strict_types=1);

namespace App\Services\Signing;

use InvalidArgumentException;
use RuntimeException;

final class SigningReminderRevoked extends RuntimeException
{
    public function __construct(public readonly string $reason)
    {
        if (!in_array($reason, [
            'actor_changed', 'target_missing', 'target_changed', 'recipient_changed',
            'expired', 'renderer_changed', 'claim_lost',
        ], true)) {
            throw new InvalidArgumentException('Invalid reminder revocation reason.');
        }

        parent::__construct($reason);
    }
}
