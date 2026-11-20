<?php

namespace App\Service\Mcp\Projections;

use App\Service\AI\Prompts\Form\FormFieldSchemas;
use App\Service\Forms\SubmissionRowExpander;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Schemas\ValueSchema;
use App\Service\Mcp\Schemas\ViolationCode;

final readonly class FieldDefinition
{
    private function __construct(
        public string $id,
        public string $type,
        public bool $sensitive,
        public bool $secret,
        public bool $uploads,
    ) {
    }

    /** A detached stored definition, not an MCP argument or a model resource. */
    public static function fromStored(array $field, bool $sensitive = false, ?string $groupId = null): self
    {
        $validator = new SchemaValidator();
        $id = $validator->validate(Scalars::reference(), $field['id'] ?? null, ErrorCode::InvalidOutput);
        $type = $validator->validate(ValueSchema::enum(self::types()), $field['type'] ?? null, ErrorCode::InvalidOutput);
        if ($groupId !== null) {
            $validator->validate(Scalars::reference(), $groupId, ErrorCode::InvalidOutput);
            $id = SubmissionRowExpander::columnId($groupId, $id);
        }
        foreach (['secret_input', 'file_upload'] as $flag) {
            if (array_key_exists($flag, $field) && ! is_bool($field[$flag])) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$', ViolationCode::Type);
            }
        }

        return new self(
            $id,
            $type,
            $sensitive,
            $type === 'password' || ($field['secret_input'] ?? false),
            in_array($type, ['files', 'signature'], true) || ($type === 'url' && ($field['file_upload'] ?? false)),
        );
    }

    public static function types(): array
    {
        // These legacy/UI-only kinds are not offered by the AI authoring catalog.
        return array_values(array_unique([
            ...array_map(FormFieldSchemas::typeForRef(...), FormFieldSchemas::PROPERTY_REFS),
            'radio', 'qrcode', 'password', 'toggle_switch', 'payment',
        ]));
    }
}
