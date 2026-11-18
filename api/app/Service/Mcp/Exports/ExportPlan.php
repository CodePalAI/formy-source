<?php

namespace App\Service\Mcp\Exports;

use App\Service\Mcp\Operations\EffectIntent;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Projections\FieldSelection;
use App\Service\Mcp\Schemas\ContractLimits;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\Exports\ExportSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Submissions\SubmissionReadFields;
use Carbon\CarbonImmutable;
use stdClass;

final readonly class ExportPlan
{
    public const EXECUTOR = 'submissions.export.file.v1';

    private function __construct(private string $canonical, public ExportLimits $limits)
    {
    }

    public static function capture(
        stdClass $arguments,
        ExportSnapshot $snapshot,
        array $definitions,
        ExportRenderer $renderer,
        ExportLimits $limits,
    ): self {
        $arguments = ExportSchemas::normalize((new SchemaValidator())->validate(ExportSchemas::input(), $arguments));
        $value = $snapshot->value();
        $format = ExportFormat::from($arguments->format);
        $rendered = $renderer->render($snapshot, $format);
        $redactions = array_sum(array_map(fn (stdClass $row) => self::redactions($row->fields), $value->rows));
        $preview = (object) [
            'kind' => 'submission_export_snapshot', 'version' => 1, 'operation_type' => 'submissions.export', 'operation_version' => 1,
            'workspace_id' => $value->workspace_id, 'form_id' => $value->form_id, 'revision' => $value->revision,
            'format' => $format->value, 'renderer_version' => ExportRenderer::VERSION, 'status' => 'completed',
            'data_profile' => 'typed_submission_rows_v1',
            'field_ids' => $value->fields, 'referenced_field_ids' => SubmissionReadFields::references(ExportSchemas::query($arguments)),
            'definitions' => $definitions, 'selection' => $arguments->selection, 'captured_at' => $value->captured_at,
            'row_count' => $snapshot->rowCount, 'bytes' => $rendered->bytes, 'redacted_cells' => $redactions,
            'snapshot' => 'complete_immutable_capture', 'later_matches' => 'excluded', 'changed_sources' => 'refused',
            'retention_seconds' => $limits->retentionSeconds, 'retention_from' => 'captured_at',
            'expires_no_later_than' => CarbonImmutable::parse($value->captured_at)->addSeconds($limits->retentionSeconds)->utc()->format('Y-m-d\TH:i:s\Z'),
            'effect' => 'not_executed',
        ];

        return self::fromChanges((object) [
            'profile' => 'submission_export_snapshot_v1', 'arguments' => $arguments, 'snapshot' => $value,
            'renderer_version' => ExportRenderer::VERSION, 'content_hash' => $rendered->digest,
            'bytes' => $rendered->bytes, 'preview' => $preview,
        ], $limits);
    }

    public static function fromProposal(SemanticProposal $proposal): self
    {
        $validator = new SchemaValidator();
        $quota = $validator->validate(ExportSchemas::quota(), $proposal->quota, ErrorCode::InvalidOutput);
        $plan = self::fromChanges($proposal->changes, new ExportLimits(
            rows: $quota->max_rows,
            snapshotBytes: $quota->max_snapshot_bytes,
            fileBytes: $quota->max_file_bytes,
            activePerConnection: $quota->active_per_connection,
            retentionSeconds: $quota->retention_seconds,
        ));
        if (JsonValue::canonical($proposal->value(), self::budget()) !== JsonValue::canonical($plan->proposal()->value(), self::budget())) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }

        return $plan;
    }

    private static function fromChanges(stdClass $changes, ExportLimits $limits): self
    {
        $changes = (new SchemaValidator())->validate(ExportSchemas::plan(), $changes, ErrorCode::InvalidOutput, self::budget());
        $input = $changes->arguments;
        $value = $changes->snapshot;
        $preview = $changes->preview;
        $references = SubmissionReadFields::references(ExportSchemas::query($input));
        if ($value->workspace_id !== $input->workspace_id || $value->form_id !== $input->form_id
            || $value->revision !== $input->expected_revision || $value->fields !== $input->fields
            || $preview->workspace_id !== $value->workspace_id || $preview->form_id !== $value->form_id
            || $preview->revision !== $value->revision || $preview->format !== $input->format
            || $preview->field_ids !== $input->fields || $preview->referenced_field_ids !== $references
            || $preview->captured_at !== $value->captured_at || $preview->row_count !== count($value->rows)
            || $preview->bytes !== $changes->bytes || $preview->retention_seconds !== $limits->retentionSeconds
            || $preview->expires_no_later_than !== CarbonImmutable::parse($value->captured_at)->addSeconds($limits->retentionSeconds)->utc()->format('Y-m-d\TH:i:s\Z')
            || $preview->redacted_cells !== array_sum(array_map(fn (stdClass $row) => self::redactions($row->fields), $value->rows))
            || JsonValue::canonical($preview->selection) !== JsonValue::canonical($input->selection)
            || count($value->rows) > $limits->rows || $changes->bytes > $limits->fileBytes) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }
        $rowIds = array_column($value->rows, 'submission_id');
        if (count(array_unique($rowIds)) !== count($rowIds)) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }
        foreach ($value->rows as $row) {
            if ($row->workspace_id !== $value->workspace_id || $row->form_id !== $value->form_id
                || $row->selected_field_ids !== $value->fields || $row->status !== 'completed') {
                throw new OperationException(OperationFailure::PayloadUnavailable);
            }
        }
        $metadataIds = [];
        foreach ($preview->definitions as $field) {
            $metadataIds[] = $field->field_id;
            foreach ($field->children as $child) {
                $metadataIds[] = $child->field_id;
            }
        }
        sort($metadataIds, SORT_STRING);
        if ($metadataIds !== $references) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }
        if ($input->selection->kind === 'ids') {
            $expected = $input->selection->submission_ids;
            sort($rowIds, SORT_NUMERIC);
            sort($expected, SORT_NUMERIC);
            if ($rowIds !== $expected) {
                throw new OperationException(OperationFailure::PayloadUnavailable);
            }
        }
        JsonValue::assertBudget($value, $limits->snapshot(), ErrorCode::Limit);

        return new self(JsonValue::canonical($changes, self::budget()), $limits);
    }

    public function value(): stdClass
    {
        return json_decode($this->canonical, false, 32, JSON_THROW_ON_ERROR);
    }

    public function snapshot(FieldSelection $selection, SafeContractValidator $contracts): ExportSnapshot
    {
        return ExportSnapshot::fromValue($this->value()->snapshot, $selection, $contracts, $this->limits);
    }

    public function proposal(): SemanticProposal
    {
        $changes = $this->value();
        $value = $changes->snapshot;
        $destination = (object) ['kind' => 'private_formy_artifact', 'version' => 1];

        return new SemanticProposal(
            1,
            [(object) ['type' => 'form', 'id' => $value->form_id, 'workspace_id' => $value->workspace_id, 'revision' => $value->revision]],
            [(object) ['form_id' => $value->form_id, 'field_ids' => $changes->preview->referenced_field_ids]],
            array_column($value->rows, 'submission_id'),
            [],
            $destination,
            null,
            (object) [
                'max_rows' => $this->limits->rows, 'max_snapshot_bytes' => $this->limits->snapshotBytes,
                'max_file_bytes' => $this->limits->fileBytes, 'active_per_connection' => $this->limits->activePerConnection,
                'retention_seconds' => $this->limits->retentionSeconds,
            ],
            $changes,
            [new EffectIntent(self::EXECUTOR, $destination, (object) [
                'snapshot_hash' => hash('sha256', JsonValue::canonical($value, $this->limits->snapshot())),
                'content_hash' => $changes->content_hash, 'bytes' => $changes->bytes,
                'renderer_version' => $changes->renderer_version, 'format' => $changes->arguments->format,
            ])],
        );
    }

    public function assertFile(RenderedExport $file): void
    {
        $value = $this->value();
        if ($file->format->value !== $value->arguments->format || $file->bytes !== $value->bytes
            || ! hash_equals($value->content_hash, $file->digest)) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }
    }

    public function deadline(): CarbonImmutable
    {
        return CarbonImmutable::parse($this->value()->preview->expires_no_later_than)->utc();
    }

    private static function budget(): ContractLimits
    {
        return new ContractLimits(bytes: 131072);
    }

    private static function redactions(array $fields): int
    {
        $count = 0;
        foreach ($fields as $field) {
            if ($field->value->kind === 'redacted') {
                $count++;
            } elseif ($field->value->kind === 'repeater') {
                foreach ($field->value->rows as $row) {
                    $count += self::redactions($row->fields);
                }
            }
        }

        return $count;
    }
}
