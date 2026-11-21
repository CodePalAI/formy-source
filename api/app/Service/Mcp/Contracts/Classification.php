<?php

namespace App\Service\Mcp\Contracts;

enum Classification: string
{
    case Direct = 'direct';
    case ApprovalGated = 'approval_gated';
    case BrowserCompleted = 'browser_completed';
    case Excluded = 'excluded';
}
