<?php

use App\Models\Forms\Form;
use App\Service\AI\Prompts\Form\FormFieldSchemas;
use App\Service\AI\Prompts\Form\GenerateFormFieldsPrompt;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use App\Service\AI\Prompts\Form\PresentationRules;

/**
 * Resolve the block types a schema will actually accept, by mapping each
 * `$ref` in the top-level `anyOf` back to the `type` enum it pins.
 */
function acceptedTypes(array $schema): array
{
    $anyOf = $schema['properties']['properties']['items']['anyOf']
        ?? $schema['properties']['core']['items']['anyOf']
        ?? [];

    $types = array_map(
        fn (array $entry): ?string => FormFieldSchemas::typeForRef(
            substr($entry['$ref'], strlen('#/definitions/'))
        ),
        $anyOf
    );

    sort($types);

    return $types;
}

function allowedTypesFor(string $mode): array
{
    $types = PresentationRules::buildContext(['presentation_style' => $mode])['allowedFieldTypes'];
    sort($types);

    return $types;
}

/**
 * The prompt prose and the JSON schema are two descriptions of the same
 * capability, and they used to be maintained by hand. They drifted: the field
 * generator offered matrix, rating, scale, slider, signature and barcode in
 * text while its anyOf silently refused them, so the model was told to use
 * types it could not emit. Both now derive from FormFieldSchemas.
 */
it('accepts exactly the block types it advertises, in every presentation mode', function (string $mode) {
    $allowed = allowedTypesFor($mode);

    // The field generator narrows the list further, so check it against what it
    // really ships rather than the shared starting point.
    $fieldTypes = GenerateFormFieldsPrompt::allowedFieldTypes(['presentation_style' => $mode]);
    sort($fieldTypes);

    expect(acceptedTypes(GenerateFormFieldsPrompt::buildJsonSchema($fieldTypes)))->toBe($fieldTypes)
        ->and(acceptedTypes(GenerateFormPrompt::buildJsonSchema($allowed)))->toBe($allowed);
})->with([PresentationRules::MODE_CLASSIC, PresentationRules::MODE_FOCUSED]);

it('describes every type it advertises rather than echoing a bare identifier', function (string $mode) {
    $allowed = array_unique(array_merge(
        allowedTypesFor($mode),
        GenerateFormFieldsPrompt::allowedFieldTypes(['presentation_style' => $mode])
    ));
    $described = FormFieldSchemas::describeTypes($allowed);

    foreach ($allowed as $type) {
        // A type with no entry in the description map falls through to just
        // "- <type>", which tells the model nothing about how to configure it.
        expect($described)->toContain("- {$type}: ");
    }
})->with([PresentationRules::MODE_CLASSIC, PresentationRules::MODE_FOCUSED]);

it('narrows the schema for focused mode instead of offering every type', function () {
    $focused = allowedTypesFor(PresentationRules::MODE_FOCUSED);
    $classic = allowedTypesFor(PresentationRules::MODE_CLASSIC);

    expect(count($focused))->toBeLessThan(count($classic))
        ->and(acceptedTypes(GenerateFormFieldsPrompt::buildJsonSchema($focused)))
        ->not->toContain('nf-page-break');
});

it('defaults to the full set of known block types when no mode filter is given', function () {
    expect(acceptedTypes(GenerateFormFieldsPrompt::buildJsonSchema()))
        ->toHaveCount(count(FormFieldSchemas::PROPERTY_REFS));
});

/**
 * The form-level settings the generator may emit are enums on the Form model.
 * Restating them in the schema means a future value added to the model is
 * silently unavailable to AI, and a value removed from it becomes unsavable.
 */
it('offers exactly the form setting values the Form model accepts', function () {
    $settings = GenerateFormPrompt::buildJsonSchema()['properties'];

    expect($settings['theme']['enum'])->toBe(Form::THEMES)
        ->and($settings['width']['enum'])->toBe(Form::WIDTHS)
        ->and($settings['size']['enum'])->toBe(Form::SIZES)
        ->and($settings['border_radius']['enum'])->toBe(Form::BORDER_RADIUS)
        ->and($settings['dark_mode']['enum'])->toBe(Form::DARK_MODE_VALUES)
        ->and($settings['success_template']['enum'])->toBe(Form::SUCCESS_TEMPLATES);
});

it('offers the field generator every type the mode allows, computed included', function (string $mode) {
    $params = ['presentation_style' => $mode];
    $fieldTypes = GenerateFormFieldsPrompt::allowedFieldTypes($params);

    // Computed used to be withheld here: the field generator saw the existing
    // form as prose only, so a formula it wrote could never resolve. The editor
    // now sends each block's id and the prompt builds the same ref map the form
    // chat uses, so the type is offered on every AI surface that can add a
    // field — a capability gap between them is a gap the user feels.
    expect(allowedTypesFor($mode))->toContain('computed')
        ->and($fieldTypes)->toContain('computed')
        ->and(collect($fieldTypes)->sort()->values()->all())->toBe(allowedTypesFor($mode));

    // The prose and the schema must agree about what is on offer.
    $sorted = $fieldTypes;
    sort($sorted);
    expect(acceptedTypes(GenerateFormFieldsPrompt::buildJsonSchema($fieldTypes)))->toBe($sorted);

    foreach ($fieldTypes as $type) {
        expect(FormFieldSchemas::describeTypes($fieldTypes))->toContain("- {$type}: ");
    }
})->with([PresentationRules::MODE_CLASSIC, PresentationRules::MODE_FOCUSED]);

/**
 * The barcode decoder list is the one place the schema described a platform
 * capability in prose instead of pinning it.
 *
 * `decoders` was a free-form string array documenting only two of the seven
 * symbologies the field editor offers. Two things fell out of that: an
 * invented decoder was accepted everywhere and produced a scanner that matched
 * nothing, and the QR reader — which the block picker lists as its own block —
 * was reachable only if the model happened to guess `qr_reader`.
 */
it('pins barcode decoders to the list the field editor offers', function () {
    // Mirrors `barcodeDecodersOptions` in FieldOptions.vue. Duplicated on
    // purpose: this test is the thing that fails when the two drift apart.
    $editorOptions = [
        'qr_reader',
        'ean_reader',
        'ean_8_reader',
        'upc_reader',
        'upc_e_reader',
        'code_128_reader',
        'code_39_reader',
    ];

    expect(FormFieldSchemas::BARCODE_DECODERS)->toBe($editorOptions);

    $decoders = FormFieldSchemas::FIELD_TYPE_DEFINITIONS['barcodeProperty']['properties']['decoders'];

    expect($decoders['items']['enum'])->toBe($editorOptions)
        // Named explicitly, so "add a QR scanner" does not rely on a guess.
        ->and($decoders['description'])->toContain('qr_reader');
});
