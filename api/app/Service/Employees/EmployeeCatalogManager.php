<?php

namespace App\Service\Employees;

use App\Models\Employees\EmployeeContractType;
use App\Models\Employees\EmployeeDocumentType;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * The organisation's catalog (contract §2.11) and contract types (§2.12):
 * created, edited and archived, never deleted. An archived entry keeps its
 * index number reserved and stays on the files that already have it.
 */
class EmployeeCatalogManager
{
    /** The document-type columns HR edits directly. */
    private const DOCUMENT_COLUMNS = ['name', 'key', 'index_number', 'kind', 'signature_mode', 'requires_review', 'required_for', 'required_contract_type_ids', 'due_rule', 'instructions', 'example', 'consent_text', 'parts', 'fields', 'position'];

    private const CONTRACT_COLUMNS = ['name', 'role', 'hourly_rate', 'summary_fields', 'extra_document_type_ids', 'position', 'fields', 'status'];

    public function __construct(private EmployeeAudit $audit)
    {
    }

    /** Active entries first, then catalog order; each with its usage count. */
    public function documentTypes(Workspace $workspace): Collection
    {
        return EmployeeDocumentType::query()
            ->where('workspace_id', $workspace->id)
            ->withCount('items')
            ->orderByRaw('archived_at is not null')
            ->orderBy('position')->orderBy('index_number')->orderBy('id')
            ->get();
    }

    /**
     * `$rawFields` is the request's whole `fields` array (or null), `$fieldsGiven`
     * whether the request named `fields` at all.
     */
    public function createDocumentType(Workspace $workspace, User $user, array $data, bool $fieldsGiven, ?array $rawFields): EmployeeDocumentType
    {
        $data = $this->documentData($data, $fieldsGiven, $rawFields);
        $data['key'] = ($data['key'] ?? null) ?: $this->freeKey((int) $workspace->id, 'doc_' . $data['index_number']);
        $data['position'] ??= ((int) EmployeeDocumentType::query()->where('workspace_id', $workspace->id)->max('position')) + 10;

        $type = EmployeeDocumentType::query()->create($data + [
            'workspace_id' => $workspace->id,
            'signature_mode' => EmployeeDocumentType::SIGNATURE_NONE,
            'requires_review' => true,
            'required_for' => EmployeeDocumentType::REQUIRED_ALL,
        ]);

        $this->audit->record((int) $workspace->id, null, 'document_type.created', [
            'key' => $type->key,
            'index_number' => $type->index_number,
            'kind' => $type->kind,
        ], $user, subjectType: 'document_type', subjectId: $type->id);

        return $type->refresh();
    }

    public function updateDocumentType(EmployeeDocumentType $type, User $user, array $data, bool $fieldsGiven, ?array $rawFields): EmployeeDocumentType
    {
        $data = $this->documentData($data, $fieldsGiven, $rawFields);
        if (array_key_exists('key', $data) && ! filled($data['key'])) {
            unset($data['key']);
        }
        $type->fill($data);
        $changed = array_keys($type->getDirty());
        if ($changed !== []) {
            $type->save();
            $this->audit->record((int) $type->workspace_id, null, 'document_type.updated', [
                'key' => $type->key,
                'index_number' => $type->index_number,
                'fields' => array_values($changed),
            ], $user, subjectType: 'document_type', subjectId: $type->id);
        }

        return $type;
    }

    public function archiveDocumentType(EmployeeDocumentType $type, User $user): EmployeeDocumentType
    {
        if ($type->archived_at === null) {
            $type->forceFill(['archived_at' => now()])->save();
            $this->audit->record((int) $type->workspace_id, null, 'document_type.archived', [
                'key' => $type->key,
                'index_number' => $type->index_number,
            ], $user, subjectType: 'document_type', subjectId: $type->id);
        }

        return $type;
    }

    public function contractTypes(Workspace $workspace): Collection
    {
        return EmployeeContractType::query()
            ->where('workspace_id', $workspace->id)
            ->withCount(['cases' => fn ($q) => $q->whereNull('archived_at')])
            ->orderByRaw('archived_at is not null')
            ->orderBy('position')->orderBy('name')->orderBy('id')
            ->get();
    }

    public function createContractType(Workspace $workspace, User $user, array $data): EmployeeContractType
    {
        $data = array_intersect_key($data, array_flip(self::CONTRACT_COLUMNS));
        $data['position'] ??= ((int) EmployeeContractType::query()->where('workspace_id', $workspace->id)->max('position')) + 10;

        $type = EmployeeContractType::query()->create(self::contractData($data) + [
            'workspace_id' => $workspace->id,
            'status' => EmployeeContractType::STATUS_READY,
        ]);

        $this->audit->record((int) $workspace->id, null, 'contract_type.created', ['name' => $type->name], $user, subjectType: 'contract_type', subjectId: $type->id);

        return $type->refresh();
    }

