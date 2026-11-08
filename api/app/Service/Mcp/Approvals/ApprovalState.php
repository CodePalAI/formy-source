<?php

namespace App\Service\Mcp\Approvals;

enum ApprovalState: string
{
    case Pending = 'pending';
    case Approved = 'approved';
    case Denied = 'denied';
    case Expired = 'expired';
    case Revoked = 'revoked';
    case Stale = 'stale';
    case Cancelled = 'cancelled';
}
