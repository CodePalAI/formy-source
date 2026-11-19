<?php

use App\Models\Forms\FormSubmission;
use App\Service\Forms\SubmissionAttribution;

it('captures allowlisted campaign parameters on submission', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $formData = $this->generateFormSubmissionData($form, [
        'tracking_parameters' => [
            'utm_source' => 'newsletter',
            'utm_campaign' => 'קמפיין-קיץ',
            'gclid' => 'abc123',
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();

    $submission = FormSubmission::where('form_id', $form->id)->latest()->first();

    expect($submission->meta['attribution'])->toBe([
        'utm_source' => 'newsletter',
        'utm_campaign' => 'קמפיין-קיץ',
        'gclid' => 'abc123',
    ]);
});

it('ignores parameters outside the closed allowlist without failing the submission', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $formData = $this->generateFormSubmissionData($form, [
        'tracking_parameters' => [
            'utm_evil' => 'x',
            'utm_source' => 'newsletter',
        ],
    ]);

    // Attribution is telemetry. A stale or malformed campaign parameter must
    // never cost the respondent their answers.
    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();

    $submission = FormSubmission::where('form_id', $form->id)->latest()->first();

    expect($submission->meta['attribution'])->toBe(['utm_source' => 'newsletter']);
});

it('accepts an over-long campaign value by dropping it, not by rejecting', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $formData = $this->generateFormSubmissionData($form, [
        'tracking_parameters' => [
            'gclid' => str_repeat('x', SubmissionAttribution::MAX_VALUE_LENGTH + 1),
            'utm_source' => 'newsletter',
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();

    $submission = FormSubmission::where('form_id', $form->id)->latest()->first();

    expect($submission->meta['attribution'])->toBe(['utm_source' => 'newsletter']);
});

it('does not store the tracking parameters as form answers', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $formData = $this->generateFormSubmissionData($form, [
        'tracking_parameters' => ['utm_source' => 'newsletter'],
    ]);

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();

    $submission = FormSubmission::where('form_id', $form->id)->latest()->first();

    expect($submission->data)->not->toHaveKey('tracking_parameters');
});

it('keeps first-touch attribution when a submission is edited', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['editable_submissions' => true]);

    $formData = $this->generateFormSubmissionData($form, [
        'tracking_parameters' => ['utm_source' => 'newsletter'],
    ]);

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();

    $reviewed = $form->submissions()->first();
    $submissionHash = $reviewed->public_id;
    expect($submissionHash)->not->toBeNull();

    $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form, [
        'submission_hash' => $submissionHash,
        'expected_submission_revision' => $reviewed->submission_revision,
        'tracking_parameters' => ['utm_source' => 'overwritten'],
    ]) + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();

    // The edit must update the same row, not create a second one — otherwise
    // this asserts nothing about first-touch.
    expect($form->submissions()->count())->toBe(1);
    expect($form->submissions()->first()->meta['attribution']['utm_source'])->toBe('newsletter');
});

it('backfills attribution when the SDK handshake lands after the first partial save', function () {
    // Embedded forms merge the host page's campaign in on the SDK handshake,
    // which can arrive after the first partial save has already been written.
    // Gating purely on "is this row new" would discard that campaign forever.
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['enable_partial_submissions' => true]);

    $partial = $this->generateFormSubmissionData($form);
    $partial['is_partial'] = true;
    $response = $this->postJson(route('forms.answer', $form->slug), $partial + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();

    expect($form->submissions()->first()->meta['attribution'] ?? null)->toBeNull();

    $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form, [
        'submission_hash' => $response->json('submission_hash'),
        'expected_submission_revision' => $response->json('submission_revision'),
        'tracking_parameters' => ['utm_source' => 'newsletter'],
    ]) + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();

    expect($form->submissions()->count())->toBe(1);
    expect($form->submissions()->first()->meta['attribution'])->toBe(['utm_source' => 'newsletter']);
});

it('never overwrites attribution already recorded on a partial', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['enable_partial_submissions' => true]);

    $partial = $this->generateFormSubmissionData($form, [
        'tracking_parameters' => ['utm_source' => 'newsletter'],
    ]);
    $partial['is_partial'] = true;
    $response = $this->postJson(route('forms.answer', $form->slug), $partial + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();

    $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form, [
        'submission_hash' => $response->json('submission_hash'),
        'expected_submission_revision' => $response->json('submission_revision'),
        'tracking_parameters' => ['utm_source' => 'overwritten'],
    ]) + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();

    expect($form->submissions()->count())->toBe(1);
    expect($form->submissions()->first()->meta['attribution']['utm_source'])->toBe('newsletter');
});

it('drops blank and over-long values', function () {
    expect(SubmissionAttribution::sanitize([
        'utm_source' => '  ',
        'utm_medium' => str_repeat('x', SubmissionAttribution::MAX_VALUE_LENGTH + 1),
        'utm_campaign' => str_repeat('x', SubmissionAttribution::MAX_VALUE_LENGTH),
        'utm_evil' => 'x',
    ]))->toBe(['utm_campaign' => str_repeat('x', SubmissionAttribution::MAX_VALUE_LENGTH)]);
});

it('round-trips a column id', function () {
    foreach (SubmissionAttribution::PARAMETERS as $parameter) {
        expect(SubmissionAttribution::parameterFromColumnId(
            SubmissionAttribution::columnId($parameter)
        ))->toBe($parameter);
    }

    expect(SubmissionAttribution::parameterFromColumnId('meta.attribution.utm_evil'))->toBeNull();
    expect(SubmissionAttribution::parameterFromColumnId('utm_source'))->toBeNull();
});

it('has a Hebrew label for every parameter', function () {
    foreach (SubmissionAttribution::PARAMETERS as $parameter) {
        $key = 'messages.form_submission.attribution.' . $parameter;

        expect(trans($key, [], 'he'))->not->toBe($key);
        expect(trans($key, [], 'en'))->not->toBe($key);
    }

    expect(trans('messages.form_submission.attribution.utm_source', [], 'he'))->toContain('מקור');
    expect(trans('messages.form_submission.attribution.gclid', [], 'he'))->toContain('מזהה קליק');
});
