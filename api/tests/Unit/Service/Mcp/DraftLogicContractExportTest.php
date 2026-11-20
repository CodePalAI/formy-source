<?php

use App\Service\Mcp\Authoring\AuthoringLogicAssignment;
use App\Service\Mcp\Authoring\DraftAuthoringArguments;
use App\Service\Mcp\Schemas\AuthoringSchemas;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\DraftSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\SafeContractValidator;
use Tests\Helpers\McpContractSources;
use Tests\Helpers\McpDraftLogicVectors;
use Tests\Helpers\McpSafeFixtures;
use Tests\TestCase;

uses(TestCase::class);

it('qualifies native binding vectors without claiming JSON Schema can authorize real definitions', function (array $case) {
    $input = json_decode($case['input_json'], false, 32, JSON_THROW_ON_ERROR);
    $inputs = new DraftAuthoringArguments(new SafeContractValidator(McpSafeFixtures::registry()));
    $input = $inputs->validate('forms.logic.draft', $input);
    $compile = fn () => AuthoringLogicAssignment::compile($input->logic, array_column($case['fields'], null, 'id'), $case['target_id']);
    if ($case['expected_php_native']) {
        expect($compile())->toHaveKeys(['conditions', 'actions']);
    } else {
        try {
            $compile();
            $this->fail('Native binding must reject the synthetic incompatible definition.');
        } catch (ContractViolation $exception) {
            expect($exception->errorCode->value)->toBe($case['expected_php_native_error']);
        }
    }
})->with(array_map(static fn ($case) => [$case], McpDraftLogicVectors::native()));

it('exports unchanged emitted schemas and actual PHP outcomes for independent parent parity', function () {
    $registry = McpSafeFixtures::registry();
    $contracts = new SafeContractValidator($registry);
    $inputs = new DraftAuthoringArguments($contracts);
    $operation = $registry->get('forms.logic.draft');
    $schemas = [
        'input' => $operation->inputJsonSchema(),
        'output' => $operation->outputJsonSchema(),
        'preview' => AuthoringSchemas::preview('forms.logic.draft', McpContractSources::registry()->get('forms.settings.draft'))->jsonSchema(),
    ];
    $shapeCases = $strongerCases = [];
    foreach (McpDraftLogicVectors::all() as $case) {
        $input = json_decode($case['input_json'], false, 32, JSON_THROW_ON_ERROR);
        foreach ([
            'shape' => fn () => $contracts->inputShape('forms.logic.draft', $input),
            'semantics' => fn () => $inputs->validate('forms.logic.draft', $input),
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
            $strongerCases[] = $case;
        }
    }
    $nativeCases = [];
    foreach (McpDraftLogicVectors::native() as $case) {
        $input = json_decode($case['input_json'], false, 32, JSON_THROW_ON_ERROR);
        $input = $inputs->validate('forms.logic.draft', $input);
        try {
            $case['observed_native_definition'] = AuthoringLogicAssignment::compile(
                $input->logic,
                array_column($case['fields'], null, 'id'),
                $case['target_id'],
            );
            $case['observed_php_native'] = true;
            $case['observed_php_native_error'] = null;
        } catch (ContractViolation $exception) {
            $case['observed_php_native'] = false;
            $case['observed_php_native_error'] = $exception->errorCode->value;
        }
        expect($case['observed_php_native'])->toBe($case['expected_php_native'])
            ->and($case['observed_php_native_error'])->toBe($case['expected_php_native_error']);
        $nativeCases[] = $case;
    }
    $hashes = [];
    foreach ($schemas as $name => $schema) {
        $bytes = json_encode($schema, JsonValue::FLAGS);
        $hashes[$name] = ['bytes' => strlen($bytes), 'sha256' => hash('sha256', $bytes)];
    }
    $artifact = [
        'operation' => 'forms.logic.draft', 'version' => 1, 'php_version' => PHP_VERSION,
        'independent_parity' => 'pending_parent_installed_validator',
        'encoding' => 'JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_PRESERVE_ZERO_FRACTION',
        'schemas' => $schemas, 'schema_hashes' => $hashes,
        'limits' => [
            'group_levels' => DraftSchemas::LOGIC_GROUP_DEPTH, 'condition_nodes' => DraftSchemas::LOGIC_NODES,
            'children' => DraftSchemas::LOGIC_CHILDREN, 'actions' => DraftSchemas::LOGIC_ACTIONS,
            'text_characters' => DraftSchemas::LOGIC_TEXT, 'text_utf8_bytes' => 4 * DraftSchemas::LOGIC_TEXT,
            'logic_encoded_bytes' => DraftSchemas::LOGIC_BYTES, 'logic_json_nodes' => 1024,
            'whole_request_bytes' => 65536, 'preview_lines' => 100, 'preview_line_characters' => 500,
        ],
        'schema_keyword_vectors' => $shapeCases,
        'stronger_php_vectors' => $strongerCases,
        'native_binding_vectors' => $nativeCases,
        'notes' => [
            'Schemas are emitted unchanged. Use input_json to retain raw integral-float tokens for PHP.',
            'JSON Schema integer accepts integral JSON numbers; the existing PHP algebra additionally requires is_int.',
            'Node and encoded-byte budgets, action consistency, reference safety and real native definitions require additional PHP checks.',
            'Synthetic native-binding vectors are compiler evidence, not real authorization, provider bootstrap or independent parity evidence.',
        ],
    ];
    expect($shapeCases)->not->toBeEmpty()->and($strongerCases)->not->toBeEmpty()->and($nativeCases)->toHaveCount(16);
    if (($path = getenv('MCP_LOGIC_CONTRACT_ARTIFACT')) !== false && $path !== '') {
        $bytes = json_encode($artifact, JsonValue::FLAGS | JSON_PRETTY_PRINT)."\n";
        expect(file_put_contents($path, $bytes, LOCK_EX))->toBe(strlen($bytes));
    }
});
