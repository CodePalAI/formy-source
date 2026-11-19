<?php

use App\Models\Forms\FormSubmission;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Service\Storage\FileUploadPathService;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

it('can submit form partially and complete it later using submission identifier', function () {
    $user = $this->actingAsBusinessUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true
    ]);

    // Initial partial submission
    $formData = $this->generateFormSubmissionData($form, ['text' => 'Initial Text']);
    $formData['is_partial'] = true;

    $partialResponse = $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
        ]);

    $submissionHash = $partialResponse->json('submission_hash');
    expect($submissionHash)->not->toBeEmpty();

    // Complete the submission using the hash
    $completeData = $this->generateFormSubmissionData($form, [
        'text' => 'Complete Text',
        'email' => 'test@example.com'
    ]);
    $completeData['submission_hash'] = $submissionHash;
    $completeData['expected_submission_revision'] = $partialResponse->json('submission_revision');

    $this->postJson(route('forms.answer', $form->slug), $completeData)
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission saved.',
        ]);

    // Verify final submission state
    $submission = FormSubmission::first();
    expect($submission->status)->toBe(FormSubmission::STATUS_COMPLETED);
    expect($submission->data)->toHaveKey(array_key_first($completeData));
});

it('can update partial submission multiple times', function () {
    $user = $this->actingAsBusinessUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true
    ]);
    $targetField = collect($form->properties)->where('name', 'Name')->first();

    // First partial submission
    $formData = $this->generateFormSubmissionData($form, [$targetField['id'] => 'First Draft']);
    $formData['is_partial'] = true;

    $firstResponse = $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertSuccessful();

    $submissionHash = $firstResponse->json('submission_hash');

    // Second partial update
    $secondData = $this->generateFormSubmissionData($form, [$targetField['id'] => 'Second Draft']);
    $secondData['is_partial'] = true;
    $secondData['submission_hash'] = $submissionHash;
    $secondData['expected_submission_revision'] = $firstResponse->json('submission_revision');

    $this->postJson(route('forms.answer', $form->slug), $secondData)
        ->assertSuccessful();

    // Verify submission was updated
    $submission = FormSubmission::first();
    expect($submission->status)->toBe(FormSubmission::STATUS_PARTIAL);
    expect($submission->data)->toHaveKey(array_key_first($secondData));
    expect($submission->data[array_key_first($secondData)])->toBe('Second Draft');
});

it('rejects a partial submission update from a raw numeric submission id', function () {
    $user = $this->actingAsBusinessUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true
    ]);
    $nameField = collect($form->properties)->where('name', 'Name')->first();

    $this->actingAsGuest();

    $victimData = $this->generateFormSubmissionData($form, [
        $nameField['id'] => 'VICTIM_CONFIDENTIAL_DATA',
    ]);
    $victimData['is_partial'] = true;

    $this->postJson(route('forms.answer', $form->slug), $victimData)
        ->assertSuccessful();

    $victimSubmission = $form->submissions()->first();

    $attackData = $this->generateFormSubmissionData($form, [
        $nameField['id'] => 'ATTACKER_POISONED_DATA',
    ]);
    $attackData['is_partial'] = true;
    $attackData['submission_id'] = (string) $victimSubmission->id;

    $this->postJson(route('forms.answer', $form->slug), $attackData)
        ->assertStatus(404);

    expect($form->submissions()->count())->toBe(1);

    $victimSubmission->refresh();
    expect($victimSubmission->data[$nameField['id']])->toBe('VICTIM_CONFIDENTIAL_DATA');
});

it('rejects a completed submission update from a raw numeric submission id in a partial request', function () {
    $user = $this->actingAsBusinessUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true
    ]);
    $nameField = collect($form->properties)->where('name', 'Name')->first();

    $this->actingAsGuest();

    $completedData = $this->generateFormSubmissionData($form, [
        $nameField['id'] => 'COMPLETED_ORIGINAL_DATA',
    ]);

    $this->postJson(route('forms.answer', $form->slug), $completedData)
        ->assertSuccessful();

    $completedSubmission = $form->submissions()->first();

    $attackData = $this->generateFormSubmissionData($form, [
        $nameField['id'] => 'ATTACKER_POISONED_DATA',
    ]);
    $attackData['is_partial'] = true;
    $attackData['submission_id'] = (string) $completedSubmission->id;

    $this->postJson(route('forms.answer', $form->slug), $attackData)
        ->assertStatus(404);

    expect($form->submissions()->count())->toBe(1);

    $completedSubmission->refresh();
    expect($completedSubmission->status)->toBe(FormSubmission::STATUS_COMPLETED);
    expect($completedSubmission->data[$nameField['id']])->toBe('COMPLETED_ORIGINAL_DATA');
});

