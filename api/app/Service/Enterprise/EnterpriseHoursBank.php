<?php

namespace App\Service\Enterprise;

use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseContractDocument;
use App\Models\Enterprise\EnterpriseHoursEntry;
use App\Models\User;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Explicit, separately reserved development and support allowances for new
 * approvals. Grandfathered entries retain their original uncapped accounting.
 */
final class EnterpriseHoursBank
{
    private const TRANSITIONS = [
        EnterpriseHoursEntry::STATUS_ESTIMATE => [EnterpriseHoursEntry::STATUS_APPROVED, EnterpriseHoursEntry::STATUS_CANCELLED],
        EnterpriseHoursEntry::STATUS_APPROVED => [EnterpriseHoursEntry::STATUS_ESTIMATE, EnterpriseHoursEntry::STATUS_IN_PROGRESS, EnterpriseHoursEntry::STATUS_DONE, EnterpriseHoursEntry::STATUS_CANCELLED],
        EnterpriseHoursEntry::STATUS_IN_PROGRESS => [EnterpriseHoursEntry::STATUS_ESTIMATE, EnterpriseHoursEntry::STATUS_DONE, EnterpriseHoursEntry::STATUS_CANCELLED],
        EnterpriseHoursEntry::STATUS_DONE => [EnterpriseHoursEntry::STATUS_DONE],
        EnterpriseHoursEntry::STATUS_CANCELLED => [],
    ];

    private const DETAILS = ['title', 'description', 'category', 'workspace_id', 'deduct_from', 'link', 'estimate_half_hours'];

    public function summary(EnterpriseContract $contract): array
    {
        return $this->summarize($contract, $contract->hoursEntries()->orderBy('created_at')->orderBy('id')->get());
    }

    /** Shared by the live meters and the quarter-end PDF/workbook. */
    public function summarize(EnterpriseContract $contract, Collection $rows): array
    {
        $bank = $contract->quota('hours');
        $support = $contract->quota('support_hours');
        $bankHalf = $bank === null ? null : $bank * 2;
        $bankDeducted = $legacyOverage = $overage = $free = $committed = $supportUsed = $supportCommitted = $overageCommitted = 0;
        $overageHalfAgorot = 0;
        $legacyBankDeducted = 0;
        $legacyBankEntries = [];
        $categories = [];
        $rows = $rows->where('status', '!=', EnterpriseHoursEntry::STATUS_CANCELLED);

        foreach ($rows as $entry) {
            $actual = (int) ($entry->actual_half_hours ?? 0);
            $pending = in_array($entry->status, ['approved', 'in_progress'], true)
                ? max(0, (int) ($entry->approved_half_hours ?? $entry->estimate_half_hours ?? 0) - $actual)
                : 0;
            if ($entry->usesLegacyApproval() && $entry->actual_half_hours !== null) {
                $pending = 0;
            }
            $categories[$entry->category] ??= ['included_hours' => 0, 'bank_hours' => 0, 'overage_hours' => 0, 'free_hours' => 0];
            if ($entry->usesSupportAllowance()) {
                $supportUsed += $actual;
                $supportCommitted += $pending;
                $categories[$entry->category]['included_hours'] += $actual / 2;
            } elseif (! $entry->isDeductible()) {
                $free += $actual;
                $categories[$entry->category]['free_hours'] += $actual / 2;
            } elseif ($entry->deduct_from === EnterpriseHoursEntry::DEDUCT_OVERAGE) {
                $overage += $actual;
                $rate = $entry->usesLegacyApproval() ? $contract->hour_rate_agorot : ($entry->approved_hour_rate_agorot ?? $contract->hour_rate_agorot);
                $overageHalfAgorot += $actual * (int) $rate;
                $overageCommitted += $pending;
                $categories[$entry->category]['overage_hours'] += $actual / 2;
            } else {
                $bankDeducted += $actual;
                $committed += $pending;
                $categories[$entry->category]['bank_hours'] += $actual / 2;
                if ($entry->usesLegacyApproval()) {
                    $legacyBankDeducted += $actual;
                    $legacyBankEntries[] = $entry;
                }
            }
        }

        // Only grandfathered work can overflow automatically. Capped approvals
        // keep their explicit allocation even when legacy work exhausts the bank.
        $legacyOverage = $bankHalf === null ? 0 : min($legacyBankDeducted, max(0, $bankDeducted - $bankHalf));
        $used = $bankDeducted - $legacyOverage;
        $overage += $legacyOverage;
        $overageHalfAgorot += $legacyOverage * (int) $contract->hour_rate_agorot;
        $unallocated = $legacyOverage;
        foreach (array_reverse($legacyBankEntries) as $entry) {
            $allocated = min($unallocated, (int) $entry->actual_half_hours);
            $categories[$entry->category]['bank_hours'] -= $allocated / 2;
            $categories[$entry->category]['overage_hours'] += $allocated / 2;
            $unallocated -= $allocated;
        }

        return [
            'bank_hours' => $bank,
            'used_hours' => $used / 2,
            'remaining_hours' => $bankHalf === null ? null : max(0, $bankHalf - $used) / 2,
            'committed_hours' => $committed / 2,
            'overage_committed_hours' => $overageCommitted / 2,
            'overage_hours' => $overage / 2,
            'legacy_overage_hours' => $legacyOverage / 2,
            'overage_agorot' => intdiv($overageHalfAgorot, 2),
            'free_hours' => $free / 2,
            'support_hours' => $support,
            'support_used_hours' => $supportUsed / 2,
            'support_committed_hours' => $supportCommitted / 2,
            'support_remaining_hours' => $support === null ? null : max(0, $support - $supportUsed / 2),
            'by_category' => $categories,
            'percent' => $bankHalf === null || $bankHalf === 0 ? null : (int) floor($bankDeducted * 100 / $bankHalf),
            'entries' => $rows->count(),
        ];
    }

