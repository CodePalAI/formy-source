<?php

namespace App\Service\Enterprise;

use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseCustomer;
use App\Models\Enterprise\EnterpriseQuotaGrant;
use App\Models\Enterprise\EnterpriseUsageCounter;
use App\Models\Enterprise\EnterpriseUsageLedgerEntry;
use App\Models\User;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Support\Arr;
use Illuminate\Validation\ValidationException;

/**
 * A contract from draft to its end: drafted from the quote, activated when
 * commercial readiness is recorded, edited, paused for AI, renewed into the next draft, or
 * cancelled.
 *
 * Every write that changes what the customer's workspaces are entitled to (a
 * date, the status, the tier, a feature) runs through
 * {@see EnterpriseEntitlementWriter}, so sealed native witnesses over those
 * workspaces are invalidated. Every write forgets the cached contract, so
 * the meters and the AI gate see it on the next request.
 */
final class EnterpriseContractLifecycle
{
    /** Fields that change what the workspaces are entitled to: written through the entitlement writer. */
    public const ENTITLEMENT_FIELDS = ['status', 'starts_at', 'ends_at', 'grace_days', 'export_days', 'tier', 'features'];

    /** Fields that change what the customer pays or gets: they need a money step-up. */
    public const MONEY_FIELDS = [
        'price_agorot', 'vat_bp', 'quotas', 'ai_weights', 'ai_overage_policy', 'ai_pack_units',
        'ai_pack_price_agorot', 'hour_rate_agorot', 'tier', 'features', 'starts_at', 'ends_at',
        'grace_days', 'export_days',
        'readiness',
    ];

    /** The term: the dates and what follows them. Fixed once a contract is cancelled. */
    public const TERM_FIELDS = [
        'starts_at', 'ends_at', 'auto_renew', 'renewal_notice_days', 'grace_days', 'export_days',
    ];

    public const EDITABLE_FIELDS = [
        'quote_number', 'starts_at', 'ends_at', 'auto_renew', 'renewal_notice_days', 'grace_days',
        'export_days', 'price_agorot', 'vat_bp', 'payment_terms', 'po_number', 'invoice_number',
        'invoiced_at', 'paid_at', 'tier', 'features', 'quotas', 'ai_weights', 'ai_overage_policy',
        'ai_pack_units', 'ai_pack_price_agorot', 'hour_rate_agorot', 'auto_link_new_workspaces', 'notes',
        'readiness',
    ];

    public function __construct(
        private readonly EnterpriseEntitlementWriter $writer,
        private readonly EnterpriseContracts $contracts,
        private readonly EnterpriseQuota $quota,
        private readonly EnterpriseLinks $links,
        private readonly EnterpriseContractReadiness $readiness,
    ) {
    }

    /**
     * A new draft with the defaults of `config/enterprise.php`, overridden
     * by `$attributes`.
     *
     * @param  array<string, mixed>  $attributes
     */
    public function draft(EnterpriseCustomer $customer, array $attributes = []): EnterpriseContract
    {
        $defaults = (array) config('enterprise.defaults', []);

        $contract = new EnterpriseContract();
        $contract->fill([
            'enterprise_customer_id' => $customer->id,
            'status' => EnterpriseContract::STATUS_DRAFT,
            'readiness_version' => EnterpriseContract::READINESS_VERSION,
            'readiness' => ['data_use' => 'pending', 'checks' => []],
            'tier' => $defaults['tier'] ?? 'enterprise',
            'renewal_notice_days' => (int) ($defaults['renewal_notice_days'] ?? 60),
            'grace_days' => (int) ($defaults['grace_days'] ?? 14),
            'export_days' => (int) ($defaults['export_days'] ?? 30),
            'vat_bp' => (int) ($defaults['vat_bp'] ?? 1800),
            'price_agorot' => (int) ($defaults['price_agorot'] ?? 840_000),
            'payment_terms' => (string) ($defaults['payment_terms'] ?? 'eom_30'),
            'ai_overage_policy' => (string) ($defaults['ai_overage_policy'] ?? EnterpriseContract::OVERAGE_PAUSE),
            'ai_pack_units' => (int) ($defaults['ai_pack_units'] ?? 1000),
            'ai_pack_price_agorot' => (int) ($defaults['ai_pack_price_agorot'] ?? 100_000),
            'hour_rate_agorot' => (int) ($defaults['hour_rate_agorot'] ?? 35_000),
            'features' => (array) ($defaults['features'] ?? []),
            'quotas' => (array) ($defaults['quotas'] ?? []),
            'auto_renew' => false,
            'auto_link_new_workspaces' => true,
        ]);
        $attributes = Arr::except($attributes, ['readiness']);
        foreach (['features', 'quotas'] as $field) {
            if (isset($attributes[$field])) {
                $attributes[$field] = array_replace((array) $contract->$field, (array) $attributes[$field]);
            }
        }
        $contract->fill(Arr::only($attributes, self::EDITABLE_FIELDS));
        $this->assertBoundedQuotas($contract);
        $contract->save();

        return $contract->refresh();
    }

