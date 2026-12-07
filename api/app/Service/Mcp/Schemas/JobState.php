<?php

namespace App\Service\Mcp\Schemas;

enum JobState: string
{
    case AwaitingApproval = 'awaiting_approval';
    case Queued = 'queued';
    case Running = 'running';
    case Accepted = 'accepted';
    case Delivered = 'delivered';
    case Succeeded = 'succeeded';
    case PartiallySucceeded = 'partially_succeeded';
    case Failed = 'failed';
    case Cancelled = 'cancelled';
    case Uncertain = 'uncertain';
    case Expired = 'expired';
    case Denied = 'denied';
    case Revoked = 'revoked';
    case Stale = 'stale';
}
