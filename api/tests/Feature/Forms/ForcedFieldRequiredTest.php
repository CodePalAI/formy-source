<?php

/**
 * A field a `set-value` rule fills in is locked in the browser. If the rule
 * also had to satisfy `required`, a rule that copies from a question the
 * respondent left blank would produce a field that is empty, cannot be typed
 * into, and refuses the submission — with no fix available anywhere on the
 * page. The `pdf_only` branch in `AnswerFormRequest` guards the same shape.
 *
 * The guard has to stay narrow: dropping `required` is owed only to a field a
 * rule is actually filling in right now, not to every field that mentions one.
 */
function forcedRequiredProperties(): array
{
    return [
        ['id' => 'contact_email', 'name' => 'אימייל ליצירת קשר', 'type' => 'email'],
        [
            'id' => 'needs_invoice',
            'name' => 'צריך חשבונית',
            'type' => 'select',
            'select' => ['options' => [['id' => 'yes', 'name' => 'yes'], ['id' => 'no', 'name' => 'no']]],
        ],
        [
            'id' => 'billing_email',
            'name' => 'אימייל לחשבונית',
            'type' => 'email',
            'required' => true,
            'logic' => [
                'conditions' => [
                    'operatorIdentifier' => 'and',
                    'children' => [[
                        'identifier' => 'needs_invoice',
                        'value' => [
                            'operator' => 'equals',
                            'property_meta' => ['id' => 'needs_invoice', 'type' => 'select'],
                            'value' => 'yes',
                        ],
                    ]],
                ],
                'actions' => ['set-value'],
                'setValue' => ['source' => 'field', 'fieldId' => 'contact_email'],
            ],
        ],
    ];
}

beforeEach(function () {
    $user = $this->createUserOnTier('pro');
    $this->actingAsUser($user);
    $workspace = $this->createUserWorkspace($user);
    $this->forcedForm = $this->createForm($user, $workspace, ['properties' => forcedRequiredProperties()]);
});

it('accepts the submission when the rule has nothing to copy into a required field', function () {
    $this->postJson(route('forms.answer', $this->forcedForm->slug), [
        'needs_invoice' => 'yes',
        'contact_email' => null,
        'expected_form_revision' => $this->forcedForm->definition_revision,
    ])->assertSuccessful();

    expect($this->forcedForm->submissions()->first()->data['billing_email'] ?? null)->toBeNull();
});

it('still stores what the rule copies when the source was answered', function () {
    $this->postJson(route('forms.answer', $this->forcedForm->slug), [
        'needs_invoice' => 'yes',
        'contact_email' => 'dana@example.com',
        'billing_email' => 'someone-else@example.com',
        'expected_form_revision' => $this->forcedForm->definition_revision,
    ])->assertSuccessful();

    expect($this->forcedForm->submissions()->first()->data['billing_email'])->toBe('dana@example.com');
});

it('keeps requiring the field while the rule is switched off by its condition', function () {
    $this->postJson(route('forms.answer', $this->forcedForm->slug), [
        'needs_invoice' => 'no',
        'contact_email' => 'dana@example.com',
        'expected_form_revision' => $this->forcedForm->definition_revision,
    ])->assertStatus(422)->assertJsonValidationErrors(['billing_email']);
});

it('keeps requiring a field no rule is filling in', function () {
    $properties = forcedRequiredProperties();
    unset($properties[2]['logic']);
    $this->forcedForm->update(['properties' => $properties]);

    $this->postJson(route('forms.answer', $this->forcedForm->slug), [
        'needs_invoice' => 'yes',
        'contact_email' => 'dana@example.com',
        'expected_form_revision' => $this->forcedForm->definition_revision,
    ])->assertStatus(422)->assertJsonValidationErrors(['billing_email']);
});
