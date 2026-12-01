<?php

use App\Models\Forms\FormSubmission;
use App\Service\Forms\PastAnswerSuggestions;

/**
 * Offering what previous respondents typed, without ever writing it into the
 * form.
 *
 * The property worth protecting is the one that makes this safe to switch on:
 * the form on disk stays exactly what its author built. Two submissions landing
 * together cannot clobber each other, an author with the editor open cannot
 * wipe the additions by saving, and turning the toggle off restores the
 * original list precisely — because it never left.
 */
function suggestionForm(object $test, array $fieldOverrides = ['allow_other' => true, 'suggest_past_answers' => true]): array
{
    $user = $test->actingAsUser();
    $workspace = $test->createUserWorkspace($user);
    $form = $test->createForm($user, $workspace);

    $fieldId = collect($form->properties)->firstWhere('type', 'select')['id'];

    $form->properties = collect($form->properties)->map(function ($property) use ($fieldId, $fieldOverrides) {
        if ($property['id'] === $fieldId) {
            $property['select']['options'] = [['id' => 'a', 'name' => 'קורס']];

            return array_merge($property, $fieldOverrides);
        }

        return $property;
    })->all();
    $form->update();

    return [$form, $fieldId, $user];
}

/**
 * A value has to be given by several respondents before it is offered to
 * anyone, so a test that wants one suggestion submits it that many times.
 */
function submitAnswers(object $form, string $fieldId, array $values, int $times = 3): void
{
    foreach ($values as $value) {
        for ($i = 0; $i < $times; $i++) {
            $form->submissions()->create([
                'status' => FormSubmission::STATUS_COMPLETED,
                'data' => [$fieldId => $value],
            ]);
        }
    }
}

it('offers an answer a previous respondent typed', function () {
    [$form, $fieldId] = suggestionForm($this);
    submitAnswers($form, $fieldId, ['קורס העשרה']);

    expect(PastAnswerSuggestions::for($form->fresh())[$fieldId])->toBe(['קורס העשרה']);
});

it('never writes the suggestion into the form', function () {
    [$form, $fieldId] = suggestionForm($this);
    submitAnswers($form, $fieldId, ['קורס העשרה']);

    PastAnswerSuggestions::mergeInto($form->fresh());

    // The whole design. An author saving the form cannot wipe additions that
    // were never there, and turning the toggle off restores the original list.
    $stored = collect($form->fresh()->properties)->firstWhere('id', $fieldId);
    expect($stored['select']['options'])->toBe([['id' => 'a', 'name' => 'קורס']]);
});

it('merges suggestions into the options a respondent is offered', function () {
    [$form, $fieldId] = suggestionForm($this);
    submitAnswers($form, $fieldId, ['קורס העשרה']);

    $merged = collect(PastAnswerSuggestions::mergeInto($form->fresh()))->firstWhere('id', $fieldId);

    expect($merged['select']['options'])->toHaveCount(2)
        ->and($merged['select']['options'][1]['name'])->toBe('קורס העשרה')
        ->and($merged['select']['options'][1]['from_past_answers'])->toBeTrue();
});

it('does nothing for a field that did not ask for it', function () {
    [$form, $fieldId] = suggestionForm($this, ['allow_other' => true]);
    submitAnswers($form, $fieldId, ['קורס העשרה']);

    expect(PastAnswerSuggestions::for($form->fresh()))->toBe([]);
});

it('does nothing for a field where nobody can type in the first place', function () {
    // Suggesting is only meaningful where a respondent can produce an unlisted
    // answer, so the toggle alone must not quietly enable it.
    [$form, $fieldId] = suggestionForm($this, ['suggest_past_answers' => true]);
    submitAnswers($form, $fieldId, ['קורס העשרה']);

    expect(PastAnswerSuggestions::for($form->fresh()))->toBe([]);
});

it('does not offer back an answer the author already listed', function () {
    [$form, $fieldId] = suggestionForm($this);
    submitAnswers($form, $fieldId, ['קורס']);

    expect(PastAnswerSuggestions::for($form->fresh()))->toBe([]);
});

it('offers the most-given answers first', function () {
    [$form, $fieldId] = suggestionForm($this);
    submitAnswers($form, $fieldId, ['נדיר'], times: 3);
    submitAnswers($form, $fieldId, ['שכיח'], times: 9);

    expect(PastAnswerSuggestions::for($form->fresh())[$fieldId])->toBe(['שכיח', 'נדיר']);
});

