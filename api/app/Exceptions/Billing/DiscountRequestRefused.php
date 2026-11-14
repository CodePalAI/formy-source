<?php

namespace App\Exceptions\Billing;

use RuntimeException;

/**
 * A discount request that the rules refuse: a second open request, a request
 * after an approval, too many submissions, or a decision on a request that is
 * no longer pending.
 *
 * Carries the HTTP status and the translated message the controllers return
 * as is, so the service owns the rule and its wording in one place.
 */
class DiscountRequestRefused extends RuntimeException
{
    public function __construct(
        public readonly int $status,
        public readonly string $messageKey,
    ) {
        parent::__construct($messageKey);
    }

    public function userMessage(): string
    {
        return (string) trans($this->messageKey);
    }
}
