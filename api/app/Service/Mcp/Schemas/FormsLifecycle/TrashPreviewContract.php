<?php

namespace App\Service\Mcp\Schemas\FormsLifecycle;

use App\Service\Mcp\Approvals\ApprovalPreviewContract;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\ValueSchema;
use App\Service\Mcp\Schemas\ViolationCode;
use stdClass;

final class TrashPreviewContract implements ApprovalPreviewContract
{
    public function operationId(): string
    {
        return TrashSchemas::OPERATION;
    }

    public function operationVersion(): int
    {
        return 1;
    }

    public function kind(): string
    {
        return 'form_lifecycle';
    }

    public function version(): int
    {
        return 1;
    }

    public function schema(): ValueSchema
    {
        return TrashSchemas::preview();
    }

    public function assertBindings(stdClass $preview, SemanticProposal $proposal): void
    {
        if ($proposal->schemaVersion !== 1 || $proposal->effects !== [] || $proposal->cost !== null
            || $proposal->destination !== null || $proposal->rowIds !== [] || $proposal->recipientIds !== []
            || get_object_vars($proposal->quota) !== []
            || count($proposal->targets) !== count($preview->targets)
            || count($proposal->fields) !== count($proposal->targets)
            || JsonValue::canonical($proposal->changes->preview ?? null) !== JsonValue::canonical($preview)
            || ($preview->variant === 'single' && count($preview->targets) !== 1)) {
            $this->invalid();
        }

        $ids = [];
        $changes = 0;
        foreach ($preview->targets as $index => $target) {
            $frozen = $proposal->targets[$index];
            $selection = $proposal->fields[$index];
            if ($frozen->type !== 'form' || $frozen->id !== $target->form_id
                || $frozen->workspace_id !== $target->workspace_id || $frozen->revision !== $target->expected_revision
                || $selection->form_id !== $target->form_id || isset($ids[$target->form_id])
                || ($index > 0 && $preview->targets[$index - 1]->form_id >= $target->form_id)
                || $target->workspace_id !== $preview->targets[0]->workspace_id
                || count(array_unique($selection->field_ids)) !== count($selection->field_ids)) {
                $this->invalid();
            }
            $ids[$target->form_id] = true;
            $changes += $target->transition === 'trash' ? 1 : 0;
        }
        $consequences = $changes === 0 ? ['no_change'] : [
            'hides_forms', 'prevents_new_submissions',
            'preserves_submissions_and_versions', 'does_not_recall_prior_deliveries',
        ];
        if ($preview->counts->targets !== count($ids) || $preview->counts->changes !== $changes
            || $preview->counts->unchanged !== count($ids) - $changes
            || $preview->consequences !== $consequences) {
            $this->invalid();
        }
    }

    private function invalid(): never
    {
        throw ContractViolation::at(ErrorCode::InvalidOutput, '$', ViolationCode::Inconsistent);
    }
}