it('calculates stats correctly for partial vs completed submissions', function () {
    $user = $this->actingAsBusinessUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true
    ]);

    // Create partial submission
    $partialData = $this->generateFormSubmissionData($form, ['text' => 'Partial']);
    $partialData['is_partial'] = true;
    $this->postJson(route('forms.answer', $form->slug), $partialData);

    // Create completed submission
    $completeData = $this->generateFormSubmissionData($form, ['text' => 'Complete']);
    $this->postJson(route('forms.answer', $form->slug), $completeData);

    // Verify stats
    $form->refresh();
    expect($form->submissions()->where('status', FormSubmission::STATUS_PARTIAL)->count())->toBe(1);
    expect($form->submissions()->where('status', FormSubmission::STATUS_COMPLETED)->count())->toBe(1);
});

it('handles file uploads in partial submissions', function () {
    Storage::fake();

    $user = $this->actingAsBusinessUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true,
        'clear_empty_fields_on_update' => true
    ]);

    $upload = $this->post('/upload-file', [
        'file' => UploadedFile::fake()->createWithContent('test.pdf', "%PDF-1.4\nTest document"),
    ])->assertCreated()->json();
    $reference = 'test_' . $upload['uuid'] . '.pdf';

    // First partial submission with file
    $formData = $this->generateFormSubmissionData($form);
    $fileFieldId = collect($form->properties)->where('type', 'files')->first()['id'];
    $formData[$fileFieldId] = [$reference];
    $formData['is_partial'] = true;

    $response = $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertSuccessful();

    $submissionHash = $response->json('submission_hash');

    // Complete the submission
    $completeData = $this->generateFormSubmissionData($form, ['text' => 'Complete']);
    $completeData[$fileFieldId] = [$reference];
    $completeData['submission_hash'] = $submissionHash;
    $completeData['expected_submission_revision'] = $response->json('submission_revision');

    $this->postJson(route('forms.answer', $form->slug), $completeData)
        ->assertSuccessful();

    // Verify file was preserved
    $submission = FormSubmission::first();
    expect($submission->data[$fileFieldId])->toBe([$reference]);
    $filePath = FileUploadPathService::getFileUploadPath($form->id, $reference);
    expect(Storage::disk('local')->exists($filePath))->toBeTrue();
});

it('handles signature field in partial submissions', function () {
    Storage::fake();

    $user = $this->actingAsBusinessUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true,
        'clear_empty_fields_on_update' => true
    ]);

    $signatureFieldId = collect($form->properties)->where('type', 'files')->first()['id'];
    $form->update(['properties' => collect($form->properties)->map(
        fn ($field) => $field['id'] === $signatureFieldId ? array_merge($field, ['type' => 'signature']) : $field,
    )->all()]);
    $formData = $this->generateFormSubmissionData($form);
    $formData[$signatureFieldId] = 'data:image/png;base64,' . base64_encode(UploadedFile::fake()->image('signature.png')->get());
    $formData['is_partial'] = true;

    $response = $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertSuccessful();

    $submissionHash = $response->json('submission_hash');

    // Complete the submission
    $completeData = $this->generateFormSubmissionData($form, ['text' => 'Complete']);
    $signature = $form->submissions()->firstOrFail()->data[$signatureFieldId];
    $completeData[$signatureFieldId] = $signature;
    $completeData['submission_hash'] = $submissionHash;
    $completeData['expected_submission_revision'] = $response->json('submission_revision');

    $this->postJson(route('forms.answer', $form->slug), $completeData)
        ->assertSuccessful();

    // Verify signature was preserved
    $submission = FormSubmission::first();
    expect($submission->data[$signatureFieldId])->toBe($signature);
    $filePath = FileUploadPathService::getFileUploadPath($form->id, $signature);
    expect(Storage::disk('local')->exists($filePath))->toBeTrue();
});

it('requires at least one field with value for partial submission', function () {
    $user = $this->actingAsBusinessUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true
    ]);

    // Try to submit with empty data
    $formData = ['is_partial' => true, 'expected_form_revision' => $form->definition_revision];

    $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertStatus(422)
        ->assertJson([
            'message' => 'At least one field must have a value for partial submissions.'
        ]);
});

it('submits as completed when partial feature is disabled', function () {
    $user = $this->actingAsBusinessUser();
    $workspace = $this->createUserWorkspace($user);

    // Create form with partial submissions disabled
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => false
    ]);

    $formData = $this->generateFormSubmissionData($form, ['text' => 'Test']);
    $formData['is_partial'] = true;

    $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'processing_status' => 'accepted',
            'message' => 'Form submission accepted for processing.',
        ]);

    // Verify submission was saved as completed
    $submission = FormSubmission::first();
    expect($submission->status)->toBe(FormSubmission::STATUS_COMPLETED);
});

