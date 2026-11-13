<?php

/**
 * Hidden fields never reach the browser, so the server is the only place that
 * can fill them. The editor stores "prefill with today" as `prefill_today`
 * with a null `prefill` (there is no literal value to keep), which upstream's
 * ordering treated as "no prefill at all".
 */
it('fills a hidden date field configured to prefill today', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'name', 'name' => 'Name', 'type' => 'text', 'hidden' => false, 'required' => true],
            [
                'id' => 'signed_on',
                'name' => 'Signed on',
                'type' => 'date',
                'hidden' => true,
                'required' => false,
                'prefill' => null,
                'prefill_today' => true,
            ],
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), [
        'name' => 'Test', 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $submission = $form->submissions()->latest('id')->first();
    expect($submission->data['signed_on'] ?? null)->toBe(now()->format('Y-m-d'));
});

it('includes the time when the hidden date field asks for one', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'name', 'name' => 'Name', 'type' => 'text', 'hidden' => false, 'required' => true],
            [
                'id' => 'signed_at',
                'name' => 'Signed at',
                'type' => 'date',
                'hidden' => true,
                'required' => false,
                'prefill' => null,
                'prefill_today' => true,
                'with_time' => true,
            ],
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), [
        'name' => 'Test', 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $submission = $form->submissions()->latest('id')->first();
    expect($submission->data['signed_at'] ?? null)->toStartWith(now()->format('Y-m-d'));
});

it('prefills an hours-only field with the current time', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'name', 'name' => 'Name', 'type' => 'text', 'hidden' => false, 'required' => true],
            [
                'id' => 'hour',
                'name' => 'Hour',
                'type' => 'date',
                'hidden' => true,
                'required' => false,
                'prefill' => null,
                'prefill_today' => true,
                'time_only' => true,
            ],
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), [
        'name' => 'Test', 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    // "Hours only" keeps the toggle, but it means "prefill with now": a bare
    // `H:i`, with no date smuggled in.
    $submission = $form->submissions()->latest('id')->first();
    expect($submission->data['hour'] ?? null)->toBe(now()->format('H:i'));
});

it('does not overwrite a value the submission already carries', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'name', 'name' => 'Name', 'type' => 'text', 'hidden' => false, 'required' => true],
            [
                'id' => 'signed_on',
                'name' => 'Signed on',
                'type' => 'date',
                'hidden' => true,
                'required' => false,
                'prefill' => null,
                'prefill_today' => true,
            ],
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), [
        'name' => 'Test',
        'signed_on' => '2020-01-02',
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $submission = $form->submissions()->latest('id')->first();
    expect($submission->data['signed_on'] ?? null)->toBe('2020-01-02');
});

/**
 * The editor now allows "prefill with today" together with "no past dates".
 * The client stamps today at local midnight with its own UTC offset, which is
 * *behind* the server's UTC day boundary for zones east of UTC — the
 * combination has to stay submittable.
 */
it('accepts a locally-stamped today when past dates are disabled', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'visit_on',
                'name' => 'Visit on',
                'type' => 'date',
                'hidden' => false,
                'required' => true,
                'prefill' => null,
                'prefill_today' => true,
                'disable_past_dates' => true,
            ],
        ],
    ]);

    $localToday = now()->setTimezone('Asia/Jerusalem')->startOfDay()->toIso8601String();

    $this->postJson(route('forms.answer', $form->slug), [
        'visit_on' => $localToday, 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();
});
