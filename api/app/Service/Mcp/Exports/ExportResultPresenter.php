<?php

namespace App\Service\Mcp\Exports;

use App\Service\Mcp\Artifacts\ArtifactFailure;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\CoreSchemas;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\Exports\ExportSchemas;
use App\Service\Mcp\Schemas\SchemaValidator;
use DateTimeImmutable;
use stdClass;

final class ExportResultPresenter
{
    public function present(ExportSnapshot $snapshot, ExportFormat $format, ?stdClass $artifact = null, ?ArtifactFailure $failure = null): stdClass
    {
        if ($artifact !== null && $failure !== null) {
            throw new ContractViolation(ErrorCode::InvalidOutput);
        }
        $value = $snapshot->value();
        $result = (object) [
            'kind' => 'submission_export', 'version' => 1, 'format' => $format->value,
            'renderer_version' => ExportRenderer::VERSION, 'captured_at' => $value->captured_at,
            'row_count' => $snapshot->rowCount, 'field_ids' => $value->fields,
            'state' => $artifact !== null ? 'available' : ($failure !== null ? 'unavailable' : 'pending'),
        ];
        if ($artifact !== null) {
            $artifact = (new SchemaValidator())->validate(CoreSchemas::artifact(), $artifact, ErrorCode::InvalidOutput);
            if ($artifact->workspace_id !== $value->workspace_id || $artifact->form_id !== $value->form_id
                || $artifact->media_type !== $format->mediaType() || $artifact->status !== 'available'
                || $artifact->bytes < 1 || $artifact->bytes > 262144
                || new DateTimeImmutable($artifact->expires_at) <= new DateTimeImmutable($artifact->created_at)) {
                throw new ContractViolation(ErrorCode::InvalidOutput);
            }
            $result->artifact = $artifact;
        }
        if ($failure !== null) {
            $result->reason = $failure->value;
        }

        return (new SchemaValidator())->validate(ExportSchemas::result(), $result, ErrorCode::InvalidOutput);
    }
}
