<?php

declare(strict_types=1);

namespace App\Service\Forms\Submissions\Completion;

enum CompletionFailure: string
{
    case InvalidEnvelope = 'native_completion_invalid_envelope';
    case LimitExceeded = 'native_completion_limit_exceeded';
    case UnsupportedObligation = 'native_completion_unsupported_obligation';
    case InvalidDeadline = 'native_completion_invalid_deadline';
    case PotentialExceeded = 'native_completion_potential_exceeded';
    case InvalidReceipt = 'native_completion_invalid_receipt';
}
