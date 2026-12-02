<?php

namespace App\Service\Mcp\Projections\Lifecycle;

use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\FormsLifecycle\UnpublishPreviewContract;
use App\Service\Mcp\Schemas\FormsLifecycle\UnpublishSchemas;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Schemas\ViolationCode;
use stdClass;

final class UnpublishResult
{
    public function validate(stdClass $result, SemanticProposal $proposal): stdClass
    {
        $result = $this->validateData($result);
        $contract = new UnpublishPreviewContract();
        $preview = (new SchemaValidator())->validate($contract->schema(), $proposal->changes->preview, ErrorCode::InvalidOutput);
        $contract->assertBindings($preview, $proposal);
        if (count($result->items) !== count($proposal->targets) || $result->variant !== $preview->variant) {
            $this->invalid();
        }
        foreach ($result->items as $index => $item) {
            $target = $proposal->targets[$index];
            $changed = $preview->targets[$index]->transition !== 'no_op';
            if ($item->workspace_id !== $target->workspace_id || $item->form_id !== $target->id
                || $item->previous_revision !== $target->revision
                || $item->outcome !== UnpublishSchemas::outcome($preview->variant, $changed)) {
                $this->invalid();
            }
        }

        return $result;
    }

    public function validateData(stdClass $result): stdClass
    {
        $result = (new SchemaValidator())->validate(UnpublishSchemas::result(), $result, ErrorCode::InvalidOutput);
        $changes = 0;
        foreach ($result->items as $index => $item) {
            $changed = in_array($item->outcome, ['published', 'unpublished'], true);
            if ($item->outcome !== UnpublishSchemas::outcome($result->variant, $changed)
                || $item->revision !== $item->previous_revision + (int) $changed
                || $item->etag !== '"form-'.$item->form_id.'-v'.$item->revision.'"'
                || ($index > 0 && $result->items[$index - 1]->form_id >= $item->form_id)
                || $item->workspace_id !== $result->items[0]->workspace_id) {
                $this->invalid();
            }
            $changes += (int) $changed;
        }
        if ($result->counts->targets !== count($result->items) || $result->counts->changes !== $changes
            || $result->counts->unchanged !== count($result->items) - $changes) {
            $this->invalid();
        }

        return $result;
    }

    public function bindInput(stdClass $result, stdClass $arguments): stdClass
    {
        $result = $this->validateData($result);
        $input = UnpublishSchemas::validateInput($arguments);
        if (count($input->targets) !== count($result->items) || $input->variant !== $result->variant) {
            $this->invalid();
        }
        foreach ($result->items as $index => $item) {
            if ($item->workspace_id !== $input->workspace_id || $item->form_id !== $input->targets[$index]->form_id
                || $item->previous_revision !== $input->targets[$index]->expected_revision) {
                $this->invalid();
            }
        }

        return $result;
    }

    private function invalid(): never
    {
        throw ContractViolation::at(ErrorCode::InvalidOutput, '$', ViolationCode::Inconsistent);
    }
}
