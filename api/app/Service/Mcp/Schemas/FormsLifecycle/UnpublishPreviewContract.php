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

/** Binds both `forms.visibility` variants: publish and unpublish (`draft`). */
final class UnpublishPreviewContract implements ApprovalPreviewContract
{
    public function operationId(): string
    {
        return UnpublishSchemas::OPERATION;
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
        return UnpublishSchemas::preview();
    }

    public function assertBindings(stdClass $preview, SemanticProposal $proposal): void
    {
        if ($proposal->schemaVersion !== 1 || $proposal->effects !== [] || $proposal->cost !== null
            || $proposal->destination !== null || $proposal->rowIds !== [] || $proposal->recipientIds !== []
            || get_object_vars($proposal->quota) !== [] || array_keys(get_object_vars($proposal->changes)) !== ['preview']
            || count($proposal->targets) !== count($preview->targets)
            || count($proposal->fields) !== count($proposal->targets)
            || JsonValue::canonical($proposal->changes->preview ?? null) !== JsonValue::canonical($preview)) {
            $this->invalid();
        }

        $changes = 0;
        foreach ($preview->targets as $index => $target) {
            $frozen = $proposal->targets[$index];
            $selection = $proposal->fields[$index];
            $transition = UnpublishSchemas::transition($preview->variant, $target->visibility);
            $changed = $transition !== 'no_op';
            if ($frozen->type !== 'form' || $frozen->id !== $target->form_id
                || $frozen->workspace_id !== $target->workspace_id || $frozen->revision !== $target->expected_revision
                || $selection->form_id !== $target->form_id
                || ($index > 0 && $preview->targets[$index - 1]->form_id >= $target->form_id)
                || $target->workspace_id !== $preview->targets[0]->workspace_id
                || count(array_unique($selection->field_ids)) !== count($selection->field_ids)
                || $target->transition !== $transition) {
                $this->invalid();
            }
            $changes += (int) $changed;
        }
        if ($preview->counts->targets !== count($preview->targets) || $preview->counts->changes !== $changes
            || $preview->counts->unchanged !== count($preview->targets) - $changes
            || $preview->consequences !== UnpublishSchemas::consequences($preview->variant, $changes > 0)) {
            $this->invalid();
        }
    }

    private function invalid(): never
    {
        throw ContractViolation::at(ErrorCode::InvalidOutput, '$', ViolationCode::Inconsistent);
    }
}
