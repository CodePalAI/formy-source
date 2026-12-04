<?php

namespace App\Service\Enterprise;

use RuntimeException;

/**
 * A charge the pooled quota cannot take. Internal: the metric services turn it
 * into what their callers expect (a plan-limit refusal for AI, a denied
 * receipt for messaging).
 */
final class EnterpriseQuotaExceeded extends RuntimeException
{
    public function __construct(
        public readonly int $contractId,
        public readonly string $metric,
        public readonly int $used,
        public readonly int $limit,
        public readonly int $units,
    ) {
        parent::__construct(sprintf('Enterprise quota %s exhausted for contract %d (%d/%d).', $metric, $contractId, $used, $limit));
    }
}
