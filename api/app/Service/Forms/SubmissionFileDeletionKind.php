<?php

declare(strict_types=1);

namespace App\Service\Forms;

enum SubmissionFileDeletionKind: string
{
    case File = 'file';
    case EvidencePrefix = 'evidence_prefix';
    case Inventory = 'inventory';
}
