<?php

namespace App\Service\CashCow;

use RuntimeException;

/**
 * A signed_request Formy cannot accept.
 *
 * The reason is for logs and tests only. Every reason reaches the browser as
 * the same answer, so the endpoint never tells a prober whether their bytes
 * failed to decode, decrypt or parse.
 */
final class InvalidSignedRequestException extends RuntimeException
{
    public const MALFORMED = 'malformed';

    public const UNDECRYPTABLE = 'undecryptable';

    public const UNPARSEABLE = 'unparseable';

    public const WRONG_APP = 'wrong_app';

    public const MISSING_TOKEN = 'missing_token';

    public const STALE = 'stale';

    public const NOT_CONFIGURED = 'not_configured';

    public function __construct(public readonly string $reason)
    {
        parent::__construct('Invalid CashCow signed_request: '.$reason);
    }
}
