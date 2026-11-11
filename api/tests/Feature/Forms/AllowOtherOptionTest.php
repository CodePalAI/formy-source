<?php

use App\Models\Forms\FormSubmission;

/**
 * An "other" answer is stored as the text the respondent typed — a plain
 * string, indistinguishable from an answer that was on the list. That is the
 * whole design: validation, conditional logic, exports, Google Sheets and the
 * results table all read choice answers that way, and a bespoke shape here
 * would need handling in every one of them.
 *
 * The server therefore has exactly two jobs: let one unlisted answer through
 * when the field offers the row, and refuse it when it does not.
 */

/**
 * @param  array<string, mixed> $extra properties merged onto the choice fields
 */
function otherOptionForm(object $test, array $extra): array
{
    $user = $test->actingAsUser();
    $workspace = $test->createUserWorkspace($user);
    $form = $test->createForm($user, $workspace);

    $ids = [];

    $form->properties = collect($form->properties)->map(function ($property) use ($extra, &$ids) {
        if (in_array($property['type'], ['select', 'multi_select'])) {
            $ids[$property['type']] = $property['id'];

            return array_merge($property, $extra);
        }

        return $property;
    })->toArray();
    $form->update();

    return [$form, $ids];
}

it('accepts an answer typed into the other box', function () {
    [$form, $ids] = otherOptionForm($this, ['allow_other' => true]);

    $data = $this->generateFormSubmissionData($form, [
        $ids['select'] => 'קורס העשרה',
        $ids['multi_select'] => ['שיעור פרטי'],
    ]);

    $this->postJson(route('forms.answer', $form->slug), $data)
        ->assertSuccessful()
        ->assertJson(['type' => 'success']);

    // Stored as the wording itself, with no marker of where it came from.
    expect(FormSubmission::latest('id')->first()->data[$ids['select']])->toBe('קורס העשרה');
});

it('still refuses an unlisted answer when the field does not offer the box', function () {
    [$form, $ids] = otherOptionForm($this, ['allow_other' => false]);

    $data = $this->generateFormSubmissionData($form, [$ids['select'] => 'קורס העשרה']);

    $this->postJson(route('forms.answer', $form->slug), $data)
        ->assertStatus(422)
        ->assertJsonValidationErrors([$ids['select']]);
});

it('lets an other answer sit alongside options that were on the list', function () {
    [$form, $ids] = otherOptionForm($this, ['allow_other' => true]);

    $listed = collect($form->properties)
        ->firstWhere('id', $ids['multi_select'])['multi_select']['options'][0]['name'];

    $data = $this->generateFormSubmissionData($form, [
        $ids['multi_select'] => [$listed, 'קורס העשרה'],
    ]);

    $this->postJson(route('forms.answer', $form->slug), $data)->assertSuccessful();

    expect(FormSubmission::latest('id')->first()->data[$ids['multi_select']])
        ->toBe([$listed, 'קורס העשרה']);
});

it('refuses a multi-select carrying more unlisted answers than the box can produce', function () {
    [$form, $ids] = otherOptionForm($this, ['allow_other' => true]);

    // The row offers exactly one free-text answer. The per-element rule has to
    // accept an unlisted string, so nothing but a rule over the whole array can
    // tell one typed answer from a field stuffed with invented ones.
    $data = $this->generateFormSubmissionData($form, [
        $ids['multi_select'] => ['קורס העשרה', 'עוד משהו'],
    ]);

    $this->postJson(route('forms.answer', $form->slug), $data)
        ->assertStatus(422)
        ->assertJsonValidationErrors([$ids['multi_select']]);
});

it('leaves allow_creation working as it always did', function () {
    [$form, $ids] = otherOptionForm($this, ['allow_creation' => true]);

    $data = $this->generateFormSubmissionData($form, [
        $ids['multi_select'] => ['אחת', 'שתיים', 'שלוש'],
    ]);

    // Creation adds options to the list itself, so several unlisted answers are
    // exactly what it is for — the array-level limit must not reach it.
    $this->postJson(route('forms.answer', $form->slug), $data)->assertSuccessful();
});

