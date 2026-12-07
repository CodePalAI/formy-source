<?php

namespace App\Service\Mcp\Operations;

use App\Service\Mcp\Schemas\ErrorCode;

enum OperationFailure: string
{
    case InvalidInput = 'invalid_input';
    case Forbidden = 'forbidden';
    case NotFound = 'not_found';
    case LimitExceeded = 'limit_exceeded';
    case IdempotencyConflict = 'idempotency_conflict';
    case ApprovalExpired = 'approval_expired';
    case ApprovalConsumed = 'approval_consumed';
    case InvalidApproval = 'invalid_approval';
    case StaleProposal = 'stale_proposal';
    case ReauthenticationRequired = 'reauthentication_required';
    case TooManyAttempts = 'too_many_attempts';
    case Revoked = 'revoked';
    case Expired = 'expired';
    case Cancelled = 'cancelled';
    case LeaseLost = 'lease_lost';
    case InvalidState = 'invalid_state';
    case NotConfigured = 'not_configured';
    case ProviderFailure = 'provider_failure';
    case ProviderUncertain = 'provider_uncertain';
    case QueueUnavailable = 'queue_unavailable';
    case ResultExpired = 'result_expired';
    case PayloadUnavailable = 'payload_unavailable';
    case InternalFailure = 'internal_failure';

    public function status(): int
    {
        return match ($this) {
            self::InvalidInput, self::LimitExceeded => 422,
            self::Forbidden, self::InvalidApproval, self::ReauthenticationRequired, self::Revoked => 403,
            self::NotFound => 404,
            self::ApprovalExpired, self::Expired, self::ResultExpired => 410,
            self::TooManyAttempts => 429,
            self::NotConfigured, self::QueueUnavailable => 503,
            self::PayloadUnavailable, self::InternalFailure => 500,
            default => 409,
        };
    }

    public function message(): string
    {
        return ErrorCode::tryFrom($this->value)?->message() ?? match ($this) {
            self::InvalidApproval => 'The approval proof is invalid.',
            self::ReauthenticationRequired => 'Fresh account verification is required.',
            self::TooManyAttempts => 'Too many verification attempts.',
            self::Revoked => 'Delegated authority is no longer valid.',
            self::Expired => 'The operation has expired.',
            self::Cancelled => 'The operation was cancelled.',
            self::LeaseLost => 'The worker no longer owns this attempt.',
            self::InvalidState => 'The operation cannot make this transition.',
            self::NotConfigured => 'The operation implementation is unavailable.',
            self::ProviderFailure => 'The provider did not accept the effect.',
            self::QueueUnavailable => 'Dispatch is delayed. The durable intent is retained.',
            self::ResultExpired => 'The retained operation content has expired.',
            self::PayloadUnavailable => 'The retained operation content is unavailable.',
            self::InternalFailure => 'The operation could not be processed.',
        };
    }
}
