<?php

namespace App\Events\Evidence;

use Illuminate\Foundation\Events\Dispatchable;

/**
 * A background evidence task found something an operator must see: a failed
 * legacy freeze, a gap in mirrored roots, a plane that paused itself, an
 * outbox message that keeps failing. Listeners alert through the separate
 * channel in `evidence.alert_emails`. Context must hold identifiers and codes
 * only, never customer content.
 */
class EvidenceOperationalAlert
{
    use Dispatchable;

    /**
     * @param  array<string, scalar|null>  $context
     */
    public function __construct(
        public readonly string $code,
        public readonly array $context = [],
    ) {
    }
}