it('never publishes an answer only one respondent gave', function () {
    [$form, $fieldId] = suggestionForm($this);
    submitAnswers($form, $fieldId, ['אבא בבית חולים'], times: 1);

    // The length cap is not a privacy control — a name, a phone number and a
    // family's private sentence all fit inside it. Offering an answer the
    // moment one person types it publishes that person's words to every
    // visitor afterwards.
    expect(PastAnswerSuggestions::for($form->fresh()))->toBe([]);
});

it('offers nothing on a field whose options are conditional', function () {
    [$form, $fieldId] = suggestionForm($this);

    $form->properties = collect($form->properties)->map(function ($property) use ($fieldId) {
        if ($property['id'] === $fieldId) {
            $property['select']['options'][0]['conditions'] = [
                'operatorIdentifier' => 'and',
                'children' => [[
                    'identifier' => 'x',
                    'value' => ['operator' => 'equals', 'property_meta' => ['id' => 'x', 'type' => 'select'], 'value' => 'y'],
                ]],
            ];
        }

        return $property;
    })->all();
    $form->update();

    submitAnswers($form, $fieldId, ['קורס העשרה']);

    // Those options are segmented on purpose. A derived answer carries no
    // conditions, so suggesting one would hand every respondent an answer the
    // author deliberately withheld — and the allowlist those conditions build
    // would then reject the submission.
    expect(PastAnswerSuggestions::for($form->fresh()))->toBe([]);
});

it('folds together answers that differ only in case or padding', function () {
    [$form, $fieldId] = suggestionForm($this);
    submitAnswers($form, $fieldId, ['Extra', 'extra ', ' EXTRA']);

    expect(PastAnswerSuggestions::for($form->fresh())[$fieldId])->toHaveCount(1);
});

it('keeps a refused answer out of the form, and out of the public payload', function () {
    [$form, $fieldId] = suggestionForm($this);
    submitAnswers($form, $fieldId, ['שגיאת כתיב']);

    $this->postJson(route('open.forms.past-answer-suggestions.dismiss', $form), [
        'field_id' => $fieldId,
        'value' => 'שגיאת כתיב',
    ])->assertSuccessful();

    // Recording the refusal on the field would have left the very words an
    // author removed for being too personal readable by every respondent, and
    // would have rewritten the whole properties array to do it.
    expect(json_encode($form->fresh()->properties))->not->toContain('שגיאת כתיב');

    $this->postJson('/logout');
    $public = $this->getJson(route('forms.show', $form->slug))->assertSuccessful();
    expect(json_encode($public->json()))->not->toContain('שגיאת כתיב');
});

it('refuses a sentence somebody wrote in the box', function () {
    [$form, $fieldId] = suggestionForm($this);
    submitAnswers($form, $fieldId, [str_repeat('א', 61)]);

    // A fine answer and a terrible option.
    expect(PastAnswerSuggestions::for($form->fresh()))->toBe([]);
});

it('ignores partial submissions', function () {
    [$form, $fieldId] = suggestionForm($this);

    $form->submissions()->create([
        'status' => FormSubmission::STATUS_PARTIAL,
        'data' => [$fieldId => 'חצי תשובה'],
    ]);

    expect(PastAnswerSuggestions::for($form->fresh()))->toBe([]);
});

it('reads a multi-select answer as the several answers it is', function () {
    [$form, $fieldId, $user] = suggestionForm($this);

    $multiId = collect($form->properties)->firstWhere('type', 'multi_select')['id'];
    $form->properties = collect($form->properties)->map(function ($property) use ($multiId) {
        if ($property['id'] === $multiId) {
            $property['multi_select']['options'] = [['id' => 'a', 'name' => 'קורס']];
            $property['allow_other'] = true;
            $property['suggest_past_answers'] = true;
        }

        return $property;
    })->all();
    $form->update();

    submitAnswers($form, $multiId, [['קורס', 'חוג ריקוד']]);

    expect(PastAnswerSuggestions::for($form->fresh())[$multiId])->toBe(['חוג ריקוד']);
});

it('stops offering an answer the author dismissed', function () {
    [$form, $fieldId] = suggestionForm($this);
    submitAnswers($form, $fieldId, ['שגיאת כתיב']);

    $this->postJson(route('open.forms.past-answer-suggestions.dismiss', $form), [
        'field_id' => $fieldId,
        'value' => 'שגיאת כתיב',
    ])->assertSuccessful()
        ->assertJsonPath('suggestions', [])
        // The count comes back with the list, because a refusal is not stored
        // on the form: without it the editor cannot know one was made, and the
        // way back disappears on the next reload.
        ->assertJsonPath('dismissed_counts.' . $fieldId, 1);

    expect(PastAnswerSuggestions::for($form->fresh()))->toBe([]);
});

