<?php

namespace App\Service\Payments\Providers\Cardcom;

/**
 * Cardcom response codes Formy acts on. Everything else is "unexpected" and
 * handled as an error that is retried until the page expires.
 *
 * Verified live against the public test terminal on 20.10.2026 unless noted.
 */
final class CardcomResponseCodes
{
    public const OK = 0;

    /** HTTP 401: the API name is wrong. */
    public const WRONG_API_NAME = 603;

    /** HTTP 401: the API name exists but does not belong to this terminal. */
    public const API_NAME_NOT_ON_TERMINAL = 614;

    /*
     * Not acted on: 605, also with HTTP 401, came back once from
     * LowProfile/Create for the public test terminal's working API name and
     * was gone minutes later. Its meaning is undocumented (a question for
     * Cardcom), so it is treated as "try again", like any other unknown
     * refusal. See CardcomResponse::isTransient().
     */

    /** GetLpResult for a LowProfileId Cardcom does not know. */
    public const LOW_PROFILE_NOT_FOUND = 5096;

    /** GetLpResult for a page that was created or opened but not paid. */
    public const LOW_PROFILE_PENDING = 5119;

    /** TranzactionInfo codes for a J2 check or a J5 hold: no money moved. */
    public const NOT_CHARGED = [700, 701];

    public static function isInvalidCredentials(?int $code): bool
    {
        return in_array($code, [self::WRONG_API_NAME, self::API_NAME_NOT_ON_TERMINAL], true);
    }

    public static function isPending(?int $code): bool
    {
        return in_array($code, [self::LOW_PROFILE_NOT_FOUND, self::LOW_PROFILE_PENDING], true);
    }

    /** A stable reason code for a credential failure, for the owner's message. */
    public static function credentialReason(?int $code): string
    {
        return match ($code) {
            self::API_NAME_NOT_ON_TERMINAL => 'api_name_not_on_terminal',
            default => 'wrong_api_name',
        };
    }
}
