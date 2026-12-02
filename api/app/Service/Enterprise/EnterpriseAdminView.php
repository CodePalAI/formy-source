<?php

namespace App\Service\Enterprise;

use App\Models\AdminAlert;
use App\Models\AdminSecurityKey;
use App\Models\Enterprise\EnterpriseAlert;
use App\Models\Enterprise\EnterpriseContact;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseContractDocument;
use App\Models\Enterprise\EnterpriseCustomer;
use App\Models\Enterprise\EnterpriseCustomerUser;
use App\Models\Enterprise\EnterpriseHoursEntry;
use App\Models\Enterprise\EnterpriseNote;
use App\Models\Enterprise\EnterpriseQuotaGrant;
use App\Models\Enterprise\EnterpriseReport;
use App\Models\Enterprise\EnterpriseUsageLedgerEntry;
use App\Models\User;
use Carbon\CarbonImmutable;

/**
 * The backoffice's read side of enterprise customers: the list row, the
 * customer page, and the shapes of each record on it. Writes live in the
 * lifecycle, link, quota and hours services.
 */
final class EnterpriseAdminView
{
    public function __construct(
        private readonly EnterpriseContracts $contracts,
        private readonly EnterpriseUsage $usage,
        private readonly EnterpriseHoursBank $hours,
        private readonly EnterpriseCosts $costs,
    ) {
    }

    /** @return array<string, mixed> */
    public function row(EnterpriseCustomer $customer): array
    {
        $contract = $this->contracts->currentContractForCustomer($customer);
        $summary = $contract === null ? null : $this->usage->summary($contract);
        $hours = $contract === null ? null : $this->hours->summary($contract);
        $threshold = $contract?->quota('responses_per_month');
        $profit = $contract === null ? null : $this->costs->profitability($contract);

        return [
            'id' => $customer->id,
            'slug' => $customer->slug,
            'name' => $customer->name,
            'status' => $customer->status,
            'contract' => $contract === null ? null : $this->contractBrief($contract),
            'ai' => $summary['ai'] ?? null,
            'messages' => $summary['messages'] ?? null,
            'alert_level' => $summary['alert_level'] ?? 'ok',
            'hours' => $hours === null ? null : [
                'used_hours' => $hours['used_hours'],
                'bank_hours' => $hours['bank_hours'],
                'remaining_hours' => $hours['remaining_hours'],
                'support_hours' => $hours['support_hours'],
                'support_used_hours' => $hours['support_used_hours'],
                'support_remaining_hours' => $hours['support_remaining_hours'],
                'percent' => $hours['percent'],
            ],
            'responses_month' => EnterpriseAlerts::responsesThisMonth($customer),
            'responses_threshold' => $threshold,
            'open_alerts' => $contract === null ? 0 : $this->openAlerts($contract),
            'revenue_agorot' => $contract === null ? 0 : $this->revenueAgorot($contract, $hours),
            'margin_agorot' => $profit['margin_agorot'] ?? null,
            'margin_percent' => $profit['margin_percent'] ?? null,
            'cost_estimate_complete' => $profit !== null && ! $profit['incomplete'],
            'cost_missing_inputs' => $profit['missing_inputs'] ?? [],
            'workspaces_count' => count($customer->liveWorkspaceIds()),
        ];
    }

    /** @return array<string, mixed> */
    public function detail(EnterpriseCustomer $customer): array
    {
        $customer->loadMissing(['owner:id,name,email', 'accountManager:id,name,email']);
        $row = $this->row($customer);
        $contract = $this->contracts->currentContractForCustomer($customer);

        return $row + [
            'legal_name' => $customer->legal_name,
            'tax_id' => $customer->tax_id,
            'billing_email' => $customer->billing_email,
            'billing_address' => $customer->billing_address,
            'owner' => self::user($customer->owner),
            'account_manager' => self::user($customer->accountManager),
            'created_at' => $customer->created_at?->toIso8601String(),
            'current_contract' => $contract === null ? null : $this->contract($contract),
            'summary' => $contract === null ? null : $this->usage->summary($contract),
            'hours_summary' => $contract === null ? null : $this->hours->summary($contract),
            // Drafts first, then newest term first: SQLite and Postgres
            // disagree on where an unset start sorts.
            'contracts' => $customer->contracts()
                ->orderByRaw('CASE WHEN starts_at IS NULL THEN 0 ELSE 1 END')
                ->orderByDesc('starts_at')
                ->orderByDesc('id')
                ->get()
                ->map(fn (EnterpriseContract $item) => $this->contractBrief($item))
                ->values()
                ->all(),
            'people' => $customer->customerUsers()
                ->with('user:id,name,email')
                ->orderBy('id')
                ->get()
                ->map(fn (EnterpriseCustomerUser $person) => self::person($person))
                ->values()
                ->all(),
            'contacts' => $customer->contacts()
                ->orderByDesc('is_primary')
                ->orderBy('id')
                ->get()
                ->map(fn (EnterpriseContact $contact) => self::contact($contact))
                ->values()
                ->all(),
            'documents' => $customer->documents()
                ->orderByDesc('id')
                ->limit(50)
                ->get()
                ->map(fn (EnterpriseContractDocument $document) => self::document($document))
                ->values()
                ->all(),
            'recent_ledger' => $contract === null ? [] : $contract->ledger()
                ->with(['user:id,name,email', 'workspace:id,name'])
                ->orderByDesc('id')
                ->limit(10)
                ->get()
                ->map(fn (EnterpriseUsageLedgerEntry $entry) => self::ledgerEntry($entry))
                ->values()
                ->all(),
            'recent_alerts' => $contract === null ? [] : $contract->alerts()
                ->orderByDesc('id')
                ->limit(10)
                ->get()
                ->map(fn (EnterpriseAlert $alert) => self::alert($alert))
                ->values()
                ->all(),
            'step_up_required' => (bool) config('enterprise.require_step_up', true),
        ];
    }

