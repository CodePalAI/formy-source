<?php

namespace App\Service\Auth;

use RuntimeException;

/**
 * The address a caller proved is no longer the account's address.
 *
 * A link, a code or the admin console proves one address, and the account can
 * switch to another between that proof and the verification write. The write
 * then belongs to no address the user controls, so it is refused. This is its
 * own outcome, never `false`: `false` means "already verified", and a caller
 * would report success.
 */
class EmailChangedDuringVerificationException extends RuntimeException
{
    public function __construct()
    {
        parent::__construct('The account email changed before it could be verified.');
    }
}