    public function assertAcceptsRequests(EnterpriseContract $contract): void
    {
        if ($contract->status === EnterpriseContract::STATUS_CANCELLED) {
            throw ValidationException::withMessages(['contract' => trans('enterprise.errors.hours_contract_cancelled')]);
        }
    }

    public function create(EnterpriseContract $contract, array $attributes, ?User $by): EnterpriseHoursEntry
    {
        return DB::transaction(function () use ($contract, $attributes, $by) {
            $contract = EnterpriseContract::query()->lockForUpdate()->findOrFail($contract->id);
            $this->assertAcceptsRequests($contract);
            $category = (string) ($attributes['category'] ?? 'feature');
            $deduct = $attributes['deduct_from'] ?? (
                $category === 'support'
                    ? ($contract->quota('support_hours') === null ? 'none' : 'support')
                    : (in_array($category, EnterpriseHoursEntry::FREE_CATEGORIES, true) ? 'none' : 'bank')
            );
            $entry = new EnterpriseHoursEntry([
                'enterprise_contract_id' => $contract->id,
                'workspace_id' => $attributes['workspace_id'] ?? null,
                'title' => (string) $attributes['title'],
                'description' => $attributes['description'] ?? null,
                'category' => $category,
                'status' => 'estimate',
                'estimate_half_hours' => isset($attributes['estimate_hours']) ? self::toHalfHours($attributes['estimate_hours'], 'estimate_hours') : null,
                'deduct_from' => $deduct,
                'accounting_version' => 2,
                'estimated_at' => now(),
                'link' => $attributes['link'] ?? null,
                'created_by_id' => $by?->id,
            ]);
            $this->assertAllocation($entry, $contract);
            $this->saveWithHistory($entry, 'create', $by);

            return $entry;
        });
    }

    public function update(EnterpriseHoursEntry $entry, array $attributes, ?User $by = null): EnterpriseHoursEntry
    {
        return DB::transaction(function () use ($entry, $attributes, $by) {
            [$contract, $locked] = $this->lock($entry);
            $this->captureBaseline($locked);
            if (array_intersect(array_keys($attributes), ['approved_by_name', 'approval_ref', 'approval_document_id', 'approved_half_hours', 'approved_hour_rate_agorot']) !== []) {
                throw ValidationException::withMessages(['approval_ref' => trans('enterprise.errors.hours_reapproval_required')]);
            }
            $changes = array_intersect_key($attributes, array_flip(self::DETAILS));
            if (array_key_exists('estimate_hours', $attributes)) {
                $changes['estimate_half_hours'] = $attributes['estimate_hours'] === null ? null : self::toHalfHours($attributes['estimate_hours'], 'estimate_hours');
            }
            $locked->fill($changes);
            if ($locked->isDirty(self::DETAILS) && $locked->status !== 'estimate') {
                throw ValidationException::withMessages(['status' => trans('enterprise.errors.hours_reapproval_required')]);
            }
            // Reclassification must not turn previously free work into a bill.
            if (($locked->accounting_version ?? 1) < 2 && $locked->isDirty(['category', 'deduct_from'])) {
                throw ValidationException::withMessages(['category' => trans('enterprise.errors.hours_legacy_immutable')]);
            }
            $this->assertAllocation($locked, $contract);
            if (array_key_exists('actual_hours', $attributes)) {
                if (! in_array($locked->status, ['in_progress', 'done'], true)) {
                    throw ValidationException::withMessages(['actual_hours' => trans('enterprise.errors.hours_actual_status')]);
                }
                if ($attributes['actual_hours'] === null && $locked->status === 'done') {
                    throw ValidationException::withMessages(['actual_hours' => trans('enterprise.errors.actual_required')]);
                }
                $actual = $attributes['actual_hours'] === null ? null : self::toHalfHours($attributes['actual_hours'], 'actual_hours');
                if ($locked->status === 'in_progress' && (int) $actual < (int) $locked->actual_half_hours) {
                    throw ValidationException::withMessages(['actual_hours' => trans('enterprise.errors.hours_work_recorded')]);
                }
                $this->assertWithinApproval($locked, $actual);
                $this->assertCorrectionCapacity($locked, $contract, $actual);
                $locked->actual_half_hours = $actual;
            }
            $this->saveWithHistory($locked, 'update', $by);

            return $locked;
        });
    }

