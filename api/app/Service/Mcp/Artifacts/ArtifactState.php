<?php

namespace App\Service\Mcp\Artifacts;

enum ArtifactState: string
{
    case Pending = 'pending';
    case Available = 'available';
    case Purging = 'purging';
    case Purged = 'purged';
}
