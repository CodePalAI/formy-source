<?php

namespace App\Events\Auth;

use Illuminate\Contracts\Events\ShouldDispatchAfterCommit;
use Illuminate\Foundation\Events\Dispatchable;

/**
 * An account that had no mobile number now has one.
 *
 * Dispatched only once the write commits: the registration that saved the
 * number can still roll back after it, and a welcome queued for an account
 * that never existed would be sent to a stranger's phone.
 *
 * Carries ids rather than the model so a listener always reads the number as
 * it is now, not as it was when the event was raised.
 */
final class UserPhoneAdded implements ShouldDispatchAfterCommit
{
    use Dispatchable;

    public function __construct(
        public readonly int $userId,
        public readonly string $source,
    ) {
    }
}