    public function transition(EnterpriseHoursEntry $entry, string $to, array $attributes = [], ?User $by = null): EnterpriseHoursEntry
    {
        return DB::transaction(function () use ($entry, $to, $attributes, $by) {
            [$contract, $locked] = $this->lock($entry);
            $from = (string) $locked->status;
            if (! in_array($to, self::TRANSITIONS[$from] ?? [], true)) {
                throw ValidationException::withMessages(['status' => trans('enterprise.errors.hours_transition', [
                    'from' => trans('enterprise.hours_statuses.' . $from), 'to' => trans('enterprise.hours_statuses.' . $to),
                ])]);
            }
            $this->captureBaseline($locked);
            if (in_array($to, ['estimate', 'cancelled'], true) && (int) $locked->actual_half_hours > 0) {
                throw ValidationException::withMessages(['status' => trans('enterprise.errors.hours_work_recorded')]);
            }
            if ($to === 'estimate') {
                $locked->forceFill([
                    'approved_at' => null, 'approved_half_hours' => null, 'approved_by_name' => null,
                    'approved_hour_rate_agorot' => null,
                    'approval_ref' => null, 'approval_document_id' => null, 'started_at' => null,
                    'actual_half_hours' => null,
                ]);
            }
            if ($to === 'approved') {
                if (isset($attributes['approval_scope']) && ! hash_equals($locked->approvalScope(), $attributes['approval_scope'])) {
                    throw ValidationException::withMessages(['approval_scope' => trans('enterprise.errors.hours_scope_changed')]);
                }
                $this->assertAllocation($locked, $contract);
                $name = trim((string) ($attributes['approved_by_name'] ?? ''));
                $ref = trim((string) ($attributes['approval_ref'] ?? ''));
                $document = $attributes['approval_document_id'] ?? null;
                if ($document !== null && ! EnterpriseContractDocument::query()
                    ->whereKey($document)->where('enterprise_customer_id', $contract->enterprise_customer_id)
                    ->where(fn ($q) => $q->whereNull('enterprise_contract_id')->orWhere('enterprise_contract_id', $contract->id))->exists()) {
                    throw ValidationException::withMessages(['approval_document_id' => trans('enterprise.errors.hours_approval_document')]);
                }
                if ($ref === '' && $document === null && ($locked->isDeductible() || $name === '')) {
                    throw ValidationException::withMessages(['approval_ref' => trans('enterprise.errors.hours_approval_required')]);
                }
                if ($locked->category !== 'bugfix' && ($locked->estimate_half_hours === null || $locked->estimate_half_hours === 0)) {
                    throw ValidationException::withMessages(['estimate_hours' => trans('enterprise.errors.hours_estimate_required')]);
                }
                $this->assertCapacity($locked, $contract);
                $locked->forceFill([
                    'approved_at' => now(), 'approved_half_hours' => $locked->estimate_half_hours,
                    'approved_hour_rate_agorot' => (int) $contract->hour_rate_agorot,
                    'approved_by_name' => $name ?: null, 'approval_ref' => $ref ?: null,
                    'approval_document_id' => $document,
                ]);
            }
            if ($to === 'in_progress') {
                $this->assertExecutionAllocation($locked, $contract);
                $locked->started_at ??= now();
            }
            if ($to === 'done') {
                $actual = $attributes['actual_hours'] ?? $locked->actualHours();
                if ($actual === null) {
                    throw ValidationException::withMessages(['actual_hours' => trans('enterprise.errors.actual_required')]);
                }
                $actual = self::toHalfHours($actual, 'actual_hours');
                if ($from === 'approved' && $actual > 0) {
                    $this->assertExecutionAllocation($locked, $contract);
                }
                $this->assertWithinApproval($locked, $actual);
                $this->assertCorrectionCapacity($locked, $contract, $actual);
                $locked->actual_half_hours = $actual;
                $locked->completed_at ??= now();
                $locked->started_at ??= now();
            }
            $locked->status = $to;
            $this->saveWithHistory($locked, $from . ':' . $to, $by);

            return $locked;
        });
    }

