<?php

namespace App\Exceptions;

use RuntimeException;

/**
 * The hourly outbound allowance ran out part-way through a batch.
 *
 * Distinct from every other failure a recipient can hit, because it is the
 * only one that is not about *that* recipient. Nothing is wrong with them and
 * nothing about retrying them will fail differently — the hour simply ran out.
 * Marking such a row failed would put it in the list of people the owner has
 * to go and look at, when the correct action is to wait and press send again.
 *
 * Caught by name in `BulkSendService::dispatch()`, which leaves the recipient
 * pending and pauses the batch.
 */
class BulkInviteCapReachedException extends RuntimeException
{
    public function __construct(string $message = 'Hourly invitation allowance reached.')
    {
        parent::__construct($message);
    }
}
