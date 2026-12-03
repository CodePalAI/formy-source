<?php

namespace App\Service\Employees;

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeDocumentType;
use App\Models\Employees\EmployeeSettings;
use App\Models\Workspace;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Closure;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;

/**
 * "Needs attention" (דורש טיפול): what HR should look at next, per file.
 *
 * Reasons, most urgent first (contract §2.3):
 *  - pension_overdue   the pension item is not done and its 28th has passed
 *  - review_waiting    items handed in and waiting for review (count, oldest)
 *  - rejected_unfixed  an item returned to the hire and not handed in again
 *  - pension_due       the pension 28th is within `pension_warn_days`
 *  - stalled           sent, in progress or waiting, with no hire activity for
 *                      the workspace's `stall_days`
 *  - not_opened        sent two or more days ago and never opened
 *  - link_expired      sent, not completed, and no link that still works
 *
 * Drafts, completed and archived files never need attention. One entry per
 * (file, reason). The overview and each register row use the same rules.
 */
class Attention
{
    public const ORDER = [
        'pension_overdue', 'review_waiting', 'rejected_unfixed', 'pension_due', 'stalled', 'not_opened', 'link_expired',
    ];

    public const NOT_OPENED_DAYS = 2;

    public const OVERVIEW_LIMIT = 12;

    /** The `withExists` constraint for "has a link that still works". */
    public static function usableLink(): Closure
    {
        return fn (Builder $q) => $q->whereNull('revoked_at')->where('expires_at', '>', now());
    }

    public static function stallDays(EmployeeSettings $settings): int
    {
        return max(1, (int) ($settings->stall_days ?: config('employees.attention.stall_days', 5)));
    }

    /**
     * One file's reasons, unsorted. `$items` need their document type.
     *
     * @param Collection<int, EmployeeCaseItem> $items
     * @return list<array{reason: string, detail: array<string, mixed>, at: ?string, rank: int, sort: int}>
     */
    public function forCase(EmployeeCase $case, Collection $items, bool $hasUsableLink, int $stallDays, ?CarbonInterface $now = null): array
    {
        if ($case->archived_at !== null || $case->sent_at === null
            || in_array($case->status, [EmployeeCase::STATUS_DRAFT, EmployeeCase::STATUS_COMPLETED], true)) {
            return [];
        }

        $now = CarbonImmutable::instance($now ?? now());
        $out = [];

        $review = $items->filter(fn (EmployeeCaseItem $i) => $i->state === EmployeeCaseItem::STATE_REVIEW);
        if ($review->isNotEmpty()) {
            $oldest = $review->min(fn (EmployeeCaseItem $i) => $i->submitted_at?->getTimestamp() ?? $now->getTimestamp());
            $days = self::daysSince(CarbonImmutable::createFromTimestamp($oldest), $now);
            $out[] = $this->entry('review_waiting', ['days' => $days, 'count' => $review->count()], CarbonImmutable::createFromTimestamp($oldest), $days);
        }

        $pension = $items->first(fn (EmployeeCaseItem $i) => $i->documentType?->kind === EmployeeDocumentType::KIND_PENSION && $i->required);
        if ($pension !== null && ! $pension->isDone()) {
            $due = $pension->due_date ?? PensionDeadline::for($case->start_date, $now);
            $left = PensionDeadline::daysLeft($due, $now);
            $warn = (int) config('employees.attention.pension_warn_days', 5);
            $detail = ['due_date' => $due->toDateString(), 'item' => self::itemRef($pension)];
            if ($left < 0) {
                $out[] = $this->entry('pension_overdue', ['days' => -$left] + $detail, $due, -$left);
            } elseif ($left <= $warn) {
                $out[] = $this->entry('pension_due', ['days' => $left] + $detail, $due, -$left);
            }
        }

        $rejected = $items->filter(fn (EmployeeCaseItem $i) => $i->state === EmployeeCaseItem::STATE_REJECTED)
            ->sortBy(fn (EmployeeCaseItem $i) => $i->reviewed_at?->getTimestamp() ?? 0);
        if ($rejected->isNotEmpty()) {
            $first = $rejected->first();
            $at = $first->reviewed_at ?? $now;
            $days = self::daysSince($at, $now);
            $out[] = $this->entry('rejected_unfixed', ['days' => $days, 'count' => $rejected->count(), 'item' => self::itemRef($first)], $at, $days);
        }

        if (in_array($case->status, [EmployeeCase::STATUS_SENT, EmployeeCase::STATUS_IN_PROGRESS, EmployeeCase::STATUS_WAITING], true)) {
            $last = $case->last_hire_activity_at ?? $case->sent_at;
            $days = self::daysSince($last, $now);
            if ($days >= $stallDays) {
                $out[] = $this->entry('stalled', ['days' => $days], $last, $days);
            }
        }

        if ($case->first_opened_at === null) {
            $days = self::daysSince($case->sent_at, $now);
            if ($days >= self::NOT_OPENED_DAYS) {
                $out[] = $this->entry('not_opened', ['days' => $days], $case->sent_at, $days);
            }
        }

        if (! $hasUsableLink) {
            $out[] = $this->entry('link_expired', [], null, 0);
        }

        return $out;
    }

