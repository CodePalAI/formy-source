<?php

namespace App\Services\Evidence\Retention;

use App\Models\Evidence\EvidenceOutboxMessage;
use App\Models\Evidence\EvidenceHold;
use App\Models\Evidence\EvidenceRequest;
use App\Models\Workspace;
use App\Services\Evidence\Copies\CopyTokenService;
use App\Services\Evidence\Outbox\OutboxTopics;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use InvalidArgumentException;

class EvidenceDeletion
{
    public const REASON_CODES = ['customer_deletion', 'workspace_deletion', 'account_deletion', 'retention', 'legal'];

    public function __construct(private CopyTokenService $copyTokens)
    {
    }

    public function revoke(EvidenceRequest $request, array $actor, string $reasonCode): void
    {
        if (! in_array($reasonCode, self::REASON_CODES, true)) {
            throw new InvalidArgumentException('Invalid evidence deletion reason.');
        }

        DB::transaction(function () use ($request, $actor, $reasonCode) {
            $locked = $this->lockRequestForDeletion($request->id);

            if ($locked->access_revoked_at === null) {
                $locked->forceFill(['access_revoked_at' => now()])->save();
            }

            $this->copyTokens->revokeAll($locked);

            // The first request wins, as it does for the outbox message: a
            // workspace cascade after an account deletion must not rewrite
            // who asked for the deletion and why.
            $locked->forceFill([
                'deletion_requested_at' => $locked->deletion_requested_at ?? now(),
                'deletion_reason_code' => $locked->deletion_reason_code ?? $reasonCode,
                'deletion_requested_by' => $locked->deletion_requested_by ?? $actor,
            ])->save();

            if ($this->isHeld($locked)) {
                $this->markDeletionWaitingOnHold($locked);

                return;
            }

            $this->enqueueDeletion($locked, (array) $locked->deletion_requested_by, (string) $locked->deletion_reason_code);
        });
    }

    /**
     * Locks are always taken in workspace-row then request-row order. Hold placement/release and deletion use
     * the same order, so a workspace/request hold cannot be inserted or released between the hold check and the
     * destructive decision.
     */
    public function lockRequestForDeletion(string $requestId): EvidenceRequest
    {
        $request = EvidenceRequest::query()->whereKey($requestId)->firstOrFail();
        Workspace::query()->whereKey($request->workspace_id)->lockForUpdate()->first();

        return EvidenceRequest::query()->whereKey($requestId)->lockForUpdate()->firstOrFail();
    }

    public function isHeld(EvidenceRequest $request): bool
    {
        return EvidenceHold::query()
            ->whereNull('released_at')
            ->where(function ($query) use ($request) {
                $query->where(function ($inner) use ($request) {
                    $inner->where('scope_type', 'request')->where('scope_ref', (string) $request->id);
                })->orWhere(function ($inner) use ($request) {
                    $inner->where('scope_type', 'workspace')->where('scope_ref', (string) $request->workspace_id);
                });
            })
            ->exists();
    }

    public function markDeletionWaitingOnHold(EvidenceRequest $request): void
    {
        $request->forceFill([
            'status' => EvidenceRequest::STATUS_ATTENTION_REQUIRED,
            'attention_reason' => 'deletion_preserved_by_hold',
            'attention_detail' => [
                'code' => 'deletion_requested_preserved_by_hold',
                'message' => 'Deletion requested; evidence preserved by active hold.',
                'deletion_requested_at' => $request->deletion_requested_at?->toJSON(),
                'reason_code' => $request->deletion_reason_code,
            ],
        ])->save();
    }

    public function enqueueDeletion(EvidenceRequest $request, array $actor, string $reasonCode): EvidenceOutboxMessage
    {
        $message = EvidenceOutboxMessage::query()->firstOrNew(['idempotency_key' => 'delete:' . $request->id]);
        if (! $message->exists) {
            $message->fill([
                'topic' => OutboxTopics::DELETE,
                'evidence_request_id' => $request->id,
                'payload' => ['request_id' => $request->id, 'actor' => $actor, 'reason_code' => $reasonCode],
                'available_at' => now(),
            ]);
        }

        $message->forceFill([
            'processed_at' => null,
            'locked_until' => null,
            'last_error' => null,
        ])->save();

        return $message;
    }

    public function enqueuePendingForReleasedHold(EvidenceHold $hold): int
    {
        return DB::transaction(function () use ($hold): int {
            $current = EvidenceHold::query()->whereKey($hold->id)->firstOrFail();
            $this->lockScope($current->scope_type, $current->scope_ref);
            $lockedHold = EvidenceHold::query()->whereKey($hold->id)->lockForUpdate()->firstOrFail();

            $query = EvidenceRequest::query()
                ->whereNotNull('deletion_requested_at')
                ->where('attention_reason', 'deletion_preserved_by_hold');

            if ($lockedHold->scope_type === 'request') {
                $query->whereKey($lockedHold->scope_ref);
            } else {
                $query->where('workspace_id', $lockedHold->scope_ref);
            }

            $count = 0;
            $query->get()->each(function (EvidenceRequest $request) use (&$count): void {
                $locked = EvidenceRequest::query()->whereKey($request->id)->lockForUpdate()->firstOrFail();
                if ($this->isHeld($locked)) {
                    return;
                }

                $actor = (array) $locked->deletion_requested_by;
                $reasonCode = (string) ($locked->deletion_reason_code ?: 'customer_deletion');
                $this->enqueueDeletion($locked, $actor, $reasonCode);
                $locked->forceFill(['attention_reason' => null, 'attention_detail' => null])->save();
                $count++;
            });

            return $count;
        });
    }

    public function destroyAppSide(EvidenceRequest $request): void
    {
        $request->forceFill([
            'completion_payload' => null,
            'completion_jws' => null,
            'manifest_attestation' => null,
            'delivery_attestation' => null,
            'inventory_proof' => null,
            'attention_reason' => null,
            'attention_detail' => null,
        ])->save();

        $request->refresh();
        DB::afterCommit(fn () => $this->deleteLocalFiles($request));
    }

    public function lockScope(string $scopeType, string $scopeRef): void
    {
        if ($scopeType === 'request') {
            $request = EvidenceRequest::query()->whereKey($scopeRef)->first();
            if ($request) {
                Workspace::query()->whereKey($request->workspace_id)->lockForUpdate()->first();
                EvidenceRequest::query()->whereKey($scopeRef)->lockForUpdate()->first();
            }

            return;
        }

        if ($scopeType === 'workspace') {
            Workspace::query()->whereKey($scopeRef)->lockForUpdate()->first();
        }
    }

    private function deleteLocalFiles(EvidenceRequest $request): void
    {
        foreach ($request->objects()->get() as $object) {
            try {
                Storage::disk($object->disk)->delete($object->path);
            } catch (\Throwable $exception) {
                report($exception);
            }
        }

        foreach ([config('evidence.staging_disk'), config('evidence.storage_disk')] as $disk) {
            if (! is_string($disk) || $disk === '') {
                continue;
            }
            try {
                Storage::disk($disk)->deleteDirectory('evidence/staging/' . $request->id);
                Storage::disk($disk)->deleteDirectory('evidence/packages/' . $request->id);
            } catch (\Throwable $exception) {
                report($exception);
            }
        }
    }

}