it('gives a dismissed answer back when the author changes their mind', function () {
    [$form, $fieldId] = suggestionForm($this);
    submitAnswers($form, $fieldId, ['שגיאת כתיב']);

    $this->postJson(route('open.forms.past-answer-suggestions.dismiss', $form), [
        'field_id' => $fieldId,
        'value' => 'שגיאת כתיב',
    ])->assertSuccessful();

    $this->postJson(route('open.forms.past-answer-suggestions.restore', $form), [
        'field_id' => $fieldId,
        'value' => 'שגיאת כתיב',
    ])->assertSuccessful();

    expect(PastAnswerSuggestions::for($form->fresh())[$fieldId])->toBe(['שגיאת כתיב']);
});

it('restores every dismissal at once, so nobody dismisses their way into a corner', function () {
    [$form, $fieldId] = suggestionForm($this);
    submitAnswers($form, $fieldId, ['אחת', 'שתיים']);

    foreach (['אחת', 'שתיים'] as $value) {
        $this->postJson(route('open.forms.past-answer-suggestions.dismiss', $form), [
            'field_id' => $fieldId,
            'value' => $value,
        ])->assertSuccessful();
    }

    $this->postJson(route('open.forms.past-answer-suggestions.restore', $form), [
        'field_id' => $fieldId,
    ])->assertSuccessful();

    expect(PastAnswerSuggestions::for($form->fresh())[$fieldId])->toHaveCount(2);
});

it('lets nobody but the form owner see or change what it offers', function () {
    [$form, $fieldId] = suggestionForm($this);
    submitAnswers($form, $fieldId, ['קורס העשרה']);

    // A second login on the same client keeps the first session, so the
    // stranger is acted as directly rather than through the login helper.
    $this->actingAs($this->createUser());

    $this->getJson(route('open.forms.past-answer-suggestions.index', $form))->assertForbidden();
    $this->postJson(route('open.forms.past-answer-suggestions.dismiss', $form), [
        'field_id' => $fieldId,
        'value' => 'קורס העשרה',
    ])->assertForbidden();
});

it('serves the suggestions on the public form', function () {
    [$form, $fieldId] = suggestionForm($this);
    submitAnswers($form, $fieldId, ['קורס העשרה']);

    $response = $this->getJson(route('forms.show', $form->slug))->assertSuccessful();

    $property = collect($response->json('properties'))->firstWhere('id', $fieldId);

    expect(collect($property['select']['options'])->pluck('name')->all())
        ->toBe(['קורס', 'קורס העשרה']);
});

it('accepts a submission that picks the answers it suggested', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $fieldId = collect($form->properties)->firstWhere('type', 'multi_select')['id'];

    $form->properties = collect($form->properties)->map(function ($property) use ($fieldId) {
        if ($property['id'] === $fieldId) {
            $property['multi_select']['options'] = [['id' => 'a', 'name' => 'קורס']];
            $property['allow_other'] = true;
            $property['suggest_past_answers'] = true;
        }

        return $property;
    })->all();
    $form->update();

    submitAnswers($form, $fieldId, ['חוג ריקוד']);
    submitAnswers($form, $fieldId, ['שיעור פרטי']);

    $data = $this->generateFormSubmissionData($form, [
        $fieldId => ['חוג ריקוד', 'שיעור פרטי'],
    ]);

    // Both were drawn from past answers and offered by this very form. An
    // allowlist built from the stored options alone counts them as two invented
    // values and rejects the field the respondent only clicked checkboxes on.
    $this->postJson(route('forms.answer', $form->slug), $data)->assertSuccessful();
});

it('offers an answer that is nothing but digits', function () {
    [$form, $fieldId] = suggestionForm($this);
    submitAnswers($form, $fieldId, ['2024']);

    // A PHP array key coerces this to an int on the way through the counter,
    // and the author's editor then cannot dismiss what it is handed.
    expect(PastAnswerSuggestions::for($form->fresh())[$fieldId])->toBe(['2024']);

    $this->postJson(route('open.forms.past-answer-suggestions.dismiss', $form), [
        'field_id' => $fieldId,
        'value' => 2024,
    ])->assertSuccessful();

    expect(PastAnswerSuggestions::for($form->fresh()))->toBe([]);
});

