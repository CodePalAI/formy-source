<?php

namespace App\Service\Fireberry\Connect;

use RuntimeException;

/**
 * A connect step that cannot go ahead, with the code the component shows
 * a sentence for (lang/he/fireberry.php `errors.*`).
 */
final class FireberryConnectException extends RuntimeException
{
    public const UNAVAILABLE = 'unavailable';
    public const ORG_NOT_ALLOWED = 'org_not_allowed';
    public const INVALID_IDENTITY = 'invalid_identity';
    public const ATTEMPT_NOT_FOUND = 'attempt_not_found';
    public const POPUP_REQUIRED = 'popup_required';
    public const STAFF_POPUP_REQUIRED = 'staff_popup_required';
    public const NOT_WORKSPACE_ADMIN = 'not_workspace_admin';
    public const CONNECTED_ELSEWHERE = 'connected_elsewhere';
    public const ACCESS_REVOKED = 'access_revoked';
    public const BLOCKED_ACCOUNT = 'blocked_account';

    public function __construct(public readonly string $reason, public readonly int $status = 422)
    {
        parent::__construct($reason);
    }

    public function message(): string
    {
        return trans('fireberry.errors.' . $this->reason);
    }
}
