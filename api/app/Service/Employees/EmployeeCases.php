<?php

namespace App\Service\Employees;

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeContractType;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;

/**
 * Creating, editing, archiving and listing hires' files. Every change is
 * logged by field name only: never the values (ID numbers, phones, rates).
 */
class EmployeeCases
{
    /** The fields `case.updated` names when they change. */
    private const TRACKED = ['full_name', 'id_number', 'phone', 'email', 'contract_type_id', 'role', 'hourly_rate', 'start_date', 'site', 'owner_user_id', 'notes', 'extra'];

    public function __construct(
        private CaseItems $items,
        private EmployeeAudit $audit,
        private PortalLinks $links,
        private Attention $attention,
        private CatalogSeeder $catalog,
    ) {
    }

    /** An open file in the workspace for this ID number, other than `$exceptId`. */
    public function duplicateOf(int $workspaceId, string $idNumber, ?int $exceptId = null): ?EmployeeCase
    {
        return EmployeeCase::query()
            ->where('workspace_id', $workspaceId)
            ->whereNull('archived_at')
            ->where('id_number', $idNumber)
            ->when($exceptId, fn ($q) => $q->whereKeyNot($exceptId))
            ->first(['id']);
    }

    /** 422 on `id_number` naming the existing file (`errors_meta.existing_case_id`). */
    public function assertNoDuplicate(int $workspaceId, string $idNumber, ?int $exceptId = null): void
    {
        $existing = $this->duplicateOf($workspaceId, $idNumber, $exceptId);
        if ($existing !== null) {
            $message = trans('employees.validation.duplicate_id');
            throw new HttpResponseException(response()->json([
                'message' => $message,
                'errors' => ['id_number' => [$message]],
                'errors_meta' => ['existing_case_id' => $existing->id],
            ], 422));
        }
    }

    /**
     * A new file: the role and rate default from the contract type and HR is
     * its owner unless they name another. The items follow the catalog.
     */
    public function create(Workspace $workspace, User $user, array $data, string $source = 'single', ?string $batch = null): EmployeeCase
    {
        $this->assertNoDuplicate((int) $workspace->id, (string) $data['id_number']);
        // The checklist comes from the catalog, so a file is never planned against an unseeded one.
        $this->catalog->ensure($workspace);

        $contractType = EmployeeContractType::query()->where('workspace_id', $workspace->id)->find($data['contract_type_id'] ?? null);
        $data['role'] = ($data['role'] ?? null) ?: $contractType?->role;
        if (! array_key_exists('hourly_rate', $data) || $data['hourly_rate'] === null || $data['hourly_rate'] === '') {
            $data['hourly_rate'] = $contractType?->hourly_rate;
        }
        $data['owner_user_id'] = ($data['owner_user_id'] ?? null) ?: $user->id;

        return DB::transaction(function () use ($workspace, $user, $data, $source, $batch, $contractType) {
            $case = EmployeeCase::query()->create($data + [
                'workspace_id' => $workspace->id,
                'created_by' => $user->id,
                'status' => EmployeeCase::STATUS_DRAFT,
                'status_changed_at' => now(),
                'batch' => $batch,
            ]);
            $case->setRelation('contractType', $contractType);
            $case->setRelation('workspace', $workspace);
            $this->items->sync($case);

            $this->audit->record((int) $workspace->id, $case, 'case.created', array_filter([
                'contract_type_id' => $contractType?->id,
                'source' => $source,
                'batch' => $batch !== null,
            ], fn ($v) => $v !== null && $v !== false), $user, subjectType: 'case', subjectId: $case->id);

            return $case->refresh();
        });
    }

    /** Edits a file; a new contract type or start date re-plans its items. */
    public function update(EmployeeCase $case, User $user, array $data): EmployeeCase
    {
        if (isset($data['id_number']) && $data['id_number'] !== $case->id_number) {
            $this->assertNoDuplicate((int) $case->workspace_id, (string) $data['id_number'], (int) $case->id);
        }

        $case->fill($data);
        $changed = array_values(array_intersect(self::TRACKED, array_keys($case->getDirty())));
        if ($changed === []) {
            return $case;
        }

        DB::transaction(function () use ($case, $user, $changed) {
            $case->save();
            if (array_intersect($changed, ['contract_type_id', 'start_date']) !== []) {
                $case->unsetRelation('contractType');
                $this->items->sync($case);
            }
            $this->audit->record((int) $case->workspace_id, $case, 'case.updated', ['fields' => $changed], $user, subjectType: 'case', subjectId: $case->id);
        });

        return $case->refresh();
    }

    /** Archives a file: gone from every list, its links stop working. */
    public function archive(EmployeeCase $case, User $user): void
    {
        DB::transaction(function () use ($case, $user) {
            $case->forceFill(['archived_at' => now()])->save();
            $revoked = $this->links->revokeAll($case);
            $this->audit->record((int) $case->workspace_id, $case, 'case.archived', ['links_revoked' => $revoked], $user, subjectType: 'case', subjectId: $case->id);
        });
    }

    /**
     * The register: open files, filtered, searched and sorted.
     *
     * @param array{status?: ?string, contract_type_id?: ?int, site?: ?string, q?: ?string, attention?: ?bool, sort?: ?string} $filters
     */
    public function query(Workspace $workspace, array $filters): Builder
    {
        $query = EmployeeCase::query()->where('workspace_id', $workspace->id)->whereNull('archived_at');

        $status = $filters['status'] ?? null;
        if ($status === 'active') {
            $query->whereNotIn('status', [EmployeeCase::STATUS_DRAFT, EmployeeCase::STATUS_COMPLETED]);
        } elseif (is_string($status) && $status !== '') {
            $query->where('status', $status);
        }
        if (! empty($filters['contract_type_id'])) {
            $query->where('contract_type_id', (int) $filters['contract_type_id']);
        }
        if (isset($filters['site']) && trim((string) $filters['site']) !== '') {
            $query->where('site', trim((string) $filters['site']));
        }
        $q = trim((string) ($filters['q'] ?? ''));
        if ($q !== '') {
            $query->where(function (Builder $w) use ($q) {
                $w->whereRaw('lower(full_name) like ?', ['%' . mb_strtolower($q) . '%']);
                $digits = preg_replace('/\D+/', '', $q) ?? '';
                if ($digits !== '' && preg_match('/^[\d\s\-]+$/', $q)) {
                    $w->orWhere('id_number', 'like', $digits . '%');
                    $trimmed = ltrim($digits, '0');
                    if ($trimmed !== '') {
                        $w->orWhereRaw("ltrim(id_number, '0') like ?", [$trimmed . '%']);
                    }
                }
            });
        }
        if (! empty($filters['attention'])) {
            $query->whereIn('id', $this->attention->caseIds($workspace) ?: [0]);
        }

        match ($filters['sort'] ?? 'recent') {
            'name' => $query->orderBy('full_name')->orderBy('id'),
            'status' => $query->orderByRaw(self::statusOrderSql(), EmployeeCase::STATUSES)->orderByDesc('status_changed_at')->orderByDesc('id'),
            'start_date' => $query->orderByRaw('start_date is null')->orderBy('start_date')->orderBy('id'),
            default => $query->orderByRaw('coalesce(last_hire_activity_at, status_changed_at, created_at) desc')->orderByDesc('id'),
        };

        return $query;
    }

    private static function statusOrderSql(): string
    {
        $cases = [];
        foreach (EmployeeCase::STATUSES as $i => $status) {
            $cases[] = 'when ? then ' . $i;
        }

        return 'case status ' . implode(' ', $cases) . ' else 99 end';
    }
}