    /**
     * @param  array<string, mixed>  $attributes
     */
    public function update(EnterpriseContract $contract, array $attributes, ?User $actor = null): EnterpriseContract
    {
        $attributes = Arr::only($attributes, self::EDITABLE_FIELDS);
        $readiness = Arr::pull($attributes, 'readiness');
        if ($contract->readiness_version !== null && isset($attributes['quotas'])) {
            $attributes['quotas'] = array_replace((array) $contract->quotas, (array) $attributes['quotas']);
        }
        $contract->fill($attributes);
        if ($readiness !== null) {
            $contract->readiness = $this->readiness->prepare($contract, $readiness, $actor);
        }
        $this->assertBoundedQuotas($contract);
        $dirty = array_keys($contract->getDirty());

        if ($dirty === []) {
            return $contract;
        }

        // A cancelled contract is closed whatever its dates say, so a new
        // term would only make the record disagree with what happened. Its
        // billing stays editable: the invoice may still be settled.
        if ($contract->status === EnterpriseContract::STATUS_CANCELLED
            && array_intersect($dirty, self::TERM_FIELDS) !== []) {
            throw ValidationException::withMessages(['status' => __('enterprise.errors.contract_cancelled_term')]);
        }

        if ($contract->status === EnterpriseContract::STATUS_ACTIVE
            && array_intersect($dirty, ['starts_at', 'ends_at']) !== []) {
            $this->assertNoOverlap($contract);
        }
        // Activation keeps its immutable approval snapshot. Routine edits
        // retain the existing money guard; expanding into sensitive use is
        // a fresh readiness decision, not an unchecked account setting.
        if ($contract->status === EnterpriseContract::STATUS_ACTIVE && $readiness !== null
            && ($contract->readiness['data_use'] ?? null) === 'sensitive_submissions') {
            $this->readiness->assertReady($contract);
        }
        if (array_intersect($dirty, ['starts_at', 'ends_at']) !== []) {
            $this->assertYearsKeepUsage($contract);
        }

        $entitlement = $contract->status === EnterpriseContract::STATUS_ACTIVE
            && array_intersect($dirty, self::ENTITLEMENT_FIELDS) !== [];

        $save = function () use ($contract, $entitlement): EnterpriseContract {
            if ($entitlement) {
                $contract->revision = (int) $contract->revision + 1;
            }
            $contract->save();

            return $contract;
        };

        $workspaceIds = $this->links->liveWorkspaceIds((int) $contract->enterprise_customer_id);
        $entitlement ? $this->writer->change($workspaceIds, $save) : $save();
        $this->contracts->forgetWorkspaces($workspaceIds);

        if (in_array('quotas', $dirty, true)) {
            $this->quota->syncQuotas($contract);
        }

        return $contract->refresh();
    }

