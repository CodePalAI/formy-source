<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunItem;
use App\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * Deciding what reaches the library, and taking it back.
 *
 * Approving moves a document's current pointer from the version the run
 * started from to the version it produced — only if the pointer is still
 * where the run left it, so approving never discards a change made since.
 * Rejecting, and rolling back a whole run, move it back the same way. No file
 * and no version is ever deleted.
 */
class StudioReview
{
    public const DOCUMENT_CHANGED = 'document_changed';
    public const NOT_REVIEWABLE = 'not_reviewable';

    public function __construct(private StudioVersioning $versioning)
    {
    }

    /**
     * @return string|null  null on success, else a conflict code
     */
    public function approve(StudioRunItem $item, ?User $user): ?string
    {
        if (! $this->approvable($item)) {
            return self::NOT_REVIEWABLE;
        }

        return DB::transaction(function () use ($item, $user) {
            $document = $this->lock($item);
            if (! $this->approvable($item)) {
                return self::NOT_REVIEWABLE;
            }
            $result = $item->resultVersion;

            if ($document === null || $result === null) {
                return self::NOT_REVIEWABLE;
            }

            if ($document->current_version_id !== $item->base_version_id) {
                return self::DOCUMENT_CHANGED;
            }

            $this->versioning->makeCurrent($document, $result);
            $item->forceFill([
                'status' => StudioRunItem::STATUS_APPROVED,
                'reviewed_by' => $user?->id,
                'reviewed_at' => now(),
            ])->save();

            return null;
        });
    }

    /**
     * Reject a processed item. An item already approved is taken back: the
     * document returns to the version the run started from, if nothing has
     * moved it since.
     */
    public function reject(StudioRunItem $item, ?User $user): ?string
    {
        if (! $this->rejectable($item)) {
            return self::NOT_REVIEWABLE;
        }

        return DB::transaction(function () use ($item, $user) {
            $this->lock($item);
            if (! $this->rejectable($item)) {
                return self::NOT_REVIEWABLE;
            }

            if ($item->status === StudioRunItem::STATUS_APPROVED) {
                $conflict = $this->restoreBase($item);
                if ($conflict !== null) {
                    return $conflict;
                }
            }

            $item->forceFill([
                'status' => StudioRunItem::STATUS_REJECTED,
                'reviewed_by' => $user?->id,
                'reviewed_at' => now(),
            ])->save();

            return null;
        });
    }

    /**
     * @return array{approved: int, conflicts: list<array{document_id: string, reason: string}>}
     */
    public function approveGreen(StudioRun $run, ?User $user): array
    {
        $approved = 0;
        $conflicts = [];

        $run->items()->execution()
            ->where('status', StudioRunItem::STATUS_GREEN)
            ->with('resultVersion')
            ->chunkById(100, function ($items) use ($user, &$approved, &$conflicts) {
                foreach ($items as $item) {
                    $conflict = $this->approve($item, $user);
                    if ($conflict === null) {
                        $approved++;
                    } elseif ($item->status !== StudioRunItem::STATUS_APPROVED) {
                        // One approved in the meantime (the same request twice) is done, not a conflict.
                        $conflicts[] = ['document_id' => (string) $item->document_id, 'reason' => $conflict];
                    }
                }
            });

        return ['approved' => $approved, 'conflicts' => $conflicts];
    }

    /**
     * Undo a whole run: every approved document goes back to the version the
     * run started from, and nothing the run produced can be approved later.
     *
     * @return array{restored: int, conflicts: list<array{document_id: string, reason: string}>}
     */
    public function rollbackRun(StudioRun $run, ?User $user): array
    {
        $restored = 0;
        $conflicts = [];

        $run->items()->execution()
            ->whereIn('status', [...StudioRunItem::REVIEWABLE_STATUSES, StudioRunItem::STATUS_APPROVED])
            ->chunkById(100, function ($items) use (&$restored, &$conflicts) {
                foreach ($items as $item) {
                    DB::transaction(function () use ($item, &$restored, &$conflicts) {
                        $this->lock($item);
                        if ($item->status === StudioRunItem::STATUS_APPROVED) {
                            $conflict = $this->restoreBase($item);
                            if ($conflict !== null) {
                                $conflicts[] = ['document_id' => (string) $item->document_id, 'reason' => $conflict];

                                return;
                            }
                            $restored++;
                        } elseif (! in_array($item->status, StudioRunItem::REVIEWABLE_STATUSES, true)) {
                            // Rejected or undone in the meantime: nothing of it is left to take back.
                            return;
                        }

                        $item->forceFill(['status' => StudioRunItem::STATUS_ROLLED_BACK])->save();
                    });
                }
            });

        $run->forceFill([
            'status' => StudioRun::STATUS_ROLLED_BACK,
            'rolled_back_at' => now(),
            'rolled_back_by' => $user?->id,
        ])->save();

        return ['restored' => $restored, 'conflicts' => $conflicts];
    }

    /**
     * Every decision on a document takes its row first and then reads the item
     * again, so a decision that got there first (a second tab, a second person,
     * the undo of the whole run) is what this one sees, never the item as it
     * was read before the lock.
     */
    private function lock(StudioRunItem $item): ?StudioDocument
    {
        $document = StudioDocument::withTrashed()->whereKey($item->document_id)->lockForUpdate()->first();
        $item->refresh();

        return $document;
    }

    private function approvable(StudioRunItem $item): bool
    {
        return ! $item->is_preview
            && in_array($item->status, StudioRunItem::REVIEWABLE_STATUSES, true)
            && $item->result_version_id !== null
            // Nothing of a run that was undone is approved, whatever reached it late.
            && StudioRun::query()->whereKey($item->run_id)->value('status') !== StudioRun::STATUS_ROLLED_BACK;
    }

    private function rejectable(StudioRunItem $item): bool
    {
        return ! $item->is_preview
            && in_array($item->status, [...StudioRunItem::REVIEWABLE_STATUSES, StudioRunItem::STATUS_APPROVED], true);
    }

    private function restoreBase(StudioRunItem $item): ?string
    {
        $document = StudioDocument::withTrashed()->whereKey($item->document_id)->lockForUpdate()->first();
        $base = $item->baseVersion;

        if ($document === null || $base === null) {
            return self::NOT_REVIEWABLE;
        }

        if ($document->current_version_id !== $item->result_version_id) {
            return self::DOCUMENT_CHANGED;
        }

        $this->versioning->makeCurrent($document, $base);

        return null;
    }
}
