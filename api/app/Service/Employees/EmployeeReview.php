<?php

namespace App\Service\Employees;

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeFilePage;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Employees\Files\PagePresenter;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;

/**
 * HR's review (contract §2.8 and §2.6): the queue of handed-in items, oldest
 * first, and the approve / return / reopen decisions on one item. A return
 * can send the hire a link to that one item.
 */
class EmployeeReview
{
    public const QUEUE_LIMIT = 100;

    public function __construct(
        private CaseItems $items,
        private CasePresenter $presenter,
        private PagePresenter $pages,
        private EmployeeSending $sending,
    ) {
    }

    /** @param array{contract_type_id?: ?int, document_type_id?: ?int, q?: ?string} $filters */
    public function queue(Workspace $workspace, array $filters): array
    {
        $q = trim((string) ($filters['q'] ?? ''));
        $query = EmployeeCaseItem::query()
            ->where('state', EmployeeCaseItem::STATE_REVIEW)
            ->when(! empty($filters['document_type_id']), fn ($w) => $w->where('document_type_id', (int) $filters['document_type_id']))
            ->whereHas('case', function ($c) use ($workspace, $filters, $q) {
                $c->where('workspace_id', $workspace->id)->whereNull('archived_at');
                if (! empty($filters['contract_type_id'])) {
                    $c->where('contract_type_id', (int) $filters['contract_type_id']);
                }
                if ($q !== '') {
                    $c->where(function ($w) use ($q) {
                        $w->whereRaw('lower(full_name) like ?', ['%' . mb_strtolower($q) . '%']);
                        $digits = preg_replace('/\D+/', '', $q) ?? '';
                        if ($digits !== '' && preg_match('/^[\d\s\-]+$/', $q)) {
                            $w->orWhere('id_number', 'like', $digits . '%');
                        }
                    });
                }
            });

        $total = (clone $query)->count();
        $items = $query
            ->with(['documentType', 'case.contractType:id,name'])
            ->orderByRaw('submitted_at is null')->orderBy('submitted_at')->orderBy('id')
            ->limit(self::QUEUE_LIMIT)
            ->get();

        $pages = $items->isEmpty() ? collect() : EmployeeFilePage::query()
            ->whereIn('item_id', $items->pluck('id'))
            ->where('ignored', false)
            ->orderBy('file_id')->orderBy('page_number')->orderBy('id')
            ->get()
            ->groupBy('item_id');

        $data = $items->map(function (EmployeeCaseItem $item) use ($pages) {
            $itemPages = $pages->get($item->id, collect());
            $warnings = $itemPages->flatMap(fn (EmployeeFilePage $p) => PagePresenter::warnings($p))->unique()->values()->all();

            return [
                'item_id' => $item->id,
                'case' => [
                    'id' => $item->case->id,
                    'full_name' => $item->case->full_name,
                    'id_number' => $item->case->id_number,
                    'contract_type_name' => $item->case->contractType?->name,
                ],
                'station' => $this->presenter->station($item),
                'submitted_at' => CasePresenter::iso($item->submitted_at),
                'waiting_days' => $item->submitted_at ? (int) floor($item->submitted_at->diffInDays(now(), true)) : 0,
                'data' => CasePresenter::object($item->data),
                'pages' => $this->pages->pages($itemPages),
                'warnings' => $warnings,
                'signed' => $item->signature_path !== null,
                'signature_url' => $this->presenter->signatureUrl($item),
                'confirmed_at' => CasePresenter::iso($item->confirmed_at),
            ];
        })->values()->all();

        return ['data' => $data, 'total' => $total];
    }

    public function approve(EmployeeCase $case, EmployeeCaseItem $item, User $user): array
    {
        $this->transition('approve', fn () => $this->items->approve($item, $user));

        return $this->result($case, $item);
    }

    public function reopen(EmployeeCase $case, EmployeeCaseItem $item, User $user): array
    {
        $this->transition('reopen', fn () => $this->items->reopen($item, $user));

        return $this->result($case, $item);
    }

    /** Returns the item to the hire; with `notify` (not `none`) they get a link to fix it. */
    public function reject(EmployeeCase $case, EmployeeCaseItem $item, User $user, string $reason, ?string $notify): array
    {
        $this->transition('reject', fn () => $this->items->reject($item, $user, trim($reason)));

        $fix = null;
        if ($notify !== null && $notify !== 'none') {
            $case->loadMissing('workspace');
            $fix = $this->sending->fixLink($case, $item, $user, $notify);
        }

        return $this->result($case, $item) + ($fix !== null ? ['fix_link' => $fix] : []);
    }

    private function transition(string $action, callable $run): void
    {
        try {
            $run();
        } catch (InvalidArgumentException) {
            throw ValidationException::withMessages(['item' => trans('employees.transition.' . $action)]);
        }
    }

    /** `{item, case}`: the item as in the file, and the file's fresh register row. */
    private function result(EmployeeCase $case, EmployeeCaseItem $item): array
    {
        $fresh = CasePresenter::withRowRelations(EmployeeCase::query()->whereKey($case->id))->firstOrFail();
        $item = $fresh->items->firstWhere('id', $item->id) ?? $item;
        $item->loadMissing('reviewer:id,name');
        $item->setRelation('case', $fresh);

        return [
            'item' => $this->presenter->item($item, true),
            'case' => $this->presenter->row($fresh, true),
        ];
    }
}
