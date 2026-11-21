<?php

namespace App\Service\Enterprise;

use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseUsageLedgerEntry;
use App\Models\User;
use App\Models\Workspace;
use App\Service\AI\Documents\DocumentConversionLimits;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Arr;

/**
 * What a contract's meters say, shaped for the people who read them: the
 * customer's members in Studio and the editor, the customer's admins in the
 * breakdown, and Formy staff in the backoffice.
 *
 * Who sees what:
 *  - every member of a covered workspace sees the pool (used, remaining, the
 *    year it covers, whether AI is paused). The pool is shared, so a member
 *    who cannot see it cannot tell why AI stopped.
 *  - a workspace admin also sees who used it, inside their own workspace.
 *  - a customer admin sees the whole organisation, by workspace too.
 */
final class EnterpriseUsage
{
    public const BREAKDOWN_DIMENSIONS = ['user', 'workspace', 'operation', 'month'];

    public function __construct(
        private readonly EnterpriseContracts $contracts,
        private readonly EnterpriseQuota $quota,
        private readonly EnterpriseAiQuota $ai,
        private readonly EnterpriseMessagingQuota $messaging,
    ) {
    }

    /**
     * The contract that has something to say about this workspace: in its
     * term, its grace, or its export window. Null otherwise.
     */
    public function contractFor(Workspace $workspace): ?EnterpriseContract
    {
        $contract = $this->contracts->contractForWorkspace($workspace);

        return $contract !== null && $contract->allowsExportAt() ? $contract : null;
    }

    /**
     * The member's view of the contract covering `$workspace`.
     *
     * @return array<string, mixed>|null
     */
    public function forWorkspace(Workspace $workspace, User $user): ?array
    {
        $contract = $this->contractFor($workspace);
        if ($contract === null) {
            return null;
        }

        $customer = $contract->customer;
        $isCustomerAdmin = $this->contracts->isCustomerAdmin($user, $customer);
        $isWorkspaceAdmin = (bool) $workspace->isAdminUser($user);

        $summary = $this->summary($contract);
        if ($isCustomerAdmin && (int) $contract->readiness_version >= 1) {
            $summary['hours'] = Arr::only(app(EnterpriseHoursBank::class)->summary($contract), [
                'bank_hours', 'used_hours', 'remaining_hours', 'committed_hours',
                'overage_hours', 'overage_committed_hours', 'free_hours',
                'support_hours', 'support_used_hours', 'support_remaining_hours', 'support_committed_hours',
            ]);
        }

        return $summary + [
            'customer' => ['name' => $customer?->name],
            'is_customer_admin' => $isCustomerAdmin,
            'can_see_breakdown' => $isCustomerAdmin || $isWorkspaceAdmin,
            'breakdown_scope' => $isCustomerAdmin ? 'customer' : ($isWorkspaceAdmin ? 'workspace' : null),
        ];
    }

    /**
     * The contract's meters, phase and dates. Shared by the member view and
     * the backoffice.
     *
     * @return array<string, mixed>
     */
    public function summary(EnterpriseContract $contract): array
    {
        $phase = $contract->phase();
        [$periodStart, $periodEnd] = $contract->periodFor();

        $ai = $contract->quota(EnterpriseContract::METRIC_AI) !== null || $contract->entitlesAt()
            ? self::meter($this->ai->snapshot($contract))
            : null;
        $messages = $contract->quota(EnterpriseContract::METRIC_MESSAGES) !== null
            ? self::meter($this->messaging->snapshot($contract))
            : null;

        $levels = array_filter([$ai['level'] ?? null, $messages['level'] ?? null]);

        return [
            'contract' => [
                'id' => $contract->id,
                'phase' => $phase,
                'starts_at' => $contract->starts_at?->toIso8601String(),
                'ends_at' => $contract->ends_at?->toIso8601String(),
                'grace_ends_at' => $contract->graceEndsAt()?->toIso8601String(),
                'export_ends_at' => $contract->exportEndsAt()?->toIso8601String(),
                'period_start' => $periodStart->toIso8601String(),
                'period_end' => $periodEnd->toIso8601String(),
                'days_left' => $contract->daysUntilEnd(),
            ],
            'ai' => $ai,
            'messages' => $messages,
            'weights' => $this->weights($contract),
            'document_conversion' => DocumentConversionLimits::toArray(),
            'alert_level' => self::worstLevel($levels),
        ];
    }

    /**
     * The weights of the contract, for the "how is it counted" table.
     *
     * @return list<array{operation: string, units: int, label: string}>
     */
    public function weights(EnterpriseContract $contract): array
    {
        $rows = [];
        foreach ([
            EnterpriseAiQuota::OP_STUDIO_CHAT,
            EnterpriseAiQuota::OP_STUDIO_RUN,
            EnterpriseAiQuota::OP_STUDIO_DESCRIBE,
            EnterpriseAiQuota::OP_STUDIO_GENERATE_FIRST,
            EnterpriseAiQuota::OP_STUDIO_GENERATE_FOLLOWUP,
            EnterpriseAiQuota::OP_FORM_GENERATE,
            EnterpriseAiQuota::OP_FORM_CHAT_FIRST,
            EnterpriseAiQuota::OP_FORM_CHAT,
            EnterpriseAiQuota::OP_FORM_FIELDS,
            EnterpriseAiQuota::OP_FORM_FORMULA,
        ] as $operation) {
            $rows[] = [
                'operation' => $operation,
                'units' => $contract->weight($operation),
                'label' => self::operationLabel(EnterpriseContract::METRIC_AI, $operation),
            ];
        }

        $rows[] = [
            'operation' => EnterpriseAiQuota::OP_DOCUMENT,
            'units' => $contract->weight('document_base'),
            'included_pages' => $contract->weight('document_included_pages'),
            'extra_page_units' => $contract->weight('document_extra_page'),
            'label' => self::operationLabel(EnterpriseContract::METRIC_AI, EnterpriseAiQuota::OP_DOCUMENT),
        ];

        return $rows;
    }