    public function deleteDraft(EnterpriseHoursEntry $entry): void
    {
        DB::transaction(function () use ($entry) {
            [, $locked] = $this->lock($entry);
            if ($locked->status !== 'estimate' || $locked->approved_at !== null || count($locked->history ?? []) > 1) {
                throw ValidationException::withMessages(['status' => trans('enterprise.errors.hours_delete_draft_only')]);
            }
            $locked->delete();
        });
    }

    private function lock(EnterpriseHoursEntry $entry): array
    {
        // Every mutation takes the same contract lock before the entry lock,
        // so simultaneous approvals cannot reserve the same half-hour twice.
        $contract = EnterpriseContract::query()->lockForUpdate()->findOrFail($entry->enterprise_contract_id);
        $locked = EnterpriseHoursEntry::query()->lockForUpdate()->findOrFail($entry->id);
        $locked->setRelation('contract', $contract);

        return [$contract, $locked];
    }

    private function assertAllocation(EnterpriseHoursEntry $entry, EnterpriseContract $contract): void
    {
        if (! in_array($entry->category, EnterpriseHoursEntry::CATEGORIES, true)
            || ! in_array($entry->deduct_from, EnterpriseHoursEntry::DEDUCT_FROM, true)) {
            throw ValidationException::withMessages(['category' => trans('enterprise.errors.hours_allocation')]);
        }
        if (($entry->accounting_version ?? 1) < 2) {
            return;
        }
        $invalid = in_array($entry->category, EnterpriseHoursEntry::FREE_CATEGORIES, true) && $entry->deduct_from !== 'none';
        $invalid = $invalid || ($entry->deduct_from === 'support' && ($entry->category !== 'support' || $contract->quota('support_hours') === null));
        $historicallyFreeSupport = $entry->exists && $entry->getOriginal('deduct_from') === 'none' && ! $entry->isDirty('category');
        $invalid = $invalid || ($entry->category === 'support' && $contract->quota('support_hours') !== null
            && $entry->deduct_from === 'none' && ! $historicallyFreeSupport);
        $invalid = $invalid || (in_array($entry->category, ['additional_onboarding', 'additional_training'], true) && ! $entry->isDeductible());
        if ($invalid) {
            throw ValidationException::withMessages(['deduct_from' => trans('enterprise.errors.hours_allocation')]);
        }
    }

    private function assertCapacity(EnterpriseHoursEntry $entry, EnterpriseContract $contract): void
    {
        $summary = $this->summarize($contract, $contract->hoursEntries()->where('id', '!=', $entry->id)->get());
        $estimate = (int) $entry->estimate_half_hours / 2;
        if ($entry->usesSupportAllowance() && $estimate > $summary['support_remaining_hours'] - $summary['support_committed_hours']) {
            throw ValidationException::withMessages(['estimate_hours' => trans('enterprise.errors.hours_support_exhausted')]);
        }
        if ($entry->isDeductible() && $entry->deduct_from === 'bank' && $summary['remaining_hours'] !== null
            && $estimate > $summary['remaining_hours'] - $summary['committed_hours']) {
            throw ValidationException::withMessages(['estimate_hours' => trans('enterprise.errors.hours_bank_exhausted')]);
        }
        if ($entry->isDeductible() && $entry->deduct_from === 'overage' && $summary['remaining_hours'] !== null
            && $summary['remaining_hours'] > $summary['committed_hours']) {
            throw ValidationException::withMessages(['deduct_from' => trans('enterprise.errors.hours_bank_first')]);
        }
        if ($entry->category === 'support' && $entry->isDeductible() && $summary['support_remaining_hours'] !== null
            && $summary['support_remaining_hours'] > $summary['support_committed_hours']) {
            throw ValidationException::withMessages(['deduct_from' => trans('enterprise.errors.hours_support_first')]);
        }
    }