    /** @return array<string, mixed> */
    public function contractBrief(EnterpriseContract $contract): array
    {
        $daysLeft = $contract->daysUntilEnd();

        return [
            'id' => $contract->id,
            'quote_number' => $contract->quote_number,
            'status' => $contract->status,
            'phase' => $contract->phase(),
            'starts_at' => $contract->starts_at?->toIso8601String(),
            'ends_at' => $contract->ends_at?->toIso8601String(),
            'days_left' => $daysLeft,
            'renewal_due' => $daysLeft !== null && $contract->phase() === EnterpriseContract::PHASE_ACTIVE
                && $daysLeft <= (int) $contract->renewal_notice_days,
            'pool_open' => $this->contracts->poolIsOpen($contract),
            'price_agorot' => (int) $contract->price_agorot,
            'total_agorot' => $contract->totalAgorot(),
            'renewed_from_id' => $contract->renewed_from_id,
        ];
    }

    /** @return array<string, mixed> */
    public function contract(EnterpriseContract $contract): array
    {
        return $this->contractBrief($contract) + [
            'activated_at' => $contract->activated_at?->toIso8601String(),
            'cancelled_at' => $contract->cancelled_at?->toIso8601String(),
            'grace_ends_at' => $contract->graceEndsAt()?->toIso8601String(),
            'export_ends_at' => $contract->exportEndsAt()?->toIso8601String(),
            'auto_renew' => (bool) $contract->auto_renew,
            'renewal_notice_days' => (int) $contract->renewal_notice_days,
            'grace_days' => (int) $contract->grace_days,
            'export_days' => (int) $contract->export_days,
            'currency' => $contract->currency,
            'vat_bp' => (int) $contract->vat_bp,
            'vat_agorot' => $contract->vatAgorot(),
            'payment_terms' => $contract->payment_terms,
            'readiness_version' => $contract->readiness_version,
            'readiness' => $contract->readiness,
            'readiness_status' => app(EnterpriseContractReadiness::class)->summary($contract),
            'activation_readiness' => $contract->activation_readiness,
            'po_number' => $contract->po_number,
            'invoice_number' => $contract->invoice_number,
            'invoiced_at' => $contract->invoiced_at?->toIso8601String(),
            'paid_at' => $contract->paid_at?->toIso8601String(),
            'tier' => $contract->tier,
            'features' => self::flags((array) ($contract->features ?? []), EnterpriseContract::FEATURES),
            'quotas' => (array) ($contract->quotas ?? []),
            'ai_weights' => array_replace((array) config('enterprise.ai_weights', []), (array) ($contract->ai_weights ?? [])),
            'ai_overage_policy' => $contract->ai_overage_policy,
            'ai_paused_at' => $contract->ai_paused_at?->toIso8601String(),
            'ai_pause_reason' => $contract->ai_pause_reason,
            'ai_pack_units' => (int) $contract->ai_pack_units,
            'ai_pack_price_agorot' => (int) $contract->ai_pack_price_agorot,
            'hour_rate_agorot' => (int) $contract->hour_rate_agorot,
            'auto_link_new_workspaces' => (bool) $contract->auto_link_new_workspaces,
            'revision' => (int) $contract->revision,
            'notes' => $contract->notes,
            'periods' => array_map(fn (array $period) => [
                'start' => $period[0]->toIso8601String(),
                'end' => $period[1]->toIso8601String(),
            ], $contract->periods()),
        ];
    }

