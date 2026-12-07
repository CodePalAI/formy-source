<?php

namespace App\Service\CashCow\Api;

use RuntimeException;

/**
 * A CashCow API call that did not produce an answer Formy can use.
 *
 * Kinds, not status codes, because the callers only ever need to know which
 * of a handful of things to do next:
 *
 *  - `unauthorized` — the account token was refused (`{"State":-1,…}`). The
 *    merchant removed the app or CashCow rotated the token; nothing will work
 *    until the app is opened again from CashCow.
 *  - `unavailable`  — CashCow did not answer properly (timeout, 5xx, 429).
 *    Safe to try again later.
 *  - `invalid_request`, `not_found`, `bad_response` — Formy asked for
 *    something CashCow will not give; retrying the same call will not help.
 *
 * The message never contains the request URL: CashCow takes the account token
 * as a query parameter, so a URL is a credential.
 */
final class CashCowApiException extends RuntimeException
{
    public const UNAUTHORIZED = 'unauthorized';

    public const UNAVAILABLE = 'unavailable';

    public const INVALID_REQUEST = 'invalid_request';

    public const NOT_FOUND = 'not_found';

    public const BAD_RESPONSE = 'bad_response';

    public function __construct(
        public readonly string $kind,
        public readonly string $endpoint,
        public readonly ?int $status = null,
    ) {
        parent::__construct(sprintf('CashCow %s failed: %s%s', $endpoint, $kind, $status ? " ({$status})" : ''));
    }

    public function isAccessLost(): bool
    {
        return $this->kind === self::UNAUTHORIZED;
    }

    public function isTransient(): bool
    {
        return $this->kind === self::UNAVAILABLE;
    }
}
