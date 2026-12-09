<?php

namespace App\Jobs\Evidence;

use App\Events\Evidence\EvidenceOperationalAlert;
use App\Models\Evidence\EvidenceOutboxMessage;
use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\PlaneException;
use App\Services\Evidence\Retention\EvidenceDeletion;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;

class RequestPlaneDeletion implements OutboxJob, ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public int $tries = 12;

    public function __construct(
        public string $requestId,
        public array $actor,
        public string $reasonCode,
        public ?int $outboxId = null,
    ) {
    }

    public static function fromOutbox(EvidenceOutboxMessage $message): self
    {
        $payload = $message->payload ?? [];

        return new self(
            (string) ($payload['request_id'] ?? $message->evidence_request_id),
            (array) ($payload['actor'] ?? []),
            (string) ($payload['reason_code'] ?? 'customer_deletion'),
            (int) $message->id,
        );
    }

    public function backoff(): array
    {
        return [30, 60, 120, 240, 480, 960, 1800, 3600];
    }

    public function handle(EvidencePlane $plane, EvidenceDeletion $deletions): void
    {
        DB::transaction(function () use ($plane, $deletions): void {
            $request = $deletions->lockRequestForDeletion($this->requestId);
            if ($deletions->isHeld($request)) {
                $deletions->markDeletionWaitingOnHold($request);
                if ($this->outboxId !== null) {
                    EvidenceOutboxMessage::markProcessed($this->outboxId);
                }

                return;
            }

            try {
                $plane->requestDeletion($this->requestId, $this->actor, $this->reasonCode);
            } catch (PlaneException $exception) {
                if ($exception->errorCode === PlaneException::ERROR_NOT_FOUND && $this->neverReachedPlane($request, $deletions)) {
                    if ($this->outboxId !== null) {
                        EvidenceOutboxMessage::markProcessed($this->outboxId);
                    }

                    $deletions->destroyAppSide($request);

                    return;
                }
                if ($exception->errorCode !== PlaneException::ERROR_DELETED && $exception->httpStatus !== 423) {
                    throw $exception;
                }
            }

            $deletions->destroyAppSide($request);

            if ($this->outboxId !== null) {
                EvidenceOutboxMessage::markProcessed($this->outboxId);
            }
        });
    }

    private function neverReachedPlane(EvidenceRequest $request, EvidenceDeletion $deletions): bool
    {
        $request->load('objects');

        return blank($request->manifest_digest)
            && blank($request->completion_id)
            && ! $deletions->isHeld($request)
            && $request->objects->every(fn ($object): bool => $object->plane_state === 'staged');
    }

    public function failed(?\Throwable $exception): void
    {
        Event::dispatch(new EvidenceOperationalAlert('plane_deletion_failed', ['request_id' => $this->requestId, 'reason_code' => $this->reasonCode]));
    }
}