    /** Base price, AI packs sold and hours billed past the bank. */
    public function revenueAgorot(EnterpriseContract $contract, ?array $hours = null): int
    {
        $packs = (int) EnterpriseQuotaGrant::query()
            ->where('enterprise_contract_id', $contract->id)
            ->sum('price_agorot');
        $hours ??= $this->hours->summary($contract);

        return (int) $contract->price_agorot + $packs + (int) ($hours['overage_agorot'] ?? 0);
    }

    public function openAlerts(EnterpriseContract $contract): int
    {
        return EnterpriseAlert::query()
            ->where('enterprise_contract_id', $contract->id)
            ->whereNotNull('admin_alert_id')
            ->whereIn('admin_alert_id', AdminAlert::query()->whereNull('acknowledged_at')->select('id'))
            ->count();
    }

    /** @return array<string, mixed>|null */
    public static function user(?User $user): ?array
    {
        return $user === null ? null : ['id' => $user->id, 'name' => $user->name, 'email' => $user->email];
    }

    /**
     * Whether the viewer can approve a guarded write with a security key:
     * `none` until they register one, `cooling_off` until `not_before` (a new
     * key approves nothing for its first hours), then `ready`. The step-up
     * itself enforces this; the page only says so up front.
     *
     * @return array{state: string, not_before: string|null}
     */
    public static function securityKey(?User $viewer): array
    {
        $created = $viewer === null ? collect() : AdminSecurityKey::query()
            ->where('user_id', $viewer->id)
            ->whereNull('revoked_at')
            ->pluck('created_at');
        if ($created->isEmpty()) {
            return ['state' => 'none', 'not_before' => null];
        }

        $hours = (int) config('evidence.security_keys.cooling_off_hours', 24);
        $earliest = $created->filter()
            ->map(fn ($at) => CarbonImmutable::parse($at)->addHours($hours))
            ->sortBy(fn (CarbonImmutable $at) => $at->getTimestamp())
            ->first();
        if ($earliest instanceof CarbonImmutable && $earliest->lessThanOrEqualTo(now())) {
            return ['state' => 'ready', 'not_before' => null];
        }

        return ['state' => 'cooling_off', 'not_before' => $earliest?->toJSON()];
    }

    /** @return array<string, mixed> */
    public static function person(EnterpriseCustomerUser $person): array
    {
        return [
            'id' => $person->id,
            'role' => $person->role,
            'receives_alerts' => (bool) $person->receives_alerts,
            'receives_reports' => (bool) $person->receives_reports,
            'user' => self::user($person->user),
        ];
    }

    /** @return array<string, mixed> */
    public static function contact(EnterpriseContact $contact): array
    {
        return [
            'id' => $contact->id,
            'name' => $contact->name,
            'role_title' => $contact->role_title,
            'email' => $contact->email,
            'phone' => $contact->phone,
            'is_primary' => (bool) $contact->is_primary,
            'receives_alerts' => (bool) $contact->receives_alerts,
            'receives_reports' => (bool) $contact->receives_reports,
            'receives_invoices' => (bool) $contact->receives_invoices,
            'notes' => $contact->notes,
        ];
    }

    /** @return array<string, mixed> */
    public static function document(EnterpriseContractDocument $document): array
    {
        return [
            'id' => $document->id,
            'contract_id' => $document->enterprise_contract_id,
            'kind' => $document->kind,
            'title' => $document->title,
            'mime' => $document->mime,
            'size' => $document->size,
            'created_at' => $document->created_at?->toIso8601String(),
        ];
    }

    /** @return array<string, mixed> */
    public static function ledgerEntry(EnterpriseUsageLedgerEntry $entry): array
    {
        return [
            'id' => $entry->id,
            'metric' => $entry->metric,
            'operation' => $entry->operation,
            'operation_label' => EnterpriseUsage::operationLabel((string) $entry->metric, (string) $entry->operation),
            'units' => (int) $entry->units,
            'status' => $entry->status,
            'refund_reason' => $entry->refund_reason,
            'user' => self::user($entry->user),
            'workspace' => $entry->workspace === null ? null : ['id' => $entry->workspace->id, 'name' => $entry->workspace->name],
            'source_type' => $entry->source_type,
            'source_id' => $entry->source_id,
            'meta' => $entry->meta,
            'created_at' => $entry->created_at?->toIso8601String(),
            'refunded_at' => $entry->refunded_at?->toIso8601String(),
        ];
    }

