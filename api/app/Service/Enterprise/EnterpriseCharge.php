<?php

namespace App\Service\Enterprise;

use App\Models\Enterprise\EnterpriseUsageCounter;
use App\Models\Enterprise\EnterpriseUsageLedgerEntry;

/**
 * The outcome of one {@see EnterpriseQuota::charge()}.
 */
final class EnterpriseCharge
{
    public function __construct(
        public readonly EnterpriseUsageLedgerEntry $entry,
        public readonly EnterpriseUsageCounter $counter,
        public readonly bool $replayed = false,
    ) {
    }
}