    private function assertWithinApproval(EnterpriseHoursEntry $entry, ?int $actual): void
    {
        if ($entry->usesLegacyApproval()) {
            return;
        }
        $cap = $entry->approved_half_hours ?? $entry->estimate_half_hours;
        if ($entry->category !== 'bugfix' && ($entry->isDeductible() || $entry->usesSupportAllowance() || $cap !== null)
            && ($cap === null || (int) $actual > $cap)) {
            throw ValidationException::withMessages(['actual_hours' => trans('enterprise.errors.hours_cap_exceeded')]);
        }
    }

    private function assertExecutionAllocation(EnterpriseHoursEntry $entry, EnterpriseContract $contract): void
    {
        if (($entry->accounting_version ?? 1) < 2 || ! $entry->isDeductible()) {
            return;
        }
        $summary = $this->summary($contract);
        if ($entry->category === 'support' && $summary['support_remaining_hours'] !== null && $summary['support_remaining_hours'] > 0) {
            throw ValidationException::withMessages(['deduct_from' => trans('enterprise.errors.hours_support_first')]);
        }
        if ($entry->deduct_from === 'overage' && $summary['remaining_hours'] !== null && $summary['remaining_hours'] > 0) {
            throw ValidationException::withMessages(['deduct_from' => trans('enterprise.errors.hours_bank_first')]);
        }
    }

    private function assertCorrectionCapacity(EnterpriseHoursEntry $entry, EnterpriseContract $contract, ?int $actual): void
    {
        if ($entry->usesLegacyApproval()) {
            return;
        }
        if ($entry->status !== 'done' || (int) $actual <= (int) $entry->actual_half_hours) {
            return;
        }
        if ($entry->deduct_from === 'overage') {
            return;
        }
        $candidate = clone $entry;
        $candidate->estimate_half_hours = $actual;
        $this->assertCapacity($candidate, $contract);
    }

    private function captureBaseline(EnterpriseHoursEntry $entry): void
    {
        if (empty($entry->history)) {
            $entry->history = [['at' => $entry->updated_at?->toIso8601String(), 'action' => 'legacy_baseline', 'state' => $this->state($entry)]];
        }
    }

    private function saveWithHistory(EnterpriseHoursEntry $entry, string $action, ?User $by): void
    {
        $history = $entry->history ?? [];
        $history[] = ['at' => CarbonImmutable::now()->toIso8601String(), 'action' => $action, 'actor_id' => $by?->id, 'state' => $this->state($entry)];
        $entry->history = $history;
        $entry->save();
    }

    private function state(EnterpriseHoursEntry $entry): array
    {
        return array_diff_key($entry->attributesToArray(), array_flip(['history', 'id', 'created_at', 'updated_at']));
    }

    /** New entries retain their exact approved scope and figures at report cutoff. */
    public function at(EnterpriseHoursEntry $entry, CarbonInterface $cutoff): EnterpriseHoursEntry
    {
        $snapshot = null;
        foreach ($entry->history ?? [] as $event) {
            if (! empty($event['at']) && CarbonImmutable::parse($event['at'])->lt($cutoff)) {
                $snapshot = $event['state'];
            }
        }
        if ($snapshot !== null) {
            $entry = clone $entry;
            $entry->forceFill($snapshot);
        }
        if ($snapshot !== null && ($entry->accounting_version ?? 1) >= 2) {
            return $entry;
        }
        if ($entry->status !== 'cancelled' && ($entry->completed_at === null || $entry->completed_at->gte($cutoff))) {
            $entry->actual_half_hours = null;
            $entry->status = match (true) {
                $entry->started_at !== null && $entry->started_at->lt($cutoff) => 'in_progress',
                $entry->approved_at !== null && $entry->approved_at->lt($cutoff) => 'approved',
                default => 'estimate',
            };
        }

        return $entry;
    }

    public static function toHalfHours(mixed $hours, string $field = 'hours'): int
    {
        if (! is_numeric($hours)) {
            throw ValidationException::withMessages([$field => trans('enterprise.errors.half_hours')]);
        }
        $double = (float) $hours * 2;
        $rounded = (int) round($double);
        if (! is_finite($double) || $rounded < 0 || abs($double - $rounded) > 1e-9 || $rounded > 100_000) {
            throw ValidationException::withMessages([$field => trans('enterprise.errors.half_hours')]);
        }

        return $rounded;
    }
}