    /**
     * Charged units grouped by one dimension, with labels. `$workspaceIds`
     * narrows it to some workspaces (a workspace admin's own).
     *
     * @param  list<int>|null  $workspaceIds
     * @return list<array{key: string|int|null, label: string, units: int, count: int}>
     */
    public function breakdown(EnterpriseContract $contract, string $metric, string $by, ?array $workspaceIds = null, bool $allPeriods = false): array
    {
        $rows = $this->quota->breakdown($contract, $metric, $by, null, $allPeriods, $workspaceIds);

        $labels = match ($by) {
            'user' => User::query()
                ->whereKey(array_filter(array_column($rows, 'key')))
                ->get(['id', 'name', 'email'])
                ->mapWithKeys(fn (User $user) => [$user->id => trim((string) $user->name) !== '' ? $user->name : $user->email])
                ->all(),
            'workspace' => Workspace::query()
                ->whereKey(array_filter(array_column($rows, 'key')))
                ->pluck('name', 'id')
                ->all(),
            default => [],
        };

        return array_map(function (array $row) use ($by, $labels, $metric) {
            $key = $row['key'];
            $label = match ($by) {
                'user', 'workspace' => $key === null ? (string) __('enterprise.labels.unattributed') : (string) ($labels[$key] ?? ('#' . $key)),
                'operation' => self::operationLabel($metric, (string) $key),
                default => (string) $key,
            };

            return ['key' => $key, 'label' => $label] + $row;
        }, $rows);
    }

    /**
     * The ledger rows a viewer may export, oldest first.
     *
     * @param  list<int>|null  $workspaceIds
     */
    public function ledgerQuery(EnterpriseContract $contract, string $metric, ?array $workspaceIds = null, bool $allPeriods = false): Builder
    {
        return $this->quota->ledger($contract, $metric, null, $allPeriods)
            ->reorder()
            ->orderBy('id')
            ->when($workspaceIds !== null, fn (Builder $query) => $query->whereIn('workspace_id', $workspaceIds))
            ->with(['user:id,name,email', 'workspace:id,name']);
    }

    /**
     * Stream the ledger as CSV for Excel: UTF-8 with a BOM so Hebrew opens
     * right, one row per charge.
     *
     * @param  list<int>|null  $workspaceIds
     * @param  resource  $out
     */
    public function writeCsv($out, EnterpriseContract $contract, string $metric, ?array $workspaceIds = null, bool $withEmails = false, bool $allPeriods = false): void
    {
        fwrite($out, "\xEF\xBB\xBF");
        fputcsv($out, array_values(array_filter([
            __('enterprise.csv.date'),
            __('enterprise.csv.operation'),
            __('enterprise.csv.units'),
            __('enterprise.csv.status'),
            __('enterprise.csv.user'),
            $withEmails ? __('enterprise.csv.email') : null,
            __('enterprise.csv.workspace'),
        ], static fn ($value) => $value !== null)));

        $timezone = EnterpriseAlerts::timezone();
        $this->ledgerQuery($contract, $metric, $workspaceIds, $allPeriods)->chunk(1000, function ($entries) use ($out, $metric, $timezone, $withEmails) {
            foreach ($entries as $entry) {
                /** @var EnterpriseUsageLedgerEntry $entry */
                $row = [
                    CarbonImmutable::instance($entry->created_at)->setTimezone($timezone)->format('Y-m-d H:i'),
                    self::operationLabel($metric, (string) $entry->operation),
                    (int) $entry->units,
                    $entry->status === EnterpriseUsageLedgerEntry::STATUS_REFUNDED ? __('enterprise.csv.refunded') : __('enterprise.csv.charged'),
                    self::cell((string) ($entry->user?->name ?? '')),
                ];
                if ($withEmails) {
                    $row[] = self::cell((string) ($entry->user?->email ?? ''));
                }
                $row[] = self::cell((string) ($entry->workspace?->name ?? ''));
                fputcsv($out, $row);
            }
        });
    }

    public static function operationLabel(string $metric, string $operation): string
    {
        $key = $metric === EnterpriseContract::METRIC_MESSAGES
            ? 'enterprise.operations.message_' . $operation
            : 'enterprise.operations.' . $operation;
        $label = __($key);

        return is_string($label) && $label !== $key ? $label : $operation;
    }

    /**
     * A snapshot plus the level the meters colour by.
     *
     * @param  array<string, mixed>  $snapshot
     * @return array<string, mixed>
     */
    public static function meter(array $snapshot): array
    {
        $percent = $snapshot['percent'] ?? null;
        $level = 'ok';
        if (($snapshot['paused'] ?? false) === true) {
            $level = 'paused';
        } elseif ($percent !== null && $percent >= 100) {
            $level = 'full';
        } elseif ($percent !== null && $percent >= min(EnterpriseAlerts::thresholds())) {
            $level = 'warn';
        }

        return $snapshot + ['level' => $level];
    }

    /** @param  list<string>  $levels */
    public static function worstLevel(array $levels): string
    {
        foreach (['paused', 'full', 'warn'] as $level) {
            if (in_array($level, $levels, true)) {
                return $level;
            }
        }

        return 'ok';
    }

    /** Keep a spreadsheet from reading a name as a formula. */
    private static function cell(string $value): string
    {
        return $value !== '' && in_array($value[0], ['=', '+', '-', '@', "\t", "\r"], true) ? "'" . $value : $value;
    }
}
