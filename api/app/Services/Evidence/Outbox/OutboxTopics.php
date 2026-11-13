<?php

namespace App\Services\Evidence\Outbox;

/**
 * Transactional outbox topics and the job each one dispatches.
 *
 * A message is written in the same transaction as the change it announces.
 * `evidence:dispatch-outbox` locks due messages and dispatches their job; the
 * job marks the message processed only after it succeeds, so a lost dispatch
 * is retried when the lock lapses.
 */
final class OutboxTopics
{
    public const ADVANCE = 'evidence.request.advance';

    public const DELIVERY = 'evidence.delivery.submit';

    public const DELETE = 'evidence.request.delete';

    /**
     * @var array<string, class-string<\App\Jobs\Evidence\OutboxJob>>
     */
    public const JOBS = [
        self::ADVANCE => \App\Jobs\Evidence\AdvanceEvidenceRequest::class,
        self::DELIVERY => \App\Jobs\Evidence\SubmitEvidenceDelivery::class,
        self::DELETE => \App\Jobs\Evidence\RequestPlaneDeletion::class,
    ];
}
