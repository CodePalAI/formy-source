<?php

namespace App\Services\Signing;

use RuntimeException;

/**
 * Thrown when a corrected document cannot be sent back around the chain.
 *
 * Exists so the failure rolls the transaction back. Returning empty instead
 * would commit the destructive half of the revision bump — every participant
 * superseded, routing status cleared — leaving the document looking like an
 * ordinary unrouted submission and silently erasing the record of who
 * approved the previous revision.
 */
class SigningFlowNotResumableException extends RuntimeException
{
}
