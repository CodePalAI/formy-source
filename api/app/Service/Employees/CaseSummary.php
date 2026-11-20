<?php

namespace App\Service\Employees;

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeDocumentType;
use App\Models\Employees\EmployeeFilePage;
use App\Models\Employees\EmployeeSettings;
use Illuminate\Support\Collection;

/**
 * The one-page employee summary (contract §2.9): what the file says about the
 * hire, the pension choice, the bank details read from the bank page, the
 * contract and a checklist of every item. The JSON endpoint and the PDF
 * (SummaryPdfRenderer) render this same array.
 *
 * Without `$withSensitive` (a member who may not open documents) the phone
 * and email are null and there is no `bank` key at all.
 */
class CaseSummary
{
    public function __construct(private CasePresenter $presenter)
    {
    }

    public function build(EmployeeCase $case, bool $withSensitive): array
    {
        $case->loadMissing(['workspace', 'contractType', 'items.documentType', 'items.reviewer:id,name']);
        $settings = EmployeeSettings::forWorkspace($case->workspace_id);
        $items = CasePresenter::sortItems($case->items);
        $items->each(fn (EmployeeCaseItem $i) => $i->setRelation('case', $case));

        $pages = EmployeeFilePage::query()
            ->where('case_id', $case->id)
            ->whereNotNull('item_id')
            ->where('ignored', false)
            ->orderBy('id')
            ->get(['id', 'item_id', 'file_id', 'extracted']);
        $fileItemIds = $case->files()->whereNotNull('item_id')->distinct()->pluck('item_id')->map(fn ($id) => (int) $id)->all();
        $pagesByItem = $pages->groupBy(fn (EmployeeFilePage $p) => (int) $p->item_id);

        $byKind = fn (string $kind) => $items->first(fn (EmployeeCaseItem $i) => $i->documentType?->kind === $kind);
        $contractType = $case->contractType;

        $out = [
            'org' => [
                'name' => CasePresenter::orgName($case->workspace, $settings),
                'logo_url' => $this->presenter->logoUrl($settings),
            ],
            'employee' => [
                'full_name' => $case->full_name,
                'id_number' => $case->id_number,
                'role' => $case->role,
                'contract_type' => $contractType?->name,
                'hourly_rate' => CasePresenter::money($case->hourly_rate),
                'start_date' => $case->start_date?->toDateString(),
                'site' => $case->site,
                'phone' => $withSensitive ? $case->phone : null,
                'email' => $withSensitive ? $case->email : null,
            ],
            'extra_fields' => $this->extraFields($case, $settings),
            'pension' => $this->pension($byKind(EmployeeDocumentType::KIND_PENSION), $pagesByItem),
        ];

        if ($withSensitive) {
            $out['bank'] = $this->bank($items, $pagesByItem);
        }

        $contract = $byKind(EmployeeDocumentType::KIND_CONTRACT);
        $out['contract'] = $contract === null ? null : [
            'state' => $contract->state,
            'confirmed_at' => CasePresenter::iso($contract->confirmed_at),
            'signature_mode' => $contract->documentType?->signature_mode,
        ];

        $out['checklist'] = $items->map(fn (EmployeeCaseItem $i) => [
            'item_id' => $i->id,
            'index' => (string) $i->documentType?->index_number,
            'name' => $i->documentType?->name,
            'state' => $i->state,
            'required' => (bool) $i->required,
            'submitted_at' => CasePresenter::iso($i->submitted_at),
            'reviewed_at' => CasePresenter::iso($i->reviewed_at),
            'reviewer' => $i->reviewer?->name,
            'has_file' => $pagesByItem->has((int) $i->id)
                || in_array((int) $i->id, $fileItemIds, true)
                || $i->signature_path !== null
                || ($i->submitted_at !== null && in_array($i->documentType?->kind, [EmployeeDocumentType::KIND_FILL, EmployeeDocumentType::KIND_CONTRACT], true)),
        ])->all();

        $out['status'] = $case->status;
        $out['completed_at'] = CasePresenter::iso($case->completed_at);
        $out['generated_at'] = now()->toIso8601String();

        return $out;
    }

    /**
     * The contract type's summary fields, then the workspace's, once per key,
     * with the value HR recorded on the file.
     *
     * @return list<array{key: string, label: string, value: ?string}>
     */
    private function extraFields(EmployeeCase $case, EmployeeSettings $settings): array
    {
        $extra = is_array($case->extra) ? $case->extra : [];
        $out = [];
        $seen = [];
        foreach ([(array) ($case->contractType?->summary_fields ?? []), (array) ($settings->summary_fields ?? [])] as $fields) {
            foreach ($fields as $field) {
                $key = is_array($field) ? ($field['key'] ?? null) : null;
                if (! is_string($key) || $key === '' || isset($seen[$key])) {
                    continue;
                }
                $seen[$key] = true;
                $value = $extra[$key] ?? null;
                $out[] = [
                    'key' => $key,
                    'label' => (string) ($field['label'] ?? $key),
                    'value' => is_scalar($value) && (string) $value !== '' ? (string) $value : null,
                ];
            }
        }

        return $out;
    }

    /** @param Collection<int, Collection<int, EmployeeFilePage>> $pagesByItem */
    private function pension(?EmployeeCaseItem $item, Collection $pagesByItem): ?array
    {
        if ($item === null) {
            return null;
        }
        $data = is_array($item->data) ? $item->data : [];
        $mode = in_array($data['mode'] ?? null, ['existing', 'choose'], true) ? $data['mode'] : null;
        $fund = is_string($data['fund_name'] ?? null) && $data['fund_name'] !== '' ? $data['fund_name'] : null;
        if ($fund === null && $mode === 'existing') {
            $fund = self::firstExtracted($pagesByItem->get((int) $item->id), 'fund_name');
        }
        $due = $item->due_date ?? PensionDeadline::for($item->case?->start_date);

        return [
            'mode' => $mode,
            'fund_name' => $fund,
            'due_date' => $due->toDateString(),
            'days_left' => PensionDeadline::daysLeft($due),
            'state' => $item->state,
        ];
    }

    /**
     * The bank details read from the bank item's pages (the first value found
     * for each), or null when nothing was read.
     *
     * @param Collection<int, EmployeeCaseItem> $items
     */
    private function bank(Collection $items, Collection $pagesByItem): ?array
    {
        $item = $items->first(fn (EmployeeCaseItem $i) => $i->documentType?->key === 'bank');
        if ($item === null) {
            return null;
        }
        $pages = $pagesByItem->get((int) $item->id);
        $data = is_array($item->data) ? $item->data : [];
        $bank = [
            'bank' => self::firstExtracted($pages, 'bank_name') ?? self::scalar($data['bank_name'] ?? $data['bank'] ?? null),
            'branch' => self::firstExtracted($pages, 'branch') ?? self::scalar($data['branch'] ?? null),
            'account' => self::firstExtracted($pages, 'account') ?? self::scalar($data['account'] ?? null),
        ];

        return array_filter($bank, fn ($v) => $v !== null) === [] ? null : $bank;
    }

    private static function firstExtracted(?Collection $pages, string $key): ?string
    {
        foreach ($pages ?? [] as $page) {
            $value = self::scalar(is_array($page->extracted) ? ($page->extracted[$key] ?? null) : null);
            if ($value !== null) {
                return $value;
            }
        }

        return null;
    }

    private static function scalar(mixed $value): ?string
    {
        return is_scalar($value) && trim((string) $value) !== '' ? trim((string) $value) : null;
    }
}
