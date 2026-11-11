<?php

use App\Rules\FormPropertiesRule;
use Tests\TestCase;

uses(TestCase::class);

function validateRememberedProperties(array $properties): \Illuminate\Validation\Validator
{
    return validator(['properties' => $properties], [
        'properties' => ['required', 'array', new FormPropertiesRule()],
    ]);
}

it('accepts explicit browser saving only on supported top-level fields', function (string $type) {
    $validator = validateRememberedProperties([[
        'id' => 'contact',
        'name' => 'Contact',
        'type' => $type,
        'remember_on_device' => true,
    ]]);

    expect($validator->passes())->toBeTrue()
        ->and($validator->validated()['properties'][0]['remember_on_device'])->toBeTrue();
})->with(['text', 'email', 'phone_number']);

it('accepts remembering a single choice, including lists that also take other answers', function (array $settings) {
    $validator = validateRememberedProperties([array_merge([
        'id' => 'reporter',
        'name' => 'Reported by',
        'type' => 'select',
        'select' => ['options' => [['id' => 'a', 'name' => 'Dana'], ['id' => 'b', 'name' => 'Yossi']]],
        'remember_on_device' => true,
    ], $settings)]);

    expect($validator->passes())->toBeTrue()
        ->and($validator->validated()['properties'][0]['remember_on_device'])->toBeTrue();
})->with([
    'dropdown' => [[]],
    'radio list' => [['without_dropdown' => true]],
    'other answer' => [['allow_other' => true]],
    'created options' => [['allow_creation' => true]],
]);

it('rejects remembering a multi-choice answer or a hidden single choice', function (array $settings) {
    $validator = validateRememberedProperties([array_merge([
        'id' => 'reporter',
        'name' => 'Reported by',
        'type' => 'select',
        'select' => ['options' => [['id' => 'a', 'name' => 'Dana']]],
        'remember_on_device' => true,
    ], $settings)]);

    expect($validator->passes())->toBeFalse()
        ->and($validator->errors()->has('properties.0.remember_on_device'))->toBeTrue();
})->with([
    'multi select' => [['type' => 'multi_select']],
    'hidden' => [['hidden' => true]],
    'disabled' => [['disabled' => true]],
    'pdf only' => [['pdf_display_mode' => 'pdf_only']],
]);

it('rejects browser saving on unsupported field types', function (string $type) {
    $validator = validateRememberedProperties([[
        'id' => 'field',
        'name' => 'Field',
        'type' => $type,
        'remember_on_device' => true,
    ]]);

    expect($validator->passes())->toBeFalse()
        ->and($validator->errors()->has('properties.0.remember_on_device'))->toBeTrue();
})->with(['number', 'url', 'date', 'checkbox', 'files', 'signature', 'rich_text', 'computed', 'multi_select', 'rating', 'scale', 'slider', 'matrix', 'barcode', 'payment', 'repeater', 'nf-text']);

it('rejects browser saving with incompatible field settings', function (array $settings) {
    $validator = validateRememberedProperties([array_merge([
        'id' => 'contact',
        'name' => 'Contact',
        'type' => 'text',
        'remember_on_device' => true,
    ], $settings)]);

    expect($validator->passes())->toBeFalse()
        ->and($validator->errors()->has('properties.0.remember_on_device'))->toBeTrue();
})->with([
    'multiline' => [['multi_lines' => true]],
    'secret' => [['secret_input' => true]],
    'uuid' => [['generates_uuid' => true]],
    'auto increment' => [['generates_auto_increment_id' => true]],
    'hidden' => [['hidden' => true]],
    'disabled' => [['disabled' => true]],
    'pdf only' => [['pdf_display_mode' => 'pdf_only']],
    'hidden email' => [['type' => 'email', 'hidden' => true]],
    'disabled phone' => [['type' => 'phone_number', 'disabled' => true]],
    'secret email' => [['type' => 'email', 'secret_input' => true]],
    'generated phone' => [['type' => 'phone_number', 'generates_uuid' => true]],
]);

it('requires a real boolean for browser saving', function (mixed $value) {
    $validator = validateRememberedProperties([[
        'id' => 'contact',
        'name' => 'Contact',
        'type' => 'text',
        'remember_on_device' => $value,
    ]]);

    expect($validator->passes())->toBeFalse()
        ->and($validator->errors()->has('properties.0.remember_on_device'))->toBeTrue();
})->with([
    'null' => [null],
    'string true' => ['true'],
    'string false' => ['false'],
    'integer true' => [1],
    'integer false' => [0],
    'string one' => ['1'],
    'empty string' => [''],
    'array' => [[]],
    'object' => [(object) ['enabled' => true]],
]);

it('preserves false and absent flags even on incompatible fields', function (array $settings) {
    $field = array_merge(['id' => 'field', 'name' => 'Field', 'type' => 'text'], $settings);
    $absent = validateRememberedProperties([$field]);
    expect($absent->passes())->toBeTrue()
        ->and($absent->validated()['properties'][0])->not->toHaveKey('remember_on_device');

    $disabled = validateRememberedProperties([array_merge($field, ['remember_on_device' => false])]);
    expect($disabled->passes())->toBeTrue()
        ->and($disabled->validated()['properties'][0]['remember_on_device'])->toBeFalse();
})->with([
    'number' => [['type' => 'number']],
    'signature' => [['type' => 'signature']],
    'layout block' => [['type' => 'nf-text']],
    'hidden' => [['hidden' => true]],
    'disabled' => [['disabled' => true]],
    'secret' => [['secret_input' => true]],
    'generated' => [['generates_uuid' => true]],
    'multiline' => [['multi_lines' => true]],
    'pdf only' => [['pdf_display_mode' => 'pdf_only']],
]);

it('rejects enabled or malformed browser saving on repeater children', function (mixed $value) {
    $validator = validateRememberedProperties([[
        'id' => 'participants',
        'name' => 'Participants',
        'type' => 'repeater',
        'repeater' => ['fields' => [[
            'id' => 'name',
            'name' => 'Name',
            'type' => 'text',
            'remember_on_device' => $value,
        ]]],
    ]]);

    expect($validator->passes())->toBeFalse()
        ->and($validator->errors()->has('properties.0.repeater.fields.0.remember_on_device'))->toBeTrue();
})->with([[true], ['false'], [null], [[]], [0]]);

it('accepts false or absent browser saving on repeater children', function (array $settings) {
    $validator = validateRememberedProperties([[
        'id' => 'participants',
        'name' => 'Participants',
        'type' => 'repeater',
        'repeater' => ['fields' => [array_merge([
            'id' => 'name',
            'name' => 'Name',
            'type' => 'text',
        ], $settings)]],
    ]]);

    expect($validator->passes())->toBeTrue();
})->with(['absent' => [[]], 'false' => [['remember_on_device' => false]]]);

it('localizes the browser-saving label and eligibility error', function (string $locale) {
    app()->setLocale($locale);
    $validator = validateRememberedProperties([[
        'id' => 'contact',
        'name' => 'Contact',
        'type' => 'text',
        'hidden' => true,
        'remember_on_device' => true,
    ]]);

    expect($validator->passes())->toBeFalse();
    expect($validator->errors()->first('properties.0.remember_on_device'))
        ->toContain('Contact')
        ->not->toContain('validation.');
    expect(trans('validation.form_property_labels.remember_on_device'))->not->toContain('validation.');
})->with(['he', 'en']);
