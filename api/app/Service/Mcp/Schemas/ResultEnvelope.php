<?php

namespace App\Service\Mcp\Schemas;

use App\Service\Mcp\Projections\FieldSelection;
use stdClass;

final class ResultEnvelope
{
    public function __construct(private readonly OperationSchemaRegistry $registry, private readonly SafeContractValidator $validator)
    {
    }

    public function make(string $operationId, string $state, stdClass $data, ?FieldSelection $selection = null, ?stdClass $arguments = null): stdClass
    {
        return $this->validator->output($operationId, (object) [
            'kind' => 'result', 'operation' => $operationId,
            'version' => $this->registry->get($operationId)->version, 'state' => $state, 'data' => $data,
        ], $selection, $arguments);
    }
}