    /** @return array<string, mixed> */
    public static function grant(EnterpriseQuotaGrant $grant): array
    {
        return [
            'id' => $grant->id,
            'metric' => $grant->metric,
            'kind' => $grant->kind,
            'units' => (int) $grant->units,
            'packs' => $grant->packs,
            'price_agorot' => $grant->price_agorot,
            'invoice_ref' => $grant->invoice_ref,
            'reason' => $grant->reason,
            'period_start' => $grant->period_start?->toIso8601String(),
            'created_by' => self::user($grant->createdBy),
            'created_at' => $grant->created_at?->toIso8601String(),
        ];
    }

    /** @return array<string, mixed> */
    public static function hoursEntry(EnterpriseHoursEntry $entry): array
    {
        return [
            'id' => $entry->id,
            'title' => $entry->title,
            'description' => $entry->description,
            'category' => $entry->category,
            'status' => $entry->status,
            'deduct_from' => $entry->deduct_from,
            'deductible' => $entry->isDeductible(),
            'uses_support_allowance' => $entry->usesSupportAllowance(),
            'accounting_version' => $entry->accounting_version ?? 1,
            'approved_hours' => $entry->approvedHours(),
            'approved_hour_rate_agorot' => $entry->approvedRateAgorot(),
            'approval_scope' => $entry->approvalScope(),
            'can_delete' => $entry->status === 'estimate' && $entry->approved_at === null && count($entry->history ?? []) <= 1,
            'estimate_hours' => $entry->estimateHours(),
            'actual_hours' => $entry->actualHours(),
            'workspace' => $entry->workspace === null ? null : ['id' => $entry->workspace->id, 'name' => $entry->workspace->name],
            'estimated_at' => $entry->estimated_at?->toIso8601String(),
            'approved_at' => $entry->approved_at?->toIso8601String(),
            'approved_by_name' => $entry->approved_by_name,
            'approval_ref' => $entry->approval_ref,
            'approval_document_id' => $entry->approval_document_id,
            'started_at' => $entry->started_at?->toIso8601String(),
            'completed_at' => $entry->completed_at?->toIso8601String(),
            'link' => $entry->link,
            'created_by' => self::user($entry->createdBy),
            'created_at' => $entry->created_at?->toIso8601String(),
            'history' => $entry->history ?? [],
        ];
    }

    /** @return array<string, mixed> */
    public static function alert(EnterpriseAlert $alert): array
    {
        return [
            'id' => $alert->id,
            'metric' => $alert->metric,
            'threshold' => (int) $alert->threshold,
            'period_key' => $alert->period_key,
            'level' => $alert->level,
            'payload' => $alert->payload,
            'notified_at' => $alert->notified_at?->toIso8601String(),
            'recipients_count' => (int) $alert->recipients_count,
            'admin_alert_id' => $alert->admin_alert_id,
            'created_at' => $alert->created_at?->toIso8601String(),
        ];
    }

    /**
     * A quarterly report. `$forStaff` adds who made it and why it failed,
     * which the customer's admins do not see.
     *
     * @return array<string, mixed>
     */
    public static function report(EnterpriseReport $report, bool $forStaff = true): array
    {
        $view = [
            'id' => $report->id,
            'contract_id' => $report->enterprise_contract_id,
            'contract_year' => (int) $report->contract_year,
            'quarter' => (int) $report->quarter,
            'period_start' => $report->period_start?->toIso8601String(),
            'period_end' => $report->period_end?->toIso8601String(),
            'status' => $report->status,
            'summary' => $report->summary,
            'formats' => array_values(array_filter([
                $report->pdf_path ? 'pdf' : null,
                $report->xlsx_path ? 'xlsx' : null,
            ])),
            'generated_at' => $report->generated_at?->toIso8601String(),
            'sent_at' => $report->sent_at?->toIso8601String(),
        ];

        if ($forStaff) {
            $view += [
                'sent_count' => (int) $report->sent_count,
                'generated_by' => self::user($report->generatedBy),
                'error' => $report->error,
            ];
        }

        return $view;
    }

    /** @return array<string, mixed> */
    public static function note(EnterpriseNote $note): array
    {
        return [
            'id' => $note->id,
            'body' => $note->body,
            'pinned' => (bool) $note->pinned,
            'author' => self::user($note->author),
            'created_at' => $note->created_at?->toIso8601String(),
        ];
    }

    /**
     * @param  array<string, mixed>  $values
     * @param  list<string>  $known
     * @return array<string, bool>
     */
    private static function flags(array $values, array $known): array
    {
        $flags = [];
        foreach ($known as $key) {
            $flags[$key] = (bool) ($values[$key] ?? false);
        }

        return $flags;
    }
}
