<?php

namespace App\Service\Mcp\Auth;

enum McpAuthorityPhase: string
{
    case Direct = 'direct';
    case Admission = 'admission';
    case Approval = 'approval';
    case Execution = 'execution';
    case Status = 'status';
    case Result = 'result';
}
