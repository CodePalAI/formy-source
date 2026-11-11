<?php

declare(strict_types=1);

namespace App\Jobs\Evidence;

use App\Models\Evidence\EvidenceOutboxMessage;
use App\Services\Evidence\Processing\EvidenceProcessor;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeUniqueUntilProcessing;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

final class AdvanceEvidenceRequest implements OutboxJob, ShouldBeUniqueUntilProcessing, ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public int $tries;
    public array $backoff;
    public int $uniqueFor = 600;

    public function __construct(public readonly string $requestId, public readonly ?int $outboxId = null)
    {
        $this->tries = (int) config('evidence.processing.max_attempts', 12);
        $base = (int) config('evidence.processing.backoff_base_seconds', 30);
        $max = (int) config('evidence.processing.backoff_max_seconds', 3600);
        $retryCount = max(0, $this->tries - 1);
        $this->backoff = $retryCount === 0 ? [] : array_map(
            static fn (int $i): int => min($base * (2 ** $i), $max),
            range(0, $retryCount - 1),
        );
    }

    public static function fromOutbox(EvidenceOutboxMessage $message): self
    {
        return new self((string) ($message->payload['request_id'] ?? ''), (int) $message->id);
    }

    public function uniqueId(): string
    {
        return $this->requestId;
    }

    public function handle(EvidenceProcessor $processor): void
    {
        $processor->advance($this->requestId);
        if ($this->outboxId !== null) {
            EvidenceOutboxMessage::markProcessed($this->outboxId);
        }
    }
}
