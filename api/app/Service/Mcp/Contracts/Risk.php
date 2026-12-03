<?php

namespace App\Service\Mcp\Contracts;

enum Risk: string
{
    case Read = 'read';
    case DraftEdit = 'draft_edit';
    case Configuration = 'configuration';
    case LiveChange = 'live_change';
    case ExternalEffect = 'external_effect';
    case Export = 'export';
    case Administration = 'administration';
    case Destructive = 'destructive';
    case Secret = 'secret';
    case HumanIdentity = 'human_identity';
    case Payment = 'payment';
    case Excluded = 'excluded';

    public function classification(): Classification
    {
        return match ($this) {
            self::Read, self::DraftEdit => Classification::Direct,
            self::Secret, self::HumanIdentity, self::Payment => Classification::BrowserCompleted,
            self::Excluded => Classification::Excluded,
            default => Classification::ApprovalGated,
        };
    }
}
