<?php

use App\Service\Mcp\Authoring\AuthoringLogicAssignment;
use App\Service\Mcp\Authoring\DraftAuthoringArguments;
use App\Service\Mcp\Schemas\AuthoringSchemas;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\DraftSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\OperationSchema;
use App\Service\Mcp\Schemas\SafeContractValidator;
use Tests\Helpers\McpDraftLogic;
use Tests\Helpers\McpDraftLogicVectors;
use Tests\Helpers\McpContractSources;
use Tests\Helpers\McpSafeFixtures;

beforeEach(function () {
    $this->logicContracts = new SafeContractValidator(McpSafeFixtures::registry());
    $this->logicInputs = new DraftAuthoringArguments($this->logicContracts);
});

it('keeps schema shape and explicitly stronger PHP semantics separately qualified', function (array $case) {
    $input = json_decode($case['input_json'], false, 32, JSON_THROW_ON_ERROR);
    foreach ([
        'expected_php_shape' => fn () => $this->logicContracts->inputShape('forms.logic.draft', $input),
        'expected_php_semantics' => fn () => $this->logicInputs->validate('forms.logic.draft', $input),
    ] as $expected => $validate) {
        if ($case[$expected]) {
            $result = $validate();
            expect(JsonValue::canonical($result))->toBe(JsonValue::canonical($input))
                ->and($result)->not->toBe($input);
        } else {
            expect($validate)->toThrow(ContractViolation::class);
        }
    }
})->with(array_map(static fn ($case) => [$case], McpDraftLogicVectors::all()));

it('retains the exact old required base, no new discriminator, and the unchanged v1 output schema', function () {
    $schema = McpSafeFixtures::registry()->get('forms.logic.draft');
    $old = DraftSchemas::clearLogic()->jsonSchema();
    $current = $schema->inputJsonSchema();
    expect($schema->version)->toBe(1)
        ->and($current['required'])->toBe($old['required'])
        ->and(array_keys(get_object_vars($current['properties'])))->toBe([...array_keys(get_object_vars($old['properties'])), 'logic'])
        ->and($current['additionalProperties'])->toBeFalse();
    foreach ($old['properties'] as $key => $value) {
        expect($current['properties']->{$key})->toEqual($value);
    }
    $saved = AuthoringSchemas::saved(McpContractSources::registry()->get('forms.settings.draft'));
    $legacy = new OperationSchema('forms.logic.draft', 1, DraftSchemas::clearLogic(), ['saved' => $saved, 'unchanged' => $saved], ['clear_logic'], true);
    expect(json_encode($schema->outputJsonSchema(), JsonValue::FLAGS))->toBe(json_encode($legacy->outputJsonSchema(), JsonValue::FLAGS));
});

it('derives typed predicate, route and set-value references before any definition lookup', function () {
    $input = McpDraftLogicVectors::input(McpDraftLogic::rule([
        'kind' => 'group', 'operator' => 'and', 'children' => [
            ['kind' => 'number', 'field_id' => 'amount', 'operator' => 'equals', 'value' => 1],
            ['kind' => 'option', 'field_id' => 'choice', 'operator' => 'equals', 'option_id' => 'one'],
        ],
    ], [
        ['kind' => 'skip-to-page', 'field_id' => 'page'],
        ['kind' => 'set-value', 'value' => ['kind' => 'field', 'field_id' => 'source']],
    ]));
    $input = $this->logicInputs->validate('forms.logic.draft', $input);
    expect(AuthoringLogicAssignment::references($input->logic))->toBe(['amount', 'choice', 'page', 'source'])
        ->and($this->logicInputs->references('forms.logic.draft', $input))->toBe(['name', 'amount', 'choice', 'page', 'source'])
        ->and($this->logicInputs->needsWholeForm('forms.logic.draft', $input))->toBeFalse();
});

it('requires exact field authority for every typed incoming reference at the safe boundary', function (string $kind) {
    $logic = match ($kind) {
        'condition' => McpDraftLogic::rule(),
        'page' => McpDraftLogic::rule(actions: [['kind' => 'skip-to-page', 'field_id' => 'amount']]),
        'source' => McpDraftLogic::rule(actions: [['kind' => 'set-value', 'value' => ['kind' => 'field', 'field_id' => 'amount']]]),
    };
    $input = McpDraftLogicVectors::input($logic);
    expect(fn () => $this->logicContracts->input('forms.logic.draft', $input, McpSafeFixtures::selection(['name'])))
        ->toThrow(ContractViolation::class);
})->with(['condition', 'page', 'source']);

it('distinguishes integer float negative zero empty text and absent logic in canonical requests', function () {
    $integer = McpDraftLogicVectors::input();
    $integer->logic->conditions->value = 0;
    $float = json_decode(JsonValue::canonical($integer), false, 32, JSON_THROW_ON_ERROR);
    $float->logic->conditions->value = 0.0;
    $negative = json_decode(JsonValue::canonical($integer), false, 32, JSON_THROW_ON_ERROR);
    $negative->logic->conditions->value = -0.0;
    $hashes = [];
    foreach ([$integer, $float, $negative] as $input) {
        $validated = $this->logicInputs->validate('forms.logic.draft', $input);
        $hashes[] = hash('sha256', JsonValue::canonical($validated));
    }
    expect(array_unique($hashes))->toHaveCount(3);
    $empty = McpDraftLogicVectors::input(McpDraftLogic::rule([
        'kind' => 'text', 'field_id' => 'name', 'operator' => 'equals', 'value' => '',
    ]));
    expect($this->logicInputs->validate('forms.logic.draft', $empty)->logic->conditions->value)->toBe('');
    $empty->logic->conditions->value = null;
    expect(fn () => $this->logicInputs->validate('forms.logic.draft', $empty))->toThrow(ContractViolation::class);
});
