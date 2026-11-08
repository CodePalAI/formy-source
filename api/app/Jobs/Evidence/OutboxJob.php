<?php

namespace App\Jobs\Evidence;

use App\Models\Evidence\EvidenceOutboxMessage;

/**
 * A queued job dispatched from the evidence outbox. Implementations are
 * idempotent and call `EvidenceOutboxMessage::markProcessed($outboxId)` when
 * they finish successfully.
 */
interface OutboxJob
{
    public static function fromOutbox(EvidenceOutboxMessage $message): self;
}