    public function updateContractType(EmployeeContractType $type, User $user, array $data, ?array $spots): EmployeeContractType
    {
        $data = array_intersect_key($data, array_flip(self::CONTRACT_COLUMNS));
        unset($data['fields']);
        if ($spots !== null) {
            $data['fields'] = $spots;
        }

        $type->fill(self::contractData($data));
        $changed = array_keys($type->getDirty());
        if ($changed !== []) {
            DB::transaction(function () use ($type, $user, $changed) {
                $type->save();
                $this->audit->record((int) $type->workspace_id, null, 'contract_type.updated', [
                    'name' => $type->name,
                    'fields' => array_values($changed),
                ], $user, subjectType: 'contract_type', subjectId: $type->id);
            });
        }

        return $type;
    }

    public function archiveContractType(EmployeeContractType $type, User $user): EmployeeContractType
    {
        if ($type->archived_at === null) {
            $type->forceFill(['archived_at' => now()])->save();
            $this->audit->record((int) $type->workspace_id, null, 'contract_type.archived', ['name' => $type->name], $user, subjectType: 'contract_type', subjectId: $type->id);
        }

        return $type;
    }

    /**
     * Only the editable columns; the sub-form's fields are taken whole from the
     * request (validation keeps only the keys it checks) and normalised.
     */
    private function documentData(array $data, bool $fieldsGiven, ?array $rawFields): array
    {
        $data = array_intersect_key($data, array_flip(self::DOCUMENT_COLUMNS));
        unset($data['fields']);
        if ($fieldsGiven) {
            $fields = SubFormFields::normalize($rawFields ?? []);
            $data['fields'] = $fields === [] ? null : $fields;
        }
        if (array_key_exists('index_number', $data)) {
            $data['index_number'] = (int) $data['index_number'];
        }
        if (array_key_exists('parts', $data)) {
            $parts = [];
            foreach ((array) ($data['parts'] ?? []) as $part) {
                $parts[] = array_filter([
                    'key' => (string) $part['key'],
                    'label' => trim((string) $part['label']),
                    'capture' => $part['capture'] ?? null,
                ], fn ($v) => $v !== null);
            }
            $data['parts'] = $parts === [] ? null : $parts;
        }
        if (array_key_exists('required_contract_type_ids', $data)) {
            $data['required_contract_type_ids'] = array_values(array_map('intval', (array) ($data['required_contract_type_ids'] ?? [])));
        }
        if (array_key_exists('due_rule', $data) && is_array($data['due_rule'])) {
            $data['due_rule'] = array_filter([
                'type' => $data['due_rule']['type'] ?? null,
                'days' => isset($data['due_rule']['days']) ? (int) $data['due_rule']['days'] : null,
                'day' => isset($data['due_rule']['day']) ? (int) $data['due_rule']['day'] : null,
            ], fn ($v) => $v !== null);
        }
        foreach (['instructions', 'example', 'consent_text'] as $key) {
            if (array_key_exists($key, $data) && is_string($data[$key])) {
                $data[$key] = trim($data[$key]) === '' ? null : trim($data[$key]);
            }
        }
        if (isset($data['name'])) {
            $data['name'] = trim((string) $data['name']);
        }

        return $data;
    }

    private static function contractData(array $data): array
    {
        if (array_key_exists('summary_fields', $data)) {
            $fields = [];
            foreach ((array) ($data['summary_fields'] ?? []) as $field) {
                $fields[] = ['key' => trim((string) $field['key']), 'label' => trim((string) $field['label'])];
            }
            $data['summary_fields'] = $fields === [] ? null : $fields;
        }
        if (array_key_exists('extra_document_type_ids', $data)) {
            $data['extra_document_type_ids'] = array_values(array_map('intval', (array) ($data['extra_document_type_ids'] ?? [])));
        }
        if (isset($data['name'])) {
            $data['name'] = trim((string) $data['name']);
        }
        if (array_key_exists('role', $data) && is_string($data['role'])) {
            $data['role'] = trim($data['role']) === '' ? null : trim($data['role']);
        }

        return $data;
    }

    /** `$base`, or `$base_2`, `$base_3`… whichever the workspace has not used. */
    private function freeKey(int $workspaceId, string $base): string
    {
        $taken = EmployeeDocumentType::query()->where('workspace_id', $workspaceId)->where('key', 'like', $base . '%')->pluck('key')->all();
        $key = $base;
        for ($n = 2; in_array($key, $taken, true); $n++) {
            $key = $base . '_' . $n;
        }

        return $key;
    }
}
