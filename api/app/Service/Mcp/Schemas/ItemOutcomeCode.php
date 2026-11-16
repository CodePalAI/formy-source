<?php

namespace App\Service\Mcp\Schemas;

enum ItemOutcomeCode: string
{
    case NotFound = 'not_found';
    case NotAuthorized = 'not_authorized';
    case Conflict = 'conflict';
    case LimitExceeded = 'limit_exceeded';
    case ProviderFailure = 'provider_failure';
    case Cancelled = 'cancelled';
    case UnknownEffect = 'unknown_effect';
    case NotConfigured = 'not_configured';
    case Expired = 'expired';
    case Revoked = 'revoked';
}