    /**
     * Readiness is complete: the term starts and runs the quote's months.
     */
    public function activate(EnterpriseContract $contract, ?CarbonInterface $startsAt = null, ?CarbonInterface $endsAt = null, ?User $actor = null, ?string $poNumber = null): EnterpriseContract
    {
        if ($contract->status !== EnterpriseContract::STATUS_DRAFT) {
            throw ValidationException::withMessages(['status' => __('enterprise.errors.contract_not_draft')]);
        }
        if ($poNumber !== null && trim($poNumber) !== '') {
            $contract->po_number = trim($poNumber);
        }
        $this->readiness->assertReady($contract);
        if ($contract->readiness_version !== null && ($actor === null || ! $actor->admin)) {
            throw ValidationException::withMessages(['readiness' => __('enterprise.readiness.staff_required')]);
        }

        // Eloquent stores a date's wall-clock time, not its instant: in UTC
        // a start given in another zone keeps its moment.
        $start = CarbonImmutable::instance($startsAt ?? $contract->starts_at ?? now())->utc();
        $months = max(1, (int) config('enterprise.defaults.term_months', 12));
        $end = $endsAt !== null
            ? CarbonImmutable::instance($endsAt)->utc()
            : ($contract->ends_at !== null && $contract->ends_at->gt($start) ? $contract->ends_at : $start->addMonthsNoOverflow($months));
        if (! $end->gt($start)) {
            throw ValidationException::withMessages(['ends_at' => __('validation.after', ['attribute' => 'ends_at', 'date' => 'starts_at'])]);
        }

        $contract->forceFill([
            'status' => EnterpriseContract::STATUS_ACTIVE,
            'starts_at' => $start,
            'ends_at' => $end,
            'activated_at' => now(),
        ]);
        $contract->activation_readiness = $this->readiness->snapshot($contract, $actor);
        $this->assertNoOverlap($contract);
        $this->assertYearsKeepUsage($contract);

        $workspaceIds = $this->links->liveWorkspaceIds((int) $contract->enterprise_customer_id);
        $this->writer->change($workspaceIds, function () use ($contract): void {
            $contract->revision = (int) $contract->revision + 1;
            $contract->save();

            EnterpriseCustomer::query()
                ->whereKey($contract->enterprise_customer_id)
                ->where('status', '!=', EnterpriseCustomer::STATUS_ACTIVE)
                ->update(['status' => EnterpriseCustomer::STATUS_ACTIVE, 'updated_at' => now()]);
        });
        $this->contracts->forgetWorkspaces($workspaceIds);

        foreach (EnterpriseContract::POOLED_METRICS as $metric) {
            if ($contract->quota($metric) !== null) {
                $this->quota->counter($contract, $metric);
            }
        }

        return $contract->refresh();
    }

    /** Ends the contract now, before its term: it stops entitling anything. */
    public function cancel(EnterpriseContract $contract, ?string $reason = null): EnterpriseContract
    {
        if ($contract->status === EnterpriseContract::STATUS_CANCELLED) {
            return $contract;
        }

        $wasActive = $contract->status === EnterpriseContract::STATUS_ACTIVE;
        $contract->forceFill([
            'status' => EnterpriseContract::STATUS_CANCELLED,
            'cancelled_at' => now(),
            'notes' => trim(implode("\n", array_filter([
                (string) $contract->notes,
                $reason === null ? null : __('enterprise.contract.cancel_note', ['reason' => $reason]),
            ]))) ?: null,
        ]);

        $workspaceIds = $this->links->liveWorkspaceIds((int) $contract->enterprise_customer_id);
        $save = function () use ($contract): void {
            $contract->revision = (int) $contract->revision + 1;
            $contract->save();
        };
        $wasActive ? $this->writer->change($workspaceIds, $save) : $save();
        $this->contracts->forgetWorkspaces($workspaceIds);

        return $contract->refresh();
    }

    /**
     * The next term as a draft, on the same terms, starting when this one
     * ends. Explicit quota overrides describe the new term, never change this
     * one. Nothing about billing references is copied: the next quote has its own.
     */
    public function renew(EnterpriseContract $contract, array $quotaOverrides = []): EnterpriseContract
    {
        $existing = EnterpriseContract::query()
            ->where('renewed_from_id', $contract->id)
            ->where('status', '!=', EnterpriseContract::STATUS_CANCELLED)
            ->first();
        if ($existing !== null) {
            if ($quotaOverrides !== []) {
                throw ValidationException::withMessages(['quotas' => __('enterprise.errors.renewal_exists')]);
            }
            return $existing;
        }

        $start = $contract->ends_at ?? CarbonImmutable::now();
        $months = max(1, (int) config('enterprise.defaults.term_months', 12));
        $quotas = array_replace((array) $contract->quotas, $quotaOverrides);
        $this->assertBoundedQuotas((clone $contract)->forceFill([
            'readiness_version' => EnterpriseContract::READINESS_VERSION, 'quotas' => $quotas,
        ]));
        // Missing optional thresholds remain unknown, not new-draft defaults.
        $quotas += array_fill_keys(array_keys((array) config('enterprise.defaults.quotas', [])), null);

        $next = $this->draft($contract->customer, Arr::only($contract->getAttributes(), [
            'renewal_notice_days', 'grace_days', 'export_days', 'price_agorot', 'vat_bp', 'payment_terms', 'tier',
            'ai_overage_policy', 'ai_pack_units', 'ai_pack_price_agorot', 'hour_rate_agorot', 'auto_link_new_workspaces',
        ]) + [
            'features' => $contract->features,
            'quotas' => $quotas,
            'ai_weights' => $contract->ai_weights,
            'starts_at' => $start,
            'ends_at' => CarbonImmutable::instance($start)->addMonthsNoOverflow($months),
        ]);
        $next->forceFill(['renewed_from_id' => $contract->id])->save();

        return $next->refresh();
    }

