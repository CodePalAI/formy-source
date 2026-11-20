<?php

use App\Service\Forms\FormSubmissionFormatter;

/**
 * "Hours only" date fields (`time_only`) carry a bare 24h `HH:mm` string —
 * no date is ever involved, so both validation and rendering must stay on the
 * clock.
 */
it('accepts an hours-only value and rejects anything carrying a date', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'meeting_time',
                'name' => 'Meeting time',
                'type' => 'date',
                'time_only' => true,
                'time_format' => '24',
                'required' => true,
            ],
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), ['meeting_time' => '14:30', 'expected_form_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJson(['type' => 'success']);

    $this->postJson(route('forms.answer', $form->slug), ['meeting_time' => '2026-08-02', 'expected_form_revision' => $form->definition_revision])
        ->assertStatus(422)
        ->assertJsonValidationErrors('meeting_time');

    $this->postJson(route('forms.answer', $form->slug), ['meeting_time' => '2026-08-02T14:30:00+03:00', 'expected_form_revision' => $form->definition_revision])
        ->assertStatus(422)
        ->assertJsonValidationErrors('meeting_time');

    $this->postJson(route('forms.answer', $form->slug), ['meeting_time' => '25:00', 'expected_form_revision' => $form->definition_revision])
        ->assertStatus(422)
        ->assertJsonValidationErrors('meeting_time');
});

it('formats an hours-only submission without inventing a date', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'meeting_time',
                'name' => 'Meeting time',
                'type' => 'date',
                'time_only' => true,
                'time_format' => '24',
            ],
        ],
    ]);

    $formatted = (new FormSubmissionFormatter($form, ['meeting_time' => '14:30']))
        ->outputStringsOnly()
        ->getFieldsWithValue();

    expect($formatted[0]['value'])->toBe('14:30');

    $form->properties = [
        [
            'id' => 'meeting_time',
            'name' => 'Meeting time',
            'type' => 'date',
            'time_only' => true,
            'time_format' => '12',
        ],
    ];

    $formattedTwelveHour = (new FormSubmissionFormatter($form, ['meeting_time' => '14:30']))
        ->outputStringsOnly()
        ->getFieldsWithValue();

    expect($formattedTwelveHour[0]['value'])->toContain('02:30');
    expect($formattedTwelveHour[0]['value'])->not->toContain('2026');
});
