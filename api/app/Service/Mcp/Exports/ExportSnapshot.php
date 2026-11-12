<?php

namespace App\Service\Mcp\Exports;

use App\Service\Forms\Submissions\SubmissionReadSnapshot;
use App\Service\Mcp\Projections\FieldSelection;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\Exports\ExportSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Mcp\Schemas\SchemaValidator;
use stdClass;

final readonly class ExportSnapshot
{
    public string $digest;

    public string $dataDigest;

    public int $rowCount;

    private function __construct(private string $canonical)
    {
        $value = $this->value();
        $this->digest = hash('sha256', $canonical);
        $this->rowCount = count($value->rows);
        unset($value->captured_at);
        $this->dataDigest = hash('sha256', JsonValue::canonical($value));
    }

    public static function capture(
        SubmissionReadSnapshot $read,
        FieldSelection $selection,
        array $fields,
        SafeContractValidator $contracts,
        ExportLimits $limits = new ExportLimits(),
    ): self {
        return self::fromValue((object) [
            'version' => 1,
            'workspace_id' => $selection->workspaceId, 'form_id' => $selection->formId,
            'revision' => $selection->schemaRevision, 'captured_at' => $read->capturedAt,
            'source_digest' => $read->sourceDigest,
            'fields' => $fields, 'rows' => $read->items,
        ], $selection, $contracts, $limits);
    }

    public static function fromValue(
        stdClass $value,
        FieldSelection $selection,
        SafeContractValidator $contracts,
        ExportLimits $limits = new ExportLimits(),
    ): self {
        $value = (new SchemaValidator())->validate(ExportSchemas::snapshot(), $value, ErrorCode::InvalidOutput, $limits->snapshot());
        $selection->assertScope($value->workspace_id, $value->form_id, ErrorCode::InvalidOutput);
        if ($value->revision !== $selection->schemaRevision || count($value->rows) > $limits->rows) {
            throw new ContractViolation(ErrorCode::InvalidOutput);
        }
        foreach ($value->fields as $field) {
            $selection->field($field, ErrorCode::InvalidOutput);
        }
        $ids = [];
        foreach ($value->rows as $row) {
            if ($row->status !== 'completed' || isset($ids[$row->submission_id])) {
                throw new ContractViolation(ErrorCode::InvalidOutput);
            }
            $ids[$row->submission_id] = true;
            $contracts->output('submissions.detail', (object) [
                'kind' => 'result', 'operation' => 'submissions.detail', 'version' => 1, 'state' => 'read', 'data' => $row,
            ], $selection, (object) [
                'workspace_id' => $value->workspace_id, 'form_id' => $value->form_id,
                'submission_id' => $row->submission_id, 'fields' => $value->fields,
            ]);
        }

        return new self(JsonValue::canonical($value, $limits->snapshot()));
    }

    public function value(): stdClass
    {
        return json_decode($this->canonical, false, 32, JSON_THROW_ON_ERROR);
    }

    public function document(): stdClass
    {
        $value = $this->value();

        return (object) [
            'version' => $value->version, 'workspace_id' => $value->workspace_id,
            'form_id' => $value->form_id, 'revision' => $value->revision, 'captured_at' => $value->captured_at,
            'fields' => $value->fields, 'rows' => $value->rows,
        ];
    }

    /** @return list<int> */
    public function rowIds(): array
    {
        return array_column($this->value()->rows, 'submission_id');
    }
}
