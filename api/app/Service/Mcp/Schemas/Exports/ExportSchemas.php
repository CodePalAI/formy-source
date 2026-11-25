<?php

namespace App\Service\Mcp\Schemas\Exports;

use App\Service\Mcp\Exports\ExportFormat;
use App\Service\Mcp\Artifacts\ArtifactFailure;
use App\Service\Mcp\Schemas\CoreSchemas;
use App\Service\Mcp\Schemas\CreatedAtWindow;
use App\Service\Mcp\Schemas\DataSchemas;
use App\Service\Mcp\Schemas\DraftSchemas;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\ValueSchema;
use stdClass;

final class ExportSchemas
{
    public static function input(): ValueSchema
    {
        $order = DataSchemas::query()->properties['order'];

        return ValueSchema::object(DraftSchemas::base() + [
            'status' => ValueSchema::enum(['completed']),
            'fields' => ValueSchema::list(Scalars::field(), 100, 1, true),
            'format' => ValueSchema::enum(array_column(ExportFormat::cases(), 'value')),
            'selection' => ValueSchema::variant('kind', [
                'ids' => ValueSchema::object([
                    'kind' => ValueSchema::enum(['ids']),
                    'submission_ids' => ValueSchema::list(Scalars::id(), 500, 1, true),
                    'order' => $order,
                ]),
                'query' => ValueSchema::object([
                    'kind' => ValueSchema::enum(['query']), 'filters' => DataSchemas::filters(), 'order' => $order,
                    'created_at' => CreatedAtWindow::schema(),
                ], ['kind', 'filters', 'order']),
            ]),
        ]);
    }

    public static function normalize(stdClass $input): stdClass
    {
        if ($input->selection->kind === 'query' && isset($input->selection->created_at)) {
            $input->selection->created_at = CreatedAtWindow::normalize($input->selection->created_at);
        }

        return $input;
    }

    /** The private snapshot query is validated by the same authoritative read contracts. */
    public static function query(stdClass $input): stdClass
    {
        $query = (object) [
            'workspace_id' => $input->workspace_id, 'form_id' => $input->form_id, 'status' => $input->status,
            'fields' => $input->fields, 'filters' => $input->selection->kind === 'query' ? $input->selection->filters : [],
            'order' => $input->selection->order, 'limit' => 50, 'cursor' => null,
        ];
        if (isset($input->selection->created_at)) {
            $query->created_at = $input->selection->created_at;
        }

        return $query;
    }

    public static function snapshot(): ValueSchema
    {
        return ValueSchema::object([
            'version' => ValueSchema::integer(1, 1),
            'workspace_id' => Scalars::id(), 'form_id' => Scalars::id(), 'revision' => Scalars::id(),
            'captured_at' => Scalars::timestamp(), 'fields' => ValueSchema::list(Scalars::field(), 100, 1, true),
            'source_digest' => ValueSchema::text(64, 64, '^[a-f0-9]{64}$'),
            'rows' => ValueSchema::list(DataSchemas::submission(), 500),
        ]);
    }

    public static function result(): ValueSchema
    {
        $base = [
            'kind' => ValueSchema::enum(['submission_export']), 'version' => ValueSchema::integer(1, 1),
            'format' => ValueSchema::enum(array_column(ExportFormat::cases(), 'value')),
            'renderer_version' => ValueSchema::integer(1, 1),
            'row_count' => ValueSchema::integer(0, 500), 'captured_at' => Scalars::timestamp(),
            'field_ids' => ValueSchema::list(Scalars::field(), 100, 1, true),
        ];

        return ValueSchema::variant('state', [
            'pending' => ValueSchema::object($base + ['state' => ValueSchema::enum(['pending'])]),
            'available' => ValueSchema::object($base + [
                'state' => ValueSchema::enum(['available']), 'artifact' => CoreSchemas::artifact(),
            ]),
            'unavailable' => ValueSchema::object($base + [
                'state' => ValueSchema::enum(['unavailable']), 'reason' => ValueSchema::enum(array_column(ArtifactFailure::cases(), 'value')),
            ]),
        ]);
    }

    public static function preview(): ValueSchema
    {
        return ValueSchema::object([
            'kind' => ValueSchema::enum(['submission_export_snapshot']), 'version' => ValueSchema::integer(1, 1),
            'operation_type' => ValueSchema::enum(['submissions.export']), 'operation_version' => ValueSchema::integer(1, 1),
            'workspace_id' => Scalars::id(), 'form_id' => Scalars::id(), 'revision' => Scalars::id(),
            'format' => ValueSchema::enum(array_column(ExportFormat::cases(), 'value')),
            'renderer_version' => ValueSchema::integer(1, 1), 'status' => ValueSchema::enum(['completed']),
            'data_profile' => ValueSchema::enum(['typed_submission_rows_v1']),
            'field_ids' => ValueSchema::list(Scalars::field(), 100, 1, true),
            'referenced_field_ids' => ValueSchema::list(Scalars::field(), 250, 1, true),
            'definitions' => ValueSchema::list(CoreSchemas::fieldMetadata(), 200),
            'selection' => self::input()->properties['selection'],
            'captured_at' => Scalars::timestamp(), 'row_count' => ValueSchema::integer(0, 500),
            'bytes' => ValueSchema::integer(1, 262144), 'redacted_cells' => ValueSchema::integer(0, 10000),
            'snapshot' => ValueSchema::enum(['complete_immutable_capture']),
            'later_matches' => ValueSchema::enum(['excluded']),
            'changed_sources' => ValueSchema::enum(['refused']),
            'retention_seconds' => ValueSchema::integer(1, 3600),
            'retention_from' => ValueSchema::enum(['captured_at']),
            'expires_no_later_than' => Scalars::timestamp(),
            'effect' => ValueSchema::enum(['not_executed']),
        ]);
    }

    public static function plan(): ValueSchema
    {
        return ValueSchema::object([
            'profile' => ValueSchema::enum(['submission_export_snapshot_v1']),
            'arguments' => self::input(), 'snapshot' => self::snapshot(),
            'renderer_version' => ValueSchema::integer(1, 1),
            'content_hash' => self::digest(), 'bytes' => ValueSchema::integer(1, 262144),
            'preview' => self::preview(),
        ]);
    }

    public static function digest(): ValueSchema
    {
        return ValueSchema::text(64, 64, '^[a-f0-9]{64}$');
    }

    public static function destination(): ValueSchema
    {
        return ValueSchema::object([
            'kind' => ValueSchema::enum(['private_formy_artifact']), 'version' => ValueSchema::integer(1, 1),
        ]);
    }

    public static function effect(): ValueSchema
    {
        return ValueSchema::object([
            'snapshot_hash' => self::digest(), 'content_hash' => self::digest(),
            'bytes' => ValueSchema::integer(1, 262144), 'renderer_version' => ValueSchema::integer(1, 1),
            'format' => ValueSchema::enum(array_column(ExportFormat::cases(), 'value')),
        ]);
    }

    public static function quota(): ValueSchema
    {
        return ValueSchema::object([
            'max_rows' => ValueSchema::integer(1, 500), 'max_snapshot_bytes' => ValueSchema::integer(1, 65536),
            'max_file_bytes' => ValueSchema::integer(1, 262144), 'active_per_connection' => ValueSchema::integer(1, 10),
            'retention_seconds' => ValueSchema::integer(1, 3600),
        ]);
    }

    public static function committed(): ValueSchema
    {
        return ValueSchema::object(['operation_id' => Scalars::uuid(), 'artifact_id' => Scalars::uuid()]);
    }
}
