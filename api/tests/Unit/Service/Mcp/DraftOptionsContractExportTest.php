<?php

use App\Service\Mcp\Schemas\AuthoringSchemas;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\SafeContractValidator;
use Tests\Helpers\McpContractSources;
use Tests\Helpers\McpDraftOptions;
use Tests\Helpers\McpSafeFixtures;

it('exports unchanged select update contracts with separate shape and synthetic field-binding outcomes', function () {
    $registry = McpSafeFixtures::registry();
    $validator = new SafeContractValidator($registry);
    $operation = $registry->get('forms.fields.draft');
    $schemas = [
        'input' => $operation->inputJsonSchema(),
        'output' => $operation->outputJsonSchema(),
        'preview' => AuthoringSchemas::preview('forms.fields.draft', McpContractSources::registry()->get('forms.settings.draft'))->jsonSchema(),
    ];
    $shapeCases = $bindingCases = [];
    foreach (McpDraftOptions::vectors() as $case) {
        $input = json_decode($case['input_json'], false, 32, JSON_THROW_ON_ERROR);
        $selection = McpSafeFixtures::selection($case['selection_ids'], mayAdd: $case['may_add_fields']);
        foreach ([
            'shape' => fn () => $validator->inputShape('forms.fields.draft', $input),
            'binding' => fn () => $validator->input('forms.fields.draft', $input, $selection),
        ] as $layer => $validate) {
            try {
                $validate();
                $case['observed_php_'.$layer] = true;
            } catch (ContractViolation) {
                $case['observed_php_'.$layer] = false;
            }
            expect($case['observed_php_'.$layer])->toBe($case['expected_php_'.$layer]);
        }
        if ($case['layer'] === 'schema') {
            $shapeCases[] = $case;
        } else {
            $bindingCases[] = $case;
        }
    }
    $hashes = [];
    foreach ($schemas as $name => $schema) {
        $bytes = json_encode($schema, JsonValue::FLAGS);
        $hashes[$name] = ['bytes' => strlen($bytes), 'sha256' => hash('sha256', $bytes)];
    }
    $artifact = [
        'operation' => 'forms.fields.draft', 'version' => 1, 'php_version' => PHP_VERSION,
        'independent_parity' => 'not_executed_here',
        'schemas' => $schemas, 'schema_hashes' => $hashes,
        'schema_keyword_vectors' => $shapeCases, 'field_binding_vectors' => $bindingCases,
        'notes' => [
            'Input, output and preview schemas are emitted unchanged; output and preview contracts have not been revised.',
            'Option ID uniqueness across different labels and actual select target binding are stronger PHP semantics.',
            'Synthetic field selections are not evidence of live authorization, native validation or real persistence.',
            'Native nonblank labels, original/current grants, approval, CAS and aggregate payload budgets need the real domain tests.',
            'Only add the existing required operation selector when validating the actual SDK wrapper.',
        ],
    ];
    expect($shapeCases)->not->toBeEmpty()->and($bindingCases)->not->toBeEmpty();
    if (($path = getenv('MCP_OPTIONS_CONTRACT_ARTIFACT')) !== false && $path !== '') {
        $bytes = json_encode($artifact, JsonValue::FLAGS | JSON_PRETTY_PRINT)."\n";
        expect(file_put_contents($path, $bytes, LOCK_EX))->toBe(strlen($bytes));
    }
});