    public function pauseAi(EnterpriseContract $contract, ?string $reason = null): EnterpriseContract
    {
        $contract->forceFill([
            'ai_paused_at' => $contract->ai_paused_at ?? now(),
            'ai_pause_reason' => $reason === null ? null : mb_substr($reason, 0, 255),
        ])->save();
        $this->forget($contract);

        return $contract->refresh();
    }

    public function resumeAi(EnterpriseContract $contract): EnterpriseContract
    {
        $contract->forceFill(['ai_paused_at' => null, 'ai_pause_reason' => null])->save();
        $this->forget($contract);

        return $contract->refresh();
    }

    public function forget(EnterpriseContract $contract): void
    {
        $this->contracts->forgetWorkspaces($this->links->liveWorkspaceIds((int) $contract->enterprise_customer_id));
    }

    private function assertBoundedQuotas(EnterpriseContract $contract): void
    {
        if ($contract->readiness_version === null) {
            return;
        }
        $errors = [];
        foreach (['ai_units', 'messages', 'hours', 'support_hours'] as $key) {
            if (! isset($contract->quotas[$key]) || ! is_numeric($contract->quotas[$key]) || $contract->quotas[$key] < 0) {
                $errors["quotas.$key"] = __('enterprise.readiness.bounded_quota', [
                    'quota' => __('enterprise.readiness.items.quota_'.$key),
                ]);
            }
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }
    }

    /**
     * Two contracts of one customer may not both be in their term at once.
     * A renewal that starts when the last one ends is fine: the old one's
     * grace overlaps it, and the one in its term wins.
     */
    private function assertNoOverlap(EnterpriseContract $contract): void
    {
        if ($contract->starts_at === null || $contract->ends_at === null) {
            return;
        }

        $overlaps = EnterpriseContract::query()
            ->where('enterprise_customer_id', $contract->enterprise_customer_id)
            ->where('status', EnterpriseContract::STATUS_ACTIVE)
            ->when($contract->exists, fn ($query) => $query->whereKeyNot($contract->id))
            ->where('starts_at', '<', $contract->ends_at)
            ->where('ends_at', '>', $contract->starts_at)
            ->exists();

        if ($overlaps) {
            throw ValidationException::withMessages(['starts_at' => __('enterprise.errors.contract_overlap')]);
        }
    }

    /**
     * New dates may not leave usage or grants in a contract year the
     * contract no longer has.
     *
     * Counters, ledger rows and grants are filed under the start of their
     * contract year. Dates that no longer produce a year starting there would
     * hide them from the meter and the guard: the pool would read as fresh
     * and a pack already sold would be gone. Moving the end keeps every year
     * that still fits; moving the start once anything is filed is refused.
     */
    private function assertYearsKeepUsage(EnterpriseContract $contract): void
    {
        if (! $contract->exists) {
            return;
        }

        $starts = array_map(
            static fn (array $period): int => $period[0]->getTimestamp(),
            $contract->periods(),
        );

        $filed = EnterpriseUsageLedgerEntry::query()
            ->where('enterprise_contract_id', $contract->id)
            ->distinct()
            ->pluck('period_start')
            ->merge(EnterpriseQuotaGrant::query()
                ->where('enterprise_contract_id', $contract->id)
                ->distinct()
                ->pluck('period_start'))
            ->merge(EnterpriseUsageCounter::query()
                ->where('enterprise_contract_id', $contract->id)
                ->where(fn ($query) => $query->where('used', '!=', 0)->orWhere('granted', '!=', 0))
                ->distinct()
                ->pluck('period_start'));

        $stranded = $filed
            ->filter()
            ->sort()
            ->first(fn (CarbonInterface $start) => ! in_array($start->getTimestamp(), $starts, true));

        if ($stranded !== null) {
            throw ValidationException::withMessages(['starts_at' => __('enterprise.errors.year_has_usage', [
                'date' => $stranded->setTimezone(EnterpriseAlerts::timezone())->format('d/m/Y'),
            ])]);
        }
    }
}
