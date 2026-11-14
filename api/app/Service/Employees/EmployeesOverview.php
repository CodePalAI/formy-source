<?php

namespace App\Service\Employees;

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeContractType;
use App\Models\Workspace;
use App\Service\Employees\Files\AiPageReader;

/**
 * The console's home (contract §2.3): how many files sit in each status,
 * what needs HR's attention first, how far setup has come, and the
 * register's filter values. A handful of grouped queries, whatever the size.
 */
class EmployeesOverview
{
    public function __construct(
        private CatalogSeeder $catalog,
        private Attention $attention,
    ) {
    }

    public function build(Workspace $workspace): array
    {
        $settings = $this->catalog->ensure($workspace);

        $byStatus = EmployeeCase::query()
            ->where('workspace_id', $workspace->id)
            ->whereNull('archived_at')
            ->selectRaw('status, count(*) as aggregate')
            ->groupBy('status')
            ->pluck('aggregate', 'status');
        $counts = [];
        foreach (EmployeeCase::STATUSES as $status) {
            $counts[$status] = (int) ($byStatus[$status] ?? 0);
        }
        $counts['total'] = array_sum($counts);
        $counts['total_active'] = $counts['total'] - $counts[EmployeeCase::STATUS_DRAFT] - $counts[EmployeeCase::STATUS_COMPLETED];

        $attention = $this->attention->overview($workspace);

        $contractTypes = EmployeeContractType::query()
            ->where('workspace_id', $workspace->id)
            ->whereNull('archived_at')
            ->orderBy('position')->orderBy('name')
            ->get(['id', 'name']);

        return [
            'counts' => $counts,
            'review_queue_count' => self::reviewQueueCount($workspace),
            'attention_total' => $attention['total'],
            'attention' => $attention['entries'],
            'setup' => [
                'org_name' => $settings->org_name,
                'setup_completed' => $settings->setup_completed_at !== null,
                'catalog_ready' => $settings->catalog_seeded_at !== null,
                'contract_types' => $contractTypes->count(),
                'sample_loaded' => $settings->sample_loaded_at !== null,
                'ai_available' => self::aiAvailable(),
            ],
            'filters' => [
                'sites' => EmployeeCase::query()
                    ->where('workspace_id', $workspace->id)
                    ->whereNull('archived_at')
                    ->whereNotNull('site')->where('site', '!=', '')
                    ->distinct()->orderBy('site')->limit(200)
                    ->pluck('site')->values()->all(),
                'contract_types' => $contractTypes->map(fn (EmployeeContractType $t) => ['id' => $t->id, 'name' => $t->name])->values()->all(),
            ],
        ];
    }

    /** Items waiting for review in the workspace's open files. */
    public static function reviewQueueCount(Workspace $workspace): int
    {
        return EmployeeCaseItem::query()
            ->where('state', EmployeeCaseItem::STATE_REVIEW)
            ->whereHas('case', fn ($q) => $q->where('workspace_id', $workspace->id)->whereNull('archived_at'))
            ->count();
    }

    public static function aiAvailable(): bool
    {
        return app(AiPageReader::class)->available();
    }
}
