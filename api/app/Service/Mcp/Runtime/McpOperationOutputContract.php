<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Mcp\Contracts\Classification;
use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Schemas\ContractLimits;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\ErrorEnvelope;
use App\Service\Mcp\Schemas\JobReceiptRules;
use App\Service\Mcp\Schemas\JobState;
use App\Service\Mcp\Schemas\ReceiptSchemas;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Schemas\ValueSchema;
use App\Service\Mcp\Schemas\ViolationCode;
use InvalidArgumentException;
use stdClass;

final readonly class McpOperationOutputContract
{
    private ValueSchema $output;

    public function __construct(
        private OperationContract $operation,
        ValueSchema $result,
        private McpApprovalContinuation $continuations,
        private SchemaValidator $validator = new SchemaValidator(),
    ) {
        if (! in_array($operation->classification, [Classification::Direct, Classification::ApprovalGated], true)
            || ! $operation->semantics->mutates
            || ! in_array($result->type, ['object', 'variant'], true)
            || $result->allowsNull) {
            throw new InvalidArgumentException('Ledger tool output requires a customer mutation and a closed object result.');
        }
        $this->output = ValueSchema::object([
            'kind' => ValueSchema::enum(['result']),
            'operation' => ValueSchema::enum([$operation->id]),
            'version' => ValueSchema::integer($operation->version, $operation->version),
            'state' => ValueSchema::enum(array_column(JobState::cases(), 'value')),
            'data' => ValueSchema::object([
                'receipt' => ReceiptSchemas::job([$operation->id]),
                'approval' => $continuations->schema()->nullable(),
                'result' => $result->nullable(),
            ]),
        ]);
    }

    public function schema(): ValueSchema
    {
        return $this->output;
    }

    public function jsonSchema(): array
    {
        return [
            '$schema' => 'https://json-schema.org/draft/2020-12/schema',
            'type' => 'object',
            'oneOf' => [$this->output->jsonSchema(), ErrorEnvelope::schema()->jsonSchema()],
        ];
    }

    /** Inputs must originate from the authorized ledger, not decrypted rows or SDK arguments. */
    public function make(stdClass $receipt, ?stdClass $approval, ?stdClass $result): stdClass
    {
        $receipt = $this->validator->validate(
            $this->output->properties['data']->properties['receipt'],
            $receipt,
            ErrorCode::InvalidOutput,
            ContractLimits::output(),
        );

        return $this->validate((object) [
            'kind' => 'result',
            'operation' => $this->operation->id,
            'version' => $this->operation->version,
            'state' => $receipt->state,
            'data' => (object) ['receipt' => $receipt, 'approval' => $approval, 'result' => $result],
        ]);
    }

    public function validate(mixed $value): stdClass
    {
        $output = $this->validator->validate($this->output, $value, ErrorCode::InvalidOutput, ContractLimits::output());
        $data = $output->data;
        JobReceiptRules::assertConsistent($data->receipt, $this->operation->version, '$.data.receipt');
        if ($output->state !== $data->receipt->state
            || ($output->state === JobState::AwaitingApproval->value && ($data->approval === null || $data->result !== null))
            || ($output->state !== JobState::AwaitingApproval->value && $data->approval !== null)
            || ($output->state === JobState::Succeeded->value && $data->result === null)) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data', ViolationCode::Inconsistent);
        }
        if ($data->approval !== null) {
            $data->approval = $this->continuations->validate($data->approval);
        }

        return $output;
    }
}
