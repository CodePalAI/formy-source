<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Mcp\Contracts\Classification;
use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Schemas\ContractLimits;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\ErrorEnvelope;
use App\Service\Mcp\Schemas\JobReceiptRules;
use App\Service\Mcp\Schemas\OperationSchema;
use App\Service\Mcp\Schemas\ReceiptSchemas;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Schemas\ValueSchema;
use App\Service\Mcp\Schemas\ViolationCode;
use LogicException;
use stdClass;

/** Closed record projection only; the caller must obtain fresh ledger-authorized DTOs. */
final readonly class McpOperationRecordContract
{
    private ValueSchema $input;

    /** @var array<string, McpOperationBinding> */
    private array $bindings;

    /** @var array<string, ValueSchema> */
    private array $results;

    public function __construct(
        public OperationContract $operation,
        OperationSchema $schema,
        private McpOperationToolRegistry $origins,
        private SchemaValidator $validator = new SchemaValidator(),
    ) {
        $input = ValueSchema::object(['operation_id' => Scalars::uuid()]);
        if (! in_array($operation->id, ['operations.status', 'operations.result'], true)
            || $operation->classification !== Classification::Direct
            || $operation->semantics->mutates
            || $operation->plannedTool === null
            || $operation->availability === 'disabled_in_checkout'
            || $schema->operationId !== $operation->id
            || $schema->version !== $operation->version
            || $schema->requiresFields
            || self::fingerprint($schema->input) !== self::fingerprint($input)) {
            throw new LogicException('An operation record requires its exact canonical read contract and UUID-only input.');
        }

        $bindings = $results = [];
        foreach ($origins->all() as $binding) {
            if ($origins->registered($binding->operation->id, $binding->operation->version) !== $binding) {
                continue;
            }
            $result = $binding->tool->resultSchema();
            if (! hash_equals($binding->resultSchemaFingerprint, self::fingerprint($result))) {
                throw McpRuntimeFailure::unavailable();
            }
            $bindings[$binding->operation->id] = $binding;
            $results[$binding->operation->id] = $result;
        }
        if ($bindings === []) {
            throw McpRuntimeFailure::unavailable();
        }
        ksort($bindings);
        $this->bindings = $bindings;
        $this->results = $results;
        $this->input = $input;
    }

    public function input(mixed $arguments): stdClass
    {
        return $this->validator->validate($this->input, $arguments);
    }

    public function inputJsonSchema(): array
    {
        return [
            '$schema' => 'https://json-schema.org/draft/2020-12/schema',
        ] + $this->input->jsonSchema();
    }

    public function outputJsonSchema(): array
    {
        $cases = [];
        foreach ($this->bindings as $binding) {
            $this->assertRegistered($binding);
            if ($this->operation->id === 'operations.status') {
                $cases[] = $this->statusSchema($binding)->jsonSchema();
                continue;
            }

            $schema = $binding->output->schema()->jsonSchema();
            $data = $schema['properties']->data;
            $data['properties']->receipt = $this->receiptSchema($binding)->jsonSchema();
            $data['properties']->approval = ['type' => 'null'];
            $data['properties']->result = ['type' => 'object'] + $this->results[$binding->operation->id]->jsonSchema();
            $schema['properties']->data = $data;
            $cases[] = $schema;
        }

        return [
            '$schema' => 'https://json-schema.org/draft/2020-12/schema',
            'type' => 'object',
            'oneOf' => [...$cases, ErrorEnvelope::schema()->jsonSchema()],
        ];
    }

    /** Status consumes a receipt; result consumes exactly the ledger's {receipt, result} DTO. */
    public function make(stdClass $arguments, mixed $authorizedRecord): stdClass
    {
        $input = $this->input($arguments);
        if (! $authorizedRecord instanceof stdClass) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$', ViolationCode::Type);
        }

        $status = $this->operation->id === 'operations.status';
        $receipt = $status ? $authorizedRecord : ($authorizedRecord->receipt ?? null);
        $binding = $this->bindingFor($receipt);
        if ($status) {
            $output = $this->validator->validate($this->statusSchema($binding), (object) [
                'kind' => 'result',
                'operation' => $this->operation->id,
                'version' => $this->operation->version,
                'state' => 'read',
                'data' => $receipt,
            ], ErrorCode::InvalidOutput, ContractLimits::output());
            JobReceiptRules::assertConsistent($output->data, $binding->operation->version);
            $this->assertRequestedId($input, $output->data);

            return $output;
        }

        $record = $this->validator->validate(ValueSchema::object([
            'receipt' => $this->receiptSchema($binding),
            'result' => $this->results[$binding->operation->id],
        ]), $authorizedRecord, ErrorCode::InvalidOutput, ContractLimits::output());
        $this->assertRequestedId($input, $record->receipt);

        return $binding->output->make($record->receipt, null, $record->result);
    }

    private function bindingFor(mixed $receipt): McpOperationBinding
    {
        if (! $receipt instanceof stdClass
            || ! is_string($receipt->operation_type ?? null)
            || ! is_int($receipt->operation_version ?? null)) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$', ViolationCode::Type);
        }
        $binding = $this->bindings[$receipt->operation_type] ?? null;
        if ($binding === null || $binding->operation->version !== $receipt->operation_version) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$', ViolationCode::Unsupported);
        }
        $this->assertRegistered($binding);

        return $binding;
    }

    private function assertRegistered(McpOperationBinding $binding): void
    {
        if ($this->origins->registered($binding->operation->id, $binding->operation->version) !== $binding) {
            throw McpRuntimeFailure::unavailable();
        }
    }

    private function assertRequestedId(stdClass $input, stdClass $receipt): void
    {
        if ($receipt->operation_id !== $input->operation_id) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$', ViolationCode::Inconsistent);
        }
    }

    private function receiptSchema(McpOperationBinding $binding): ValueSchema
    {
        $receipt = ReceiptSchemas::job([$binding->operation->id]);

        return ValueSchema::object(array_replace($receipt->properties, [
            'operation_version' => ValueSchema::integer($binding->operation->version, $binding->operation->version),
        ]), $receipt->required, $receipt->constraints['minProperties']);
    }

    private function statusSchema(McpOperationBinding $binding): ValueSchema
    {
        return ValueSchema::object([
            'kind' => ValueSchema::enum(['result']),
            'operation' => ValueSchema::enum([$this->operation->id]),
            'version' => ValueSchema::integer($this->operation->version, $this->operation->version),
            'state' => ValueSchema::enum(['read']),
            'data' => $this->receiptSchema($binding),
        ]);
    }

    private static function fingerprint(ValueSchema $schema): string
    {
        return hash('sha256', json_encode($schema->jsonSchema(), JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE));
    }
}