it('leaves the stored form untouched after serving a public request', function () {
    [$form, $fieldId] = suggestionForm($this);
    submitAnswers($form, $fieldId, ['קורס העשרה']);

    $before = $form->fresh()->properties;

    $this->postJson('/logout');
    $this->getJson(route('forms.show', $form->slug))->assertSuccessful();

    // The merge assigns onto a live model, so the invariant lives in the
    // caller: asserting it on the pure function alone would pass by
    // construction.
    expect($form->fresh()->properties)->toBe($before);
});

it('withdraws a refused answer from the field it was refused on, and no other', function () {
    [$form, $fieldId] = suggestionForm($this);

    // A second field collecting the same word, which is ordinary: two questions
    // on one form can both ask for something institution-shaped.
    $secondId = collect($form->properties)->firstWhere('type', 'multi_select')['id'];

    $form->properties = collect($form->properties)->map(function ($property) use ($secondId) {
        if ($property['id'] === $secondId) {
            $property['multi_select']['options'] = [['id' => 'a', 'name' => 'קורס']];
            $property['allow_other'] = true;
            $property['suggest_past_answers'] = true;
        }

        return $property;
    })->all();
    $form->update();

    submitAnswers($form, $fieldId, ['מרכז החינוך']);
    submitAnswers($form, $secondId, ['מרכז החינוך']);

    $this->postJson(route('open.forms.past-answer-suggestions.dismiss', $form), [
        'field_id' => $fieldId,
        'value' => 'מרכז החינוך',
    ])->assertSuccessful();

    $suggestions = PastAnswerSuggestions::for($form->fresh());

    expect($suggestions)->not->toHaveKey($fieldId)
        // Read as one flat set, this vanished here too — and could not be
        // brought back, because this field's restore only deletes rows bearing
        // its own id.
        ->and($suggestions[$secondId])->toBe(['מרכז החינוך']);
});

it('counts a submission once however many times it repeats a value', function () {
    [$form, $fieldId] = suggestionForm($this);

    $multiId = collect($form->properties)->firstWhere('type', 'multi_select')['id'];
    $form->properties = collect($form->properties)->map(function ($property) use ($multiId) {
        if ($property['id'] === $multiId) {
            $property['multi_select']['options'] = [['id' => 'a', 'name' => 'קורס']];
            // Creation deliberately accepts several unlisted values at once,
            // which is exactly what makes this reachable in one request.
            $property['allow_creation'] = true;
            $property['suggest_past_answers'] = true;
        }

        return $property;
    })->all();
    $form->update();

    $form->submissions()->create([
        'status' => FormSubmission::STATUS_COMPLETED,
        'data' => [$multiId => ['טקסט מוזרק', 'טקסט מוזרק', 'טקסט מוזרק']],
    ]);

    // Counting occurrences let one request reach the threshold by itself, and
    // publish text of the sender's choosing to every later respondent and into
    // the author's editor.
    expect(PastAnswerSuggestions::for($form->fresh()))->not->toHaveKey($multiId);
});

it('still counts a value once per submission when several submissions repeat it', function () {
    [$form, $fieldId] = suggestionForm($this);

    foreach (range(1, 3) as $ignored) {
        $form->submissions()->create([
            'status' => FormSubmission::STATUS_COMPLETED,
            'data' => [$fieldId => 'קורס העשרה'],
        ]);
    }

    expect(PastAnswerSuggestions::for($form->fresh())[$fieldId])->toBe(['קורס העשרה']);
});

it('does not inject suggestions into a list that shows pictures only', function () {
    // The editor keeps `allow_other` stored while a picture list hides the
    // text, because the row is suppressed at render time and clearing the flag
    // would lose the author's setting for good. Reading the flag alone put
    // derived options into a picture grid, where each one renders as a blank
    // tile with no image and no way for the author to give it one.
    [$form, $fieldId] = suggestionForm($this, [
        'allow_other' => true,
        'suggest_past_answers' => true,
        'option_display_mode' => 'image_only',
    ]);

    submitAnswers($form, $fieldId, ['גן ילדים']);

    expect(App\Service\Forms\PastAnswerSuggestions::for($form->fresh()))->toBe([]);
});

it('still offers the same value on an ordinary text list', function () {
    [$form, $fieldId] = suggestionForm($this);

    submitAnswers($form, $fieldId, ['גן ילדים']);

    expect(App\Service\Forms\PastAnswerSuggestions::for($form->fresh()))
        ->toHaveKey($fieldId);
});
