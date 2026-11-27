<?php

namespace App\Service\Mcp\Schemas;

use InvalidArgumentException;

final readonly class OperationSchema
{
    public ValueSchema $output;

    /** @param array<string, ValueSchema> $results @param list<string> $variants */
    public function __construct(
        public string $operationId,
        public int $version,
        public ValueSchema $input,
        array $results,
        public array $variants,
        public bool $requiresFields = false,
    ) {
        $states = [];
        foreach ($results as $state => $data) {
            if (! in_array($state, ['read', 'saved', 'unchanged', 'awaiting_approval'], true)) {
                throw new InvalidArgumentException('An executable operation requires a reviewed result state.');
            }
            $states[$state] = ValueSchema::object([
                'kind' => ValueSchema::enum(['result']),
                'operation' => ValueSchema::enum([$operationId]),
                'version' => ValueSchema::integer($version, $version),
                'state' => ValueSchema::enum([$state]),
                'data' => $data,
            ]);
        }
        $this->output = ValueSchema::variant('state', $states);
    }

    public function inputJsonSchema(): array
    {
        return ['$schema' => 'https://json-schema.org/draft/2020-12/schema'] + $this->input->jsonSchema();
    }

    public function outputJsonSchema(): array
    {
        $output = $this->output->jsonSchema();

        return [
            '$schema' => 'https://json-schema.org/draft/2020-12/schema',
            'type' => 'object',
            'oneOf' => [...($output['oneOf'] ?? [$output]), ErrorEnvelope::schema()->jsonSchema()],
        ];
    }
}
