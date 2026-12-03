<?php

use App\Service\Mcp\Authoring\DraftAuthoringArguments;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Mcp\Schemas\ViolationCode;
use Tests\Helpers\McpDraftOptions;
use Tests\Helpers\McpSafeFixtures;

it('accepts exact select option replacement bounds using the current field selection', function (int $count) {
    $input = McpDraftOptions::input([McpDraftOptions::update(McpDraftOptions::options($count))]);
    $validator = new SafeContractValidator(McpSafeFixtures::registry());

    expect($validator->input('forms.fields.draft', $input, McpSafeFixtures::selection(['choice'])))->toEqual($input);
})->with([1, 100]);

it('keeps schema keywords distinct from exact option identity and target binding', function (array $case) {
    $input = json_decode($case['input_json'], false, 32, JSON_THROW_ON_ERROR);
    $validator = new SafeContractValidator(McpSafeFixtures::registry());
    $shape = fn () => $validator->inputShape('forms.fields.draft', $input);
    $bound = fn () => $validator->input('forms.fields.draft', $input, McpSafeFixtures::selection(
        $case['selection_ids'],
        mayAdd: $case['may_add_fields'],
    ));
    foreach (['shape' => $shape, 'binding' => $bound] as $layer => $validate) {
        if ($case['expected_php_'.$layer]) {
            expect($validate())->toEqual($input);
        } else {
            expect($validate)->toThrow(ContractViolation::class);
        }
    }
})->with(array_map(static fn ($case) => [$case], McpDraftOptions::vectors()));

it('reuses the exact select-add option algebra without changing the required update keys', function () {
    $schema = McpSafeFixtures::registry()->get('forms.fields.draft')->input;
    $commands = $schema->properties['changes']->items->cases;
    $added = $commands['add']->properties['field']->cases['select']->properties['options'];
    $patch = $commands['update']->properties['patch'];

    expect($patch->properties['options'])->toBe($added)
        ->and($patch->required)->toBe([])
        ->and($commands['update']->required)->toBe(['kind', 'field_id', 'patch']);
});

it('rejects a duplicate option identity precisely even when its new label differs', function (bool $added) {
    $options = [['id' => 'one', 'name' => 'One'], ['id' => 'one', 'name' => 'Other']];
    $input = McpDraftOptions::input([$added ? [
        'kind' => 'add', 'field' => ['id' => 'added', 'type' => 'select', 'name' => 'Added', 'options' => $options],
        'before_field_id' => null,
    ] : McpDraftOptions::update($options)]);
    try {
        (new SafeContractValidator(McpSafeFixtures::registry()))->input(
            'forms.fields.draft',
            $input,
            McpSafeFixtures::selection(['choice'], mayAdd: true),
        );
        $this->fail('Distinct labels cannot make a duplicate option identity valid.');
    } catch (ContractViolation $exception) {
        expect($exception->errorCode)->toBe(ErrorCode::InvalidInput)
            ->and($exception->issues)->toHaveCount(1)
            ->and($exception->issues[0]->path)->toBe('$.changes[0].'.($added ? 'field' : 'patch').'.options')
            ->and($exception->issues[0]->code)->toBe(ViolationCode::Duplicate);
    }
})->with([false, true]);

it('maps options into one ordinary native update and leaves omitted attributes absent', function () {
    $inputs = new DraftAuthoringArguments(new SafeContractValidator(McpSafeFixtures::registry()));
    $options = McpDraftOptions::options();
    $input = $inputs->validate('forms.fields.draft', McpDraftOptions::input([McpDraftOptions::update($options)]));

    expect($inputs->batch('forms.fields.draft', $input))->toBe(['operations' => [[
        'action' => 'update', 'id' => 'choice', 'block' => ['select' => ['options' => $options]],
    ]]]);
});
