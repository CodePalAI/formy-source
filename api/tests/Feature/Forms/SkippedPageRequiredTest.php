<?php

/**
 * A `skip-to-page` rule routes a respondent past whole pages. The questions on
 * those pages were never put, so enforcing `required` on them rejects a
 * submission over answers the respondent was never given a chance to give —
 * and cannot give, because `previousPage()` only walks pages actually visited,
 * so there is no way back to the page the error names.
 */
function skipPageProperties(?array $skipLogic = null): array
{
    return [
        [
            'id' => 'customer_type',
            'name' => 'סוג לקוח',
            'type' => 'select',
            'select' => ['options' => [['id' => 'business', 'name' => 'business'], ['id' => 'private', 'name' => 'private']]],
        ],
        [
            'id' => 'break_1',
            'name' => 'מעבר עמוד',
            'type' => 'nf-page-break',
            'logic' => $skipLogic,
        ],
        ['id' => 'company_number', 'name' => 'ח.פ.', 'type' => 'text', 'required' => true],
        ['id' => 'break_2', 'name' => 'מעבר עמוד', 'type' => 'nf-page-break'],
        ['id' => 'notes', 'name' => 'הערות', 'type' => 'text'],
    ];
}

function skipToLastPage(): array
{
    return [
        'conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [[
                'identifier' => 'customer_type',
                'value' => [
                    'operator' => 'equals',
                    'property_meta' => ['id' => 'customer_type', 'type' => 'select'],
                    'value' => 'private',
                ],
            ]],
        ],
        'actions' => ['skip-to-page'],
        'skipTo' => 'break_2',
    ];
}

beforeEach(function () {
    $user = $this->createUserOnTier('pro');
    $this->actingAsUser($user);
    $this->skipWorkspace = $this->createUserWorkspace($user);
});

function skipForm($test, ?array $logic)
{
    return $test->createForm($test->skipUser ?? auth()->user(), $test->skipWorkspace, [
        'properties' => skipPageProperties($logic),
    ]);
}

it('accepts a submission that was routed past a required question', function () {
    $form = skipForm($this, skipToLastPage());

    $this->postJson(route('forms.answer', $form->slug), [
        'customer_type' => 'private',
        'notes' => 'אין',
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();
});

it('still requires the question when the respondent walks through that page', function () {
    $form = skipForm($this, skipToLastPage());

    $this->postJson(route('forms.answer', $form->slug), [
        'customer_type' => 'business',
        'notes' => 'אין',
        'expected_form_revision' => $form->definition_revision,
    ])->assertStatus(422)->assertJsonValidationErrors(['company_number']);
});

it('still requires the question when the page break carries no skip at all', function () {
    $form = skipForm($this, null);

    $this->postJson(route('forms.answer', $form->slug), ['customer_type' => 'private', 'expected_form_revision' => $form->definition_revision])
        ->assertStatus(422)->assertJsonValidationErrors(['company_number']);
});

it('ignores a skip pointing at a break that no longer exists', function () {
    $logic = skipToLastPage();
    $logic['skipTo'] = 'break_deleted';
    $form = skipForm($this, $logic);

    $this->postJson(route('forms.answer', $form->slug), ['customer_type' => 'private', 'expected_form_revision' => $form->definition_revision])
        ->assertStatus(422)->assertJsonValidationErrors(['company_number']);
});

it('keeps the skipped question out of the stored submission', function () {
    $form = skipForm($this, skipToLastPage());

    $this->postJson(route('forms.answer', $form->slug), [
        'customer_type' => 'private',
        'notes' => 'אין',
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    expect($form->submissions()->first()->data['company_number'] ?? null)->toBeNull();
});
