<?php

use App\Services\Evidence\Capture\FormDefinitionObject;
use App\Services\Evidence\Core\EvidenceSchema;

it('I-2 builds schema-valid form definition with decimal string numbers', function (): void {
    $form = new \App\Models\Forms\Form([
        'title' => 'Numbers',
        'language' => 'he',
        'layout_rtl' => true,
        'properties' => [[
            'id' => 'number',
            'name' => 'Number',
            'type' => 'number',
            'hidden' => false,
            'required' => false,
            'default_value' => 100.0,
            'precision' => 3.14,
        ]],
    ]);
    $form->id = 123;

    $object = app(FormDefinitionObject::class)->build($form);

    $property = $object['definition']['properties'][0]->toArray();

    expect(EvidenceSchema::validate($object))->toBe('formy.evidence.form-definition/v1')
        ->and($property['precision'])->toBe('3.14');
});