it('submits as completed on free tier forms', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    // Create free tier form with partial submissions enabled
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true
    ]);

    $formData = $this->generateFormSubmissionData($form, ['text' => 'Test']);
    $formData['is_partial'] = true;

    $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission saved.',
        ]);

    // Verify submission was saved as completed (free tier cannot use partial submissions)
    $submission = FormSubmission::first();
    expect($submission->status)->toBe(FormSubmission::STATUS_COMPLETED);
});

it('submits as completed on lite tier forms', function () {
    $user = $this->actingAsTierUser('lite');
    $workspace = $this->createUserWorkspace($user);

    // Lite form with partial submissions enabled - partial starts at Basic.
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true
    ]);

    $formData = $this->generateFormSubmissionData($form, ['text' => 'Test']);
    $formData['is_partial'] = true;

    $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission saved.',
        ]);

    // Verify submission was saved as completed because Lite does not include partial submissions.
    $submission = FormSubmission::first();
    expect($submission->status)->toBe(FormSubmission::STATUS_COMPLETED);
});

it('allows partial submissions on business tier forms', function () {
    $user = $this->actingAsBusinessUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true
    ]);

    $formData = $this->generateFormSubmissionData($form, ['text' => 'Test']);
    $formData['is_partial'] = true;

    $response = $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
        ]);

    $submissionHash = $response->json('submission_hash');
    expect($submissionHash)->not->toBeEmpty();

    $submission = FormSubmission::first();
    expect($submission->status)->toBe(FormSubmission::STATUS_PARTIAL);
});

it('allows partial submissions on enterprise tier forms', function () {
    $user = $this->actingAsEnterpriseUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true
    ]);

    $formData = $this->generateFormSubmissionData($form, ['text' => 'Test']);
    $formData['is_partial'] = true;

    $response = $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
        ]);

    $submissionHash = $response->json('submission_hash');
    expect($submissionHash)->not->toBeEmpty();

    $submission = FormSubmission::first();
    expect($submission->status)->toBe(FormSubmission::STATUS_PARTIAL);
});

it('cannot revert a completed submission back to partial', function () {
    $user = $this->actingAsBusinessUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true
    ]);

    $targetField = collect($form->properties)->where('name', 'Name')->first();

    // Step 1: Create a partial submission
    $formData = $this->generateFormSubmissionData($form, [$targetField['id'] => 'Initial']);
    $formData['is_partial'] = true;

    $partialResponse = $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertSuccessful();

    $submissionHash = $partialResponse->json('submission_hash');

    // Step 2: Complete the submission
    $completeData = $this->generateFormSubmissionData($form, [$targetField['id'] => 'Complete']);
    $completeData['submission_hash'] = $submissionHash;
    $completeData['expected_submission_revision'] = $partialResponse->json('submission_revision');

    $this->postJson(route('forms.answer', $form->slug), $completeData)
        ->assertSuccessful();

    // Verify it's completed
    $submission = FormSubmission::first();
    expect($submission->status)->toBe(FormSubmission::STATUS_COMPLETED);
    expect($submission->data[$targetField['id']])->toBe('Complete');

    // Step 3: Try to send another partial submission with the same hash
    $latePartialData = $this->generateFormSubmissionData($form, [$targetField['id'] => 'Late partial update']);
    $latePartialData['is_partial'] = true;
    $latePartialData['submission_hash'] = $submissionHash;
    $latePartialData['expected_submission_revision'] = $partialResponse->json('submission_revision');

    $this->postJson(route('forms.answer', $form->slug), $latePartialData)
        ->assertForbidden();

    // Verify the completed submission was not overwritten
    $submission->refresh();
    expect($submission->status)->toBe(FormSubmission::STATUS_COMPLETED);
    expect($submission->data[$targetField['id']])->toBe('Complete');
});

it('validates required fields when is_partial sent to form without partial submissions', function () {
    $user = $this->actingAsBusinessUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => false,
    ]);

    // Make a required field to ensure validation fires
    $properties = $form->properties;
    $properties[0]['required'] = true;
    $form->update(['properties' => $properties]);

    // Send only is_partial with no field data — should be rejected by validation
    $this->postJson(route('forms.answer', $form->slug), [
        'is_partial' => true,
        'expected_form_revision' => $form->definition_revision,
    ])->assertStatus(422);
});

