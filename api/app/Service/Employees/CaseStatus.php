<?php

namespace App\Service\Employees;

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeEvent;
use Illuminate\Support\Collection;

/**
 * A case's status, derived from its required items. Rules, in order:
 *
 *  1. never sent (no `sent_at`)                     → draft (טיוטה)
 *  2. any required item returned                    → returned (הוחזר לתיקון)
 *  3. every required item done (approved, or
 *     submitted where no review is needed)          → completed (קליטה הושלמה)
 *  4. nothing required is missing                   → review (ממתין לבדיקה ואישור)
 *  5. the hire has not opened the link              → sent (נשלח)
 *  6. the hire opened it, nothing submitted yet     → in_progress (קליטה בתהליך)
 *  7. otherwise (some submitted, some missing)      → waiting (ממתין למסמכים או לחתימות)
 *
 * A case with no required items at all is completed once sent.
 */
class CaseStatus
{
    /** @param Collection<int, EmployeeCaseItem> $items */
    public static function derive(EmployeeCase $case, Collection $items): string
    {
        if ($case->sent_at === null) {
            return EmployeeCase::STATUS_DRAFT;
        }

        $required = $items->filter(fn (EmployeeCaseItem $i) => $i->required);

        if ($required->contains(fn (EmployeeCaseItem $i) => $i->state === EmployeeCaseItem::STATE_REJECTED)) {
            return EmployeeCase::STATUS_RETURNED;
        }
        if ($required->every(fn (EmployeeCaseItem $i) => $i->isDone())) {
            return EmployeeCase::STATUS_COMPLETED;
        }
        if (! $required->contains(fn (EmployeeCaseItem $i) => $i->state === EmployeeCaseItem::STATE_MISSING)) {
            return EmployeeCase::STATUS_REVIEW;
        }
        $anySubmitted = $items->contains(fn (EmployeeCaseItem $i) => $i->state !== EmployeeCaseItem::STATE_MISSING);
        if ($case->first_opened_at === null && ! $anySubmitted) {
            return EmployeeCase::STATUS_SENT;
        }

        return $anySubmitted ? EmployeeCase::STATUS_WAITING : EmployeeCase::STATUS_IN_PROGRESS;
    }

    /** Recompute, store, and log a change. Returns the (possibly new) status. */
    public static function refresh(EmployeeCase $case): string
    {
        $items = $case->items()->get();
        $status = self::derive($case, $items);

        if ($status !== $case->status) {
            $from = $case->status;
            $case->status = $status;
            $case->status_changed_at = now();
            $case->completed_at = $status === EmployeeCase::STATUS_COMPLETED ? ($case->completed_at ?? now()) : null;
            $case->save();

            app(EmployeeAudit::class)->record($case->workspace_id, $case, 'case.status_changed', [
                'from' => $from,
                'to' => $status,
            ], null, EmployeeEvent::ACTOR_SYSTEM, 'case', $case->id);
        }

        return $status;
    }
}
