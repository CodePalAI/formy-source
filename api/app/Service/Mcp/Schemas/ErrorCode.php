<?php

namespace App\Service\Mcp\Schemas;

enum ErrorCode: string
{
    case InvalidInput = 'invalid_input';
    case InvalidOutput = 'invalid_output';
    case UnsupportedContract = 'unsupported_contract';
    case InvalidCursor = 'invalid_cursor';
    case ExpiredCursor = 'expired_cursor';
    case Forbidden = 'forbidden';
    case Conflict = 'conflict';
    case Limit = 'limit_exceeded';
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
    case InvalidState = 'invalid_state';
    case ProviderFailure = 'provider_failure';
    case ProviderUncertain = 'provider_uncertain';
    case QueueUnavailable = 'queue_unavailable';
    case ResultExpired = 'result_expired';
    case PayloadUnavailable = 'payload_unavailable';
    case NotFound = 'not_found';
    case EntitlementRequired = 'entitlement_required';
    case OperationUnavailable = 'operation_unavailable';

    public function message(): string
    {
        return match ($this) {
            self::InvalidInput => 'The arguments do not satisfy the operation contract.',
            self::InvalidOutput => 'The operation did not produce a safe, valid result.',
            self::UnsupportedContract => 'This operation does not have an executable contract.',
            self::InvalidCursor => 'The cursor is invalid for the current authority and query.',
            self::ExpiredCursor => 'The cursor has expired. Start a new query.',
            self::Forbidden => 'The requested data is outside the authorized selection.',
            self::Conflict => 'The operation precondition no longer matches current state.',
            self::Limit => 'The request or result exceeds a bounded contract limit.',
            self::IdempotencyConflict => 'The idempotency key is already bound to different operation arguments.',
            self::ApprovalExpired => 'The approval has expired. Prepare a new proposal.',
            self::ApprovalConsumed => 'This approval has already been consumed.',
            self::InvalidApproval => 'The approval proof is invalid.',
            self::StaleProposal => 'The proposal no longer matches current authority or state.',
            self::ReauthenticationRequired => 'Fresh account verification is required.',
            self::TooManyAttempts => 'Too many verification attempts.',
            self::Revoked => 'Delegated authority is no longer valid.',
            self::Expired => 'The operation has expired.',
            self::Cancelled => 'The operation was cancelled.',
            self::InvalidState => 'The operation cannot make this transition.',
            self::ProviderFailure => 'The provider did not accept the effect.',
            self::ProviderUncertain => 'The provider outcome is uncertain. Do not retry without supported reconciliation.',
            self::QueueUnavailable => 'Dispatch is delayed. The durable intent is retained.',
            self::ResultExpired => 'The retained operation content has expired.',
            self::PayloadUnavailable => 'The retained operation content is unavailable.',
            self::NotFound => 'The requested resource was not found.',
            self::EntitlementRequired => 'The operation is unavailable under the current product limits.',
            self::OperationUnavailable => 'The operation is not currently available.',
        };
    }
}
