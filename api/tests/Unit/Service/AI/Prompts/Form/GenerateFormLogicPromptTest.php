<?php

use App\Rules\PropertyValidators\LogicPropertyValidator;
use App\Service\AI\Prompts\Form\FormBlueprintSanitizer;
use App\Service\AI\Prompts\Form\GenerateFormLogicPrompt;

function logicBlocks(): array
{
    return [
        ['ref' => 'plan', 'type' => 'select', 'name' => 'Plan', 'select' => ['options' => [['name' => 'Free'], ['name' => 'Pro']]]],
        ['ref' => 'seats', 'type' => 'number', 'name' => 'Seats'],
        ['ref' => 'intro', 'type' => 'nf-text', 'name' => 'Intro'],
    ];
}

function logicSchema(array $blocks): array
{
    return GenerateFormLogicPrompt::buildSchema($blocks);
}

it('limits controllable refs to blocks and testable refs to answerable ones', function () {
    $schema = logicSchema(logicBlocks());
    $item = $schema['properties']['rules']['items']['properties'];

    // A layout block can be shown or hidden, but holds no answer to test.
    expect($item['ref']['enum'])->toBe(['plan', 'seats', 'intro'])
        ->and($item['conditions']['properties']['children']['items']['properties']['value']['properties']['property_meta']['properties']['id']['enum'])
        ->toBe(['plan', 'seats']);
});

it('offers only the real actions a generated rule can carry', function () {
    $schema = logicSchema(logicBlocks());
    $enum = $schema['properties']['rules']['items']['properties']['actions']['items']['enum'];

    // Skipping needs a page and a target, setting a value needs a formula:
    // the logic stage supplies neither, so neither is offered.
    expect($enum)->toBe(GenerateFormLogicPrompt::generatedActions())
        ->and($enum)->not->toContain('skip-to-page')
        ->and($enum)->not->toContain('set-value')
        ->and(array_diff($enum, LogicPropertyValidator::ACTIONS_VALUES))->toBe([]);
});

it('produces a strict-mode compliant logic schema', function () {
    $errors = [];

    $walk = function (array $node, string $path) use (&$walk, &$errors) {
        if (($node['type'] ?? null) === 'object') {
            if (($node['additionalProperties'] ?? null) !== false) {
                $errors[] = "{$path}: additionalProperties must be false";
            }
            $missing = array_diff(array_keys($node['properties'] ?? []), $node['required'] ?? []);
            if ($missing !== []) {
                $errors[] = "{$path}: optional keys are not allowed -> " . implode(',', $missing);
            }
        }
        foreach ($node as $key => $value) {
            if (is_array($value)) {
                $walk($value, "{$path}/{$key}");
            }
        }
    };

    $walk(logicSchema(logicBlocks()), '#');

    expect($errors)->toBe([]);
});

it('skips the round trip when there is nothing to branch on', function () {
    // One question cannot be conditional on anything, and layout blocks hold
    // no answer to branch on - calling the model would be a wasted round trip.
    expect(GenerateFormLogicPrompt::isApplicableTo([
        ['ref' => 'name', 'type' => 'text', 'name' => 'Name'],
    ]))->toBeFalse();

    expect(GenerateFormLogicPrompt::isApplicableTo([
        ['ref' => 'a', 'type' => 'nf-text', 'name' => 'A'],
        ['ref' => 'b', 'type' => 'nf-divider', 'name' => 'B'],
    ]))->toBeFalse();

    expect(GenerateFormLogicPrompt::isApplicableTo(logicBlocks()))->toBeTrue();
});

it('lists each type with the operators that type actually supports', function () {
    $reference = GenerateFormLogicPrompt::describeOperators(logicBlocks());

    expect($reference)->toContain('number: ')
        ->and($reference)->toContain('select: ')
        // `contains` belongs to multi_select, not select - advertising it here
        // would produce rules the sanitizer silently drops.
        ->and($reference)->not->toContain('nf-text');

    $selectLine = collect(explode("\n", $reference))->first(fn ($l) => str_starts_with($l, '- select:'));

    expect($selectLine)->toContain('equals')
        ->and($selectLine)->not->toContain('contains');
});

it('shows the model each choice block real option labels', function () {
    $summary = GenerateFormLogicPrompt::describeBlocks(logicBlocks());

    expect($summary)->toContain('options: Free | Pro')
        ->and($summary)->toContain('ref: plan');
});

it('reads the same operator table the sanitizer validates against', function () {
    expect(GenerateFormLogicPrompt::comparatorsFor('files'))
        ->toBe(array_keys(FormBlueprintSanitizer::conditionMapping()['files']['comparators']));
});
