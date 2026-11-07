<?php

use App\Models\Forms\Form;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;

/**
 * Every top-level key the generator can emit is POSTed straight to the form
 * store endpoint. A key the model is not mass-assignable is silently discarded,
 * so the setting the model was asked to choose quietly does nothing - the
 * failure mode is an invisible one, which is why it is worth a test.
 */
it('only generates form settings the Form model will actually accept', function () {
    $fillable = (new Form())->getFillable();
    $generated = array_keys(GenerateFormPrompt::buildJsonSchema()['properties']);

    $unsavable = array_diff($generated, $fillable, [
        // The blocks, handled by their own validators.
        'properties',
        // Deliberately not a form attribute: notification copy is stripped
        // client-side and provisioned separately, after the form has an id.
        'notifications',
        // Likewise not a form attribute: the decisions the generator made on
        // the author's behalf describe how the form was built, not what it is.
        // `buildCreateFormData()` strips them, and the review step reads them
        // from the completion.
        'clarifications',
        // The number the first response receives. The create pages hold it
        // for the first save, which sends it as `auto_increment_next` and
        // FormDefinitionOperations::create() turns it into the counter.
        'auto_increment_next',
    ]);

    expect($unsavable)->toBe([]);
});

it('still generates the settings that make a form more than a list of questions', function () {
    $generated = array_keys(GenerateFormPrompt::buildJsonSchema()['properties']);

    // A guard against the schema quietly shrinking back to a bare title and
    // field list, which is what "Build with AI" used to produce.
    expect($generated)->toContain('title', 'properties', 'submit_button_text', 'notifications');
    expect(count($generated))->toBeGreaterThan(20);
});
