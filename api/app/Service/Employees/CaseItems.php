<?php

namespace App\Service\Employees;

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeDocumentType;
use App\Models\Employees\EmployeeEvent;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * The items of an employee file, and every change of an item's state.
 *
 * `sync()` gives a case one item per document its contract type requires: the
 * catalog entries required for everyone or for this contract type, plus the
 * contract type's extra documents. An item that is no longer required and
 * still missing is removed; one that already has something in it is kept and
 * marked optional, so nothing a hire submitted disappears.
 *
 * Every transition records an event and refreshes the case status.
 */
class CaseItems
{
    public function __construct(private EmployeeAudit $audit)
    {
    }

    public function sync(EmployeeCase $case): void
    {
        $case->loadMissing('contractType');
        $contractType = $case->contractType;
        $extra = array_map('intval', $contractType?->extra_document_type_ids ?? []);

        $types = EmployeeDocumentType::query()
            ->where('workspace_id', $case->workspace_id)
            ->active()
            ->orderBy('position')
            ->orderBy('index_number')
            ->get()
            ->filter(fn (EmployeeDocumentType $t) => $t->requiredFor($contractType) || in_array($t->id, $extra, true));

        DB::transaction(function () use ($case, $types) {
            $existing = $case->items()->get()->keyBy('document_type_id');

            foreach ($types as $type) {
                $item = $existing->get($type->id);
                $due = $this->dueDate($case, $type);
                if ($item === null) {
                    $case->items()->create([
                        'document_type_id' => $type->id,
                        'state' => EmployeeCaseItem::STATE_MISSING,
                        'required' => true,
                        'due_date' => $due,
                    ]);
                } else {
                    $item->forceFill(['required' => true, 'due_date' => $due])->save();
                }
            }

            foreach ($existing as $typeId => $item) {
                if ($types->contains('id', $typeId)) {
                    continue;
                }
                if ($item->state === EmployeeCaseItem::STATE_MISSING && $item->pages()->doesntExist()) {
                    $item->delete();
                } else {
                    $item->forceFill(['required' => false])->save();
                }
            }
        });

        CaseStatus::refresh($case->fresh());
    }

    private function dueDate(EmployeeCase $case, EmployeeDocumentType $type): ?string
    {
        $rule = $type->due_rule ?? [];
        if ($type->kind === EmployeeDocumentType::KIND_PENSION || ($rule['type'] ?? null) === 'monthly') {
            return PensionDeadline::for($case->start_date)->toDateString();
        }
        if (($rule['type'] ?? null) === 'before_start' && $case->start_date !== null) {
            return $case->start_date->copy()->subDays((int) ($rule['days'] ?? 0))->toDateString();
        }

        return null;
    }

    /** The hire (or HR on their behalf) hands an item in: waiting for review, or done when no review is needed. */
    public function submit(EmployeeCaseItem $item, ?User $by = null, array $meta = []): EmployeeCaseItem
    {
        $item->loadMissing(['documentType', 'case']);
        $this->assertNotFinal($item);

        $item->forceFill([
            'state' => $item->documentType->requires_review ? EmployeeCaseItem::STATE_REVIEW : EmployeeCaseItem::STATE_SUBMITTED,
            'submitted_at' => now(),
            'draft' => null,
        ])->save();

        if ($by === null) {
            $item->case->forceFill(['last_hire_activity_at' => now()])->save();
        }

        $this->audit->record($item->case->workspace_id, $item->case, 'item.submitted', $meta + [
            'document' => $item->documentType->name,
            'index_number' => $item->documentType->index_number,
        ], $by, $by === null ? EmployeeEvent::ACTOR_HIRE : EmployeeEvent::ACTOR_USER, 'item', $item->id);

        CaseStatus::refresh($item->case);

        return $item;
    }

    public function approve(EmployeeCaseItem $item, User $by): EmployeeCaseItem
    {
        $item->loadMissing(['documentType', 'case']);
        if (! in_array($item->state, [EmployeeCaseItem::STATE_REVIEW, EmployeeCaseItem::STATE_SUBMITTED, EmployeeCaseItem::STATE_REJECTED], true)) {
            throw new InvalidArgumentException('Only a submitted item can be approved.');
        }

        $item->forceFill([
            'state' => EmployeeCaseItem::STATE_APPROVED,
            'reviewed_at' => now(),
            'reviewed_by' => $by->id,
            'rejection_reason' => null,
        ])->save();

        $this->audit->record($item->case->workspace_id, $item->case, 'item.approved', [
            'document' => $item->documentType->name,
            'index_number' => $item->documentType->index_number,
        ], $by, EmployeeEvent::ACTOR_USER, 'item', $item->id);

        CaseStatus::refresh($item->case);

        return $item;
    }

    public function reject(EmployeeCaseItem $item, User $by, string $reason): EmployeeCaseItem
    {
        $item->loadMissing(['documentType', 'case']);
        if ($item->state === EmployeeCaseItem::STATE_MISSING) {
            throw new InvalidArgumentException('A missing item cannot be returned.');
        }

        $item->forceFill([
            'state' => EmployeeCaseItem::STATE_REJECTED,
            'reviewed_at' => now(),
            'reviewed_by' => $by->id,
            'rejection_reason' => $reason,
            'rejection_count' => $item->rejection_count + 1,
        ])->save();

        // The reason is HR's own words to the hire; it is kept on the item, not in the log.
        $this->audit->record($item->case->workspace_id, $item->case, 'item.rejected', [
            'document' => $item->documentType->name,
            'index_number' => $item->documentType->index_number,
        ], $by, EmployeeEvent::ACTOR_USER, 'item', $item->id);

        CaseStatus::refresh($item->case);

        return $item;
    }

    /** Undo a decision: back to waiting for review. */
    public function reopen(EmployeeCaseItem $item, User $by): EmployeeCaseItem
    {
        $item->loadMissing(['documentType', 'case']);
        if (! in_array($item->state, [EmployeeCaseItem::STATE_APPROVED, EmployeeCaseItem::STATE_REJECTED, EmployeeCaseItem::STATE_SUBMITTED], true)) {
            throw new InvalidArgumentException('Only a decided item can be reopened.');
        }

        $item->forceFill([
            'state' => EmployeeCaseItem::STATE_REVIEW,
            'reviewed_at' => null,
            'reviewed_by' => null,
        ])->save();

        $this->audit->record($item->case->workspace_id, $item->case, 'item.reopened', [
            'document' => $item->documentType->name,
            'index_number' => $item->documentType->index_number,
        ], $by, EmployeeEvent::ACTOR_USER, 'item', $item->id);

        CaseStatus::refresh($item->case);

        return $item;
    }

    private function assertNotFinal(EmployeeCaseItem $item): void
    {
        if ($item->state === EmployeeCaseItem::STATE_APPROVED) {
            throw new InvalidArgumentException('An approved item cannot be submitted again.');
        }
    }
}