it('keeps a required field unanswerable by the row alone', function () {
    [$form, $ids] = otherOptionForm($this, ['allow_other' => true, 'required' => true]);

    $data = $this->generateFormSubmissionData($form, [$ids['select'] => null]);

    // The client stores nothing until the box has text in it, so an empty
    // "other" has to read as an unanswered required field rather than as a
    // choice that happens to be blank.
    $this->postJson(route('forms.answer', $form->slug), $data)
        ->assertStatus(422)
        ->assertJsonValidationErrors([$ids['select']]);
});

it('scans the other box for a card number, like every other free-text answer', function () {
    [$form, $ids] = otherOptionForm($this, ['allow_other' => true]);

    // Choice fields are skipped by the card scan on the grounds that their
    // answers come off a list. Opening a box in one invalidates exactly that
    // reasoning, and an answer here is stored, emailed, exported and backed up
    // like any other.
    $data = $this->generateFormSubmissionData($form, [$ids['select'] => '4111 1111 1111 1111']);

    $this->postJson(route('forms.answer', $form->slug), $data)
        ->assertStatus(422)
        ->assertJsonValidationErrors([$ids['select']]);
});

it('scans every answer of a multi-select, not just the first', function () {
    [$form, $ids] = otherOptionForm($this, ['allow_other' => true]);

    $listed = collect($form->properties)
        ->firstWhere('id', $ids['multi_select'])['multi_select']['options'][0]['name'];

    // The rule used to give up on anything that was not a scalar, which left
    // the whole of a multi-select unscanned.
    $data = $this->generateFormSubmissionData($form, [
        $ids['multi_select'] => [$listed, '4111111111111111'],
    ]);

    $this->postJson(route('forms.answer', $form->slug), $data)
        ->assertStatus(422)
        ->assertJsonValidationErrors([$ids['multi_select']]);
});

it('scans a field that lets respondents add options too', function () {
    [$form, $ids] = otherOptionForm($this, ['allow_creation' => true]);

    $data = $this->generateFormSubmissionData($form, [$ids['select'] => '4111111111111111']);

    $this->postJson(route('forms.answer', $form->slug), $data)
        ->assertStatus(422)
        ->assertJsonValidationErrors([$ids['select']]);
});

it('refuses an answer far longer than anything a choice list would offer', function () {
    [$form, $ids] = otherOptionForm($this, ['allow_other' => true]);

    $data = $this->generateFormSubmissionData($form, [$ids['select'] => str_repeat('א', 1001)]);

    $this->postJson(route('forms.answer', $form->slug), $data)
        ->assertStatus(422)
        ->assertJsonValidationErrors([$ids['select']]);
});

it('still caps unlisted answers on a field that carries both open-answer flags', function () {
    [$form, $ids] = otherOptionForm($this, ['allow_other' => true, 'allow_creation' => true]);

    // The two are meant to be exclusive and the save path now coerces them
    // apart, but a form written before that — or straight into the database —
    // can still hold both. Reading that as "creation wins" turned a conflicting
    // pair of settings into an uncapped write of arbitrary strings.
    $data = $this->generateFormSubmissionData($form, [
        $ids['multi_select'] => ['אחת', 'שתיים', 'שלוש'],
    ]);

    $this->postJson(route('forms.answer', $form->slug), $data)
        ->assertStatus(422)
        ->assertJsonValidationErrors([$ids['multi_select']]);
});

it('coerces the conflicting pair apart when the form is saved', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $properties = $form->properties;
    $properties[0] = array_merge($properties[0], [
        'type' => 'select',
        'allow_other' => true,
        'allow_creation' => true,
        'select' => ['options' => [['id' => 'one', 'name' => 'one']]],
    ]);

    // The save is not refused: an author who did not create this conflict must
    // not be blocked from an edit they made somewhere else on the form.
    $this->putJson(route('open.forms.update', $form), array_merge(formDefinitionWriteData($form), [
        'properties' => $properties,
    ]))->assertSuccessful();

    expect($form->fresh()->properties[0]['allow_creation'])->toBeFalse()
        ->and($form->fresh()->properties[0]['allow_other'])->toBeTrue();
});
