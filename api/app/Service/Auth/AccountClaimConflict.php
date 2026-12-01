<?php

namespace App\Service\Auth;

use RuntimeException;

/**
 * The account no longer holds the address the caller proved: it changed
 * between the lookup and the claim's lock, so it is not that owner's to claim.
 */
final class AccountClaimConflict extends RuntimeException
{
    public function __construct()
    {
        parent::__construct('The account changed its address before it could be claimed.');
    }
}
