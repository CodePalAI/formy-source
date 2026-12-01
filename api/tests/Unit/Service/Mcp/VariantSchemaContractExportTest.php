<?php

use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\SchemaValidator;
use Tests\Helpers\McpVariantSchemas;

it('emits raw variant schemas and unchanged PHP outcomes for independent exact compaction parity', function () {
    $artifact = [
        'version' => 1,
        'php_version' => PHP_VERSION,
        'independent_parity' => 'pending_parent_installed_validator',
        'cases' => [],
        'notes' => [
            'Every schema is emitted directly from ValueSchema without keyword or value rewriting.',
            'input_json preserves scalar token spelling; PHP additionally distinguishes integral floats from integer tokens.',
            'Existing nullable-case and nullable-discriminator differences are labelled, not changed by this representation-only component.',
            'The conservative nullable fallback retains every original oneOf branch, including overlapping null cases.',
        ],
    ];
    foreach (McpVariantSchemas::corpus() as $name => $case) {
        $vectors = [];
        foreach ($case['vectors'] as $vector) {
            $value = json_decode($vector['input_json'], false, 32, JSON_THROW_ON_ERROR);
            try {
                $validated = (new SchemaValidator())->validate($case['schema'], $value);
                $vector['observed_php'] = true;
                $vector['observed_output_json'] = json_encode($validated, JsonValue::FLAGS);
                $vector['observed_error'] = null;
                expect($vector['observed_output_json'])->toBe($vector['input_json']);
            } catch (ContractViolation $exception) {
                $vector['observed_php'] = false;
                $vector['observed_output_json'] = null;
                $vector['observed_error'] = [
                    'code' => $exception->errorCode->value,
                    'issues' => array_map(fn ($issue) => ['path' => $issue->path, 'code' => $issue->code->value], $exception->issues),
                ];
            }
            expect($vector['observed_php'])->toBe($vector['expected_php']);
            $vectors[] = $vector;
        }
        $schema = $case['schema']->jsonSchema();
        $bytes = json_encode($schema, JsonValue::FLAGS);
        $artifact['cases'][$name] = [
            'schema' => $schema, 'schema_bytes' => strlen($bytes), 'schema_sha256' => hash('sha256', $bytes),
            'vectors' => $vectors,
        ];
    }
    if (($path = getenv('MCP_VARIANT_CONTRACT_ARTIFACT')) !== false && $path !== '') {
        $bytes = json_encode($artifact, JsonValue::FLAGS | JSON_PRETTY_PRINT)."\n";
        expect(file_put_contents($path, $bytes, LOCK_EX))->toBe(strlen($bytes));
    }
});
