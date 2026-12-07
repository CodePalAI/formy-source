<?php

namespace App\Service\Forms\Submissions\Files;

enum CompletionReleaseState: string
{
    case Issued = 'issued';
    case Armed = 'armed';
    case Acquiring = 'acquiring';
    case Held = 'held';
    case Unattested = 'unattested';
    case Released = 'released';
    case Unknown = 'unknown';
}