    /**
     * The overview's list: every open file's reasons, most urgent first.
     *
     * @return array{total: int, entries: list<array<string, mixed>>, case_ids: list<int>}
     */
    public function overview(Workspace $workspace, int $limit = self::OVERVIEW_LIMIT): array
    {
        $stallDays = self::stallDays(EmployeeSettings::forWorkspace($workspace));
        $entries = [];
        $caseIds = [];

        $this->candidates($workspace)->chunkById(500, function (Collection $cases) use (&$entries, &$caseIds, $stallDays) {
            foreach ($cases as $case) {
                $reasons = $this->forCase($case, $case->items, (bool) $case->has_usable_link, $stallDays);
                if ($reasons !== []) {
                    $caseIds[] = (int) $case->id;
                }
                foreach ($reasons as $reason) {
                    $entries[] = ['case' => [
                        'id' => $case->id,
                        'full_name' => $case->full_name,
                        'contract_type_name' => $case->contractType?->name,
                        'status' => $case->status,
                    ]] + $reason;
                }
            }
        });

        $entries = self::sort($entries);

        return [
            'total' => count($entries),
            'entries' => array_map(fn (array $e) => self::public($e, true), array_slice($entries, 0, $limit)),
            'case_ids' => $caseIds,
        ];
    }

    /** Ids of the workspace's files that need attention (the register's `attention=1`). */
    public function caseIds(Workspace $workspace): array
    {
        return $this->overview($workspace, 0)['case_ids'];
    }

    /**
     * A register row's reasons, most urgent first, as `[{reason, detail}]`.
     *
     * @param Collection<int, EmployeeCaseItem> $items
     */
    public function forRow(EmployeeCase $case, Collection $items, bool $hasUsableLink, int $stallDays): array
    {
        return array_map(fn (array $e) => self::public($e, false), self::sort($this->forCase($case, $items, $hasUsableLink, $stallDays)));
    }

    private function candidates(Workspace $workspace): Builder
    {
        return EmployeeCase::query()
            ->where('workspace_id', $workspace->id)
            ->whereNull('archived_at')
            ->whereNotNull('sent_at')
            ->whereNotIn('status', [EmployeeCase::STATUS_DRAFT, EmployeeCase::STATUS_COMPLETED])
            ->select(['id', 'workspace_id', 'full_name', 'contract_type_id', 'status', 'start_date', 'sent_at', 'first_opened_at', 'last_hire_activity_at', 'completed_at', 'archived_at'])
            ->with([
                'contractType:id,name',
                'items' => fn ($q) => $q->select(['id', 'case_id', 'document_type_id', 'state', 'required', 'due_date', 'submitted_at', 'reviewed_at']),
                'items.documentType:id,key,index_number,name,kind,position',
            ])
            ->withExists(['links as has_usable_link' => self::usableLink()]);
    }

    /** @param list<array<string, mixed>> $entries */
    private static function sort(array $entries): array
    {
        usort($entries, fn (array $a, array $b) => [$a['rank'], -$a['sort'], $a['case']['id'] ?? 0] <=> [$b['rank'], -$b['sort'], $b['case']['id'] ?? 0]);

        return $entries;
    }

    private static function public(array $entry, bool $withCase): array
    {
        $out = [];
        if ($withCase) {
            $out['case'] = $entry['case'];
        }
        $out['reason'] = $entry['reason'];
        $out['detail'] = (object) $entry['detail'];
        if ($withCase) {
            $out['at'] = $entry['at'];
        }

        return $out;
    }

    private function entry(string $reason, array $detail, ?CarbonInterface $at, int $sort): array
    {
        return [
            'reason' => $reason,
            'detail' => $detail,
            'at' => $at?->toIso8601String(),
            'rank' => (int) array_search($reason, self::ORDER, true),
            'sort' => $sort,
        ];
    }

    private static function itemRef(EmployeeCaseItem $item): array
    {
        return [
            'id' => $item->id,
            'index' => (string) $item->documentType?->index_number,
            'name' => $item->documentType?->name,
        ];
    }

    private static function daysSince(?CarbonInterface $at, CarbonInterface $now): int
    {
        if ($at === null) {
            return 0;
        }

        return max(0, (int) floor(CarbonImmutable::instance($at)->diffInSeconds($now, false) / 86400));
    }
}
