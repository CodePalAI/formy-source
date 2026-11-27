<?php

/**
 * Value bounds on a `number` field.
 *
 * The client renders this field as `type="text"` — a number field has to accept
 * a lone `-` and a decimal separator while it is being typed — so `min`/`max`
 * attributes there are decorative, and a posted payload never passes through
 * them at all. These assertions stand for the only place the bounds are real.
 */
function numberBoundsForm($test, array $numberProperty): array
{
    $user = $test->actingAsUser();
    $workspace = $test->createUserWorkspace($user);
    $form = $test->createForm($user, $workspace, [
        'properties' => [
            array_merge([
                'id' => 'amount',
                'name' => 'Amount',
                'type' => 'number',
                'hidden' => false,
                'required' => false,
            ], $numberProperty),
        ],
    ]);

    return [$user, $form];
}

it('rejects a number below the authored minimum', function () {
    [, $form] = numberBoundsForm($this, ['min_value' => 10]);

    $this->postJson(route('forms.answer', $form->slug), ['amount' => 4, 'expected_form_revision' => $form->definition_revision])
        ->assertStatus(422)
        ->assertJsonValidationErrors(['amount']);
});

it('rejects a number above the authored maximum', function () {
    [, $form] = numberBoundsForm($this, ['max_value' => 100]);

    $this->postJson(route('forms.answer', $form->slug), ['amount' => 101, 'expected_form_revision' => $form->definition_revision])
        ->assertStatus(422)
        ->assertJsonValidationErrors(['amount']);
});

it('accepts a number sitting exactly on either bound', function () {
    [, $form] = numberBoundsForm($this, ['min_value' => 10, 'max_value' => 100]);

    $this->postJson(route('forms.answer', $form->slug), ['amount' => 10, 'expected_form_revision' => $form->definition_revision])
        ->assertSuccessful();

    $this->postJson(route('forms.answer', $form->slug), ['amount' => 100, 'expected_form_revision' => $form->definition_revision])
        ->assertSuccessful();
});

it('leaves a number unbounded when the author set no limits', function () {
    [, $form] = numberBoundsForm($this, []);

    $this->postJson(route('forms.answer', $form->slug), ['amount' => -99999, 'expected_form_revision' => $form->definition_revision])
        ->assertSuccessful();
});

it('ignores a bound that is not a number', function () {
    // An empty box stores `null`, and a half-typed one can store `"-"`. Neither
    // is a limit, and feeding either to Laravel's `min:` rule would throw
    // rather than validate.
    [, $form] = numberBoundsForm($this, ['min_value' => '', 'max_value' => null]);

    $this->postJson(route('forms.answer', $form->slug), ['amount' => 7, 'expected_form_revision' => $form->definition_revision])
        ->assertSuccessful();
});

it('enforces numeric bounds produced by the AI editor on actual submissions', function () {
    $edit = (new \App\Service\AI\FormChat\FormChatEditor())->apply([
        ['id' => 'amount', 'type' => 'number', 'name' => 'Days'],
    ], [[
        'action' => 'update', 'ref' => 'b1', 'changed_keys' => ['min_value', 'max_value'],
        'block' => ['type' => 'number', 'min_value' => 0, 'max_value' => 31],
    ]]);
    [, $form] = numberBoundsForm($this, $edit['properties'][0]);

    foreach ([-1, 32] as $value) {
        $this->postJson(route('forms.answer', $form->slug), ['amount' => $value, 'expected_form_revision' => $form->definition_revision])
            ->assertUnprocessable()->assertJsonValidationErrors(['amount']);
    }
    foreach ([0, 31] as $value) {
        $this->postJson(route('forms.answer', $form->slug), ['amount' => $value, 'expected_form_revision' => $form->definition_revision])->assertSuccessful();
    }
});
