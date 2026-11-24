<?php

namespace App\Service\Mcp\Projections\Lifecycle;

use App\Service\Mcp\Lifecycle\FormCreatePlan;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\FormsLifecycle\CreateSchemas;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Schemas\ViolationCode;
use stdClass;

final class CreateResult
{
    public function validate(stdClass $result, SemanticProposal $proposal): stdClass
    {
        $plan = FormCreatePlan::fromProposal($proposal);
        $result = $this->validateData($result);
        if ($result->workspace_id !== $plan->workspaceId()
            || $result->outcome !== ($plan->recovering() ? 'recovered' : 'created')) {
            $this->invalid();
        }

        return $result;
    }

    public function validateData(stdClass $result): stdClass
    {
        $result = (new SchemaValidator())->validate(CreateSchemas::result(), $result, ErrorCode::InvalidOutput);
        if ($result->initial_etag !== '"form-'.$result->form_id.'-v1"'
            || $result->effect !== ($result->outcome === 'created' ? 'committed' : 'not_reexecuted')) {
            $this->invalid();
        }

        return $result;
    }

    public function bindInput(stdClass $result, stdClass $arguments): stdClass
    {
        $result = $this->validateData($result);
        if ($result->workspace_id !== CreateSchemas::validateInput($arguments)->workspace_id) {
            $this->invalid();
        }

        return $result;
    }

    private function invalid(): never
    {
        throw ContractViolation::at(ErrorCode::InvalidOutput, '$', ViolationCode::Inconsistent);
    }
}