it('validates required fields when is_partial sent on free tier form', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true,
    ]);

    $properties = $form->properties;
    $properties[0]['required'] = true;
    $form->update(['properties' => $properties]);

    // Free tier cannot use partial submissions, so validation should run
    $this->postJson(route('forms.answer', $form->slug), [
        'is_partial' => true,
        'expected_form_revision' => $form->definition_revision,
    ])->assertStatus(422);
});

it('validates required fields when is_partial is false on partial-enabled form', function () {
    $user = $this->actingAsBusinessUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true,
    ]);

    $properties = $form->properties;
    $properties[0]['required'] = true;
    $form->update(['properties' => $properties]);

    // is_partial: false is a completed submission — required fields must be validated
    $this->postJson(route('forms.answer', $form->slug), [
        'is_partial' => false,
        'expected_form_revision' => $form->definition_revision,
    ])->assertStatus(422);
});

it('stores completed submission when is_partial is string false on partial-enabled form', function () {
    $user = $this->actingAsBusinessUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true,
    ]);

    $formData = $this->generateFormSubmissionData($form);
    $formData['is_partial'] = 'false';

    $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertSuccessful();

    $submission = FormSubmission::first();
    expect($submission->status)->toBe(FormSubmission::STATUS_COMPLETED);
});

it('does not overwrite a completed submission when a previously resolved partial save arrives late', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true,
        'editable_submissions' => true,
    ]);
    $targetField = collect($form->properties)->where('name', 'Name')->first();

    $submission = new FormSubmission();
    $submission->form_id = $form->id;
    $submission->status = FormSubmission::STATUS_COMPLETED;
    $submission->data = [$targetField['id'] => 'Complete'];
    $submission->public_id = Str::uuid()->toString();
    $submission->save();

    $job = new StoreFormSubmissionJob($form, [
        'submission_id' => $submission->public_id,
        'expected_submission_revision' => $submission->submission_revision,
        'is_partial' => true,
        $targetField['id'] => 'Late partial update',
    ]);
    expect(fn () => $job->handle())->toThrow(\Illuminate\Validation\ValidationException::class);

    $submission->refresh();
    expect($submission->status)->toBe(FormSubmission::STATUS_COMPLETED);
    expect($submission->data[$targetField['id']])->toBe('Complete');
});

it('does not persist files or consume storage for a rejected late partial save', function () {
    Storage::fake();

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true,
        'editable_submissions' => true,
        'properties' => [[
            'id' => 'signature',
            'name' => 'Signature',
            'type' => 'signature',
            'required' => false,
        ]],
    ]);

    $submission = new FormSubmission();
    $submission->form_id = $form->id;
    $submission->status = FormSubmission::STATUS_COMPLETED;
    $submission->data = ['signature' => null];
    $submission->public_id = Str::uuid()->toString();
    $submission->save();

    $job = new StoreFormSubmissionJob($form, [
        'submission_id' => $submission->public_id,
        'expected_submission_revision' => $submission->submission_revision,
        'is_partial' => true,
        'signature' => 'data:image/png;base64,' . base64_encode('late-signature'),
    ]);
    expect(fn () => $job->handle())->toThrow(\Illuminate\Validation\ValidationException::class);

    expect(Storage::allFiles())->toBe([]);
    expect((int) $workspace->refresh()->storage_used_bytes)->toBe(0);
    expect($submission->refresh()->data)->toBe(['signature' => null]);
});

it('validates required fields when is_partial is sent to a form without partial submissions', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => false,
    ]);

    $properties = $form->properties;
    $properties[0]['required'] = true;
    $form->update(['properties' => $properties]);

    $this->postJson(route('forms.answer', $form->slug), [
        'is_partial' => true,
    ])->assertUnprocessable();
});

it('validates required fields when is_partial is sent on a free-tier form', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true,
    ]);

    $properties = $form->properties;
    $properties[0]['required'] = true;
    $form->update(['properties' => $properties]);

    $this->postJson(route('forms.answer', $form->slug), [
        'is_partial' => true,
    ])->assertUnprocessable();
});

it('validates required fields when is_partial is false on a partial-enabled form', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true,
    ]);

    $properties = $form->properties;
    $properties[0]['required'] = true;
    $form->update(['properties' => $properties]);

    $this->postJson(route('forms.answer', $form->slug), [
        'is_partial' => false,
    ])->assertUnprocessable();
});

it('stores a completed submission when is_partial is string false', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true,
    ]);

    $formData = $this->generateFormSubmissionData($form);
    $formData['is_partial'] = 'false';

    $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertSuccessful();

    expect(FormSubmission::first()->status)->toBe(FormSubmission::STATUS_COMPLETED);
});
