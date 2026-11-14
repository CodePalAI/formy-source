<?php

use App\Http\Resources\FormResource;
use App\Models\Forms\Form;
use App\Service\Forms\FormDefinitionValidator;

/**
 * Seven published vehicle templates and ten stored forms have select options
 * that all carry the id "-", because their Hebrew names slugified to nothing.
 * Duplicate option ids became a validation error on 2026-09-21, so from the
 * next deploy every create-from-template and every edit of those forms was
 * refused with a 422 the author could not act on: ids are not visible in the
 * editor. The writer now separates the ids instead of refusing them.
 */
function duplicateOptionSelect(string $id, array $names, string $type = 'select'): array
{
    return [
        'id' => $id,
        'name' => "{$type} {$id}",
        'type' => $type,
        $type => ['options' => array_map(fn ($name) => ['id' => '-', 'name' => $name], $names)],
    ];
}

function storedSelectOptionIds(Form $form, string $fieldId): array
{
    $field = collect($form->fresh()->properties)->firstWhere('id', $fieldId);

    return array_column($field[$field['type']]['options'], 'id');
}

it('creates a form from a template whose options all share one id', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $base = (new FormResource($this->makeForm($user, $workspace, ['visibility' => 'draft'])))->toArray(request());

    $response = $this->postJson(route('open.forms.store'), array_merge($base, [
        'properties' => [
            duplicateOptionSelect('gearbox', ['אוטומטית', 'ידנית']),
            duplicateOptionSelect('payment', ['מזומן', 'העברה בנקאית', 'צ׳ק'], 'multi_select'),
        ],
    ]))->assertSuccessful();

    $form = Form::findOrFail($response->json('form.id'));
    expect(storedSelectOptionIds($form, 'gearbox'))->toBe(['-', 'ידנית'])
        ->and(storedSelectOptionIds($form, 'payment'))->toBe(['-', 'העברה בנקאית', 'צ׳ק']);
});

it('saves an edit to a form that was stored with duplicate option ids', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $form->forceFill(['properties' => [duplicateOptionSelect('gearbox', ['אוטומטית', 'ידנית'])]])->saveQuietly();

    $this->putJson(route('open.forms.update', $form->id), [
        ...formDefinitionWriteData($form->fresh()),
        'title' => 'Renamed',
    ])->assertSuccessful();

    expect($form->fresh()->title)->toBe('Renamed')
        ->and(storedSelectOptionIds($form, 'gearbox'))->toBe(['-', 'ידנית']);
});

it('keeps every option answerable by the name it is stored under', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public']);
    $form->forceFill(['properties' => [duplicateOptionSelect('gearbox', ['אוטומטית', 'ידנית'])]])->saveQuietly();
    $this->putJson(route('open.forms.update', $form->id), formDefinitionWriteData($form->fresh()))->assertSuccessful();

    $this->postJson(route('forms.answer', $form->fresh()->slug), $this->generateFormSubmissionData($form->fresh(), [
        'gearbox' => 'ידנית',
    ]))->assertSuccessful();
});

it('separates ids deterministically and never takes an id another option holds', function () {
    $validator = app(FormDefinitionValidator::class);
    $definition = ['properties' => [
        [
            'id' => 'colour',
            'name' => 'Colour',
            'type' => 'select',
            'select' => ['options' => [
                ['id' => 'x', 'name' => 'Red'],
                ['id' => 'x', 'name' => 'Blue'],
                ['id' => 'Green', 'name' => 'Teal'],
                ['id' => 'x', 'name' => 'Green'],
                ['id' => 'x', 'name' => 'Blue'],
                ['id' => 'x-2', 'name' => 'Olive'],
            ]],
        ],
    ]];

    $first = $validator->normalize($definition);
    $ids = array_column($first['properties'][0]['select']['options'], 'id');

    expect($ids)->toBe(['x', 'Blue', 'Green', 'x-3', 'x-4', 'x-2'])
        ->and(array_unique($ids))->toHaveCount(6)
        ->and($validator->normalize($definition))->toBe($first)
        ->and($validator->normalize($first))->toBe($first);
});

it('separates duplicate option ids inside a repeater', function () {
    $repeater = [
        'id' => 'vehicles',
        'name' => 'Vehicles',
        'type' => 'repeater',
        'repeater' => ['fields' => [duplicateOptionSelect('gearbox', ['אוטומטית', 'ידנית'])]],
    ];
    // The form already has the repeater, as when its owner edits it, so the plan gate lets it through.
    $validator = new FormDefinitionValidator((new Form())->forceFill(['properties' => [$repeater]]), null);

    $normalized = $validator->normalize(['properties' => [$repeater]]);

    $options = $normalized['properties'][0]['repeater']['fields'][0]['select']['options'];
    expect(array_column($options, 'id'))->toBe(['-', 'ידנית']);
});
