<?php

namespace App\Service\Mcp\Control;

enum CancellationProofMode: string
{
    case Pending = 'pending';
    case Committed = 'committed';
}
