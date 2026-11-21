<?php

namespace App\Service\Mcp\Schemas;

use stdClass;

final class ErrorEnvelope
{
    public static function fromViolation(ContractViolation $error): stdClass
    {
        return (new SchemaValidator())->validate(self::schema(), (object) [
            'kind' => 'error',
            'code' => $error->errorCode->value,
            'message' => $error->errorCode->message(),
            'retryable' => false,
            'issues' => array_map(fn (ValidationIssue $issue) => $issue->toObject(), $error->issues),
        ], ErrorCode::InvalidOutput);
    }

    public static function schema(): ValueSchema
    {
        return ValueSchema::object([
            'kind' => ValueSchema::enum(['error']),
            'code' => ValueSchema::enum(array_column(ErrorCode::cases(), 'value')),
            'message' => ValueSchema::enum(array_map(fn (ErrorCode $code) => $code->message(), ErrorCode::cases())),
            'retryable' => ValueSchema::boolean(),
            'issues' => ValueSchema::list(ValueSchema::object([
                'path' => ValueSchema::text(256, 1, '^\$(?:\.[a-z][a-z0-9_]*|\[[0-9]+\])*$'),
                'code' => ValueSchema::enum(array_column(ViolationCode::cases(), 'value')),
            ]), 16),
        ]);
    }
}
