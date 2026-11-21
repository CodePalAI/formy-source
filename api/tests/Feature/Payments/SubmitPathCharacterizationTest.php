<?php

use App\Events\Forms\FormSubmitted;
use App\Events\Payments\SubmissionAwaitingPayment;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use Illuminate\Support\Facades\Event;
use Tests\TestCase;

/*
|--------------------------------------------------------------------------
| A form without a payment block submits exactly as it did before payments
|--------------------------------------------------------------------------
|
| Characterization: pinned before the submit path learned to hold a response
| for payment, so the change can be shown to leave every other form alone.
| The response the browser gets, the event every notification and
| integration hangs off, and its payload. SubmissionCompletionParityTest
| holds the paid path to the same payload.
|
*/

function characterizedForm(TestCase $test, array $data = []): Form
{
    $user = $test->actingAsProUser();
    $workspace = $test->createUserWorkspace($user);
    $form = $test->createForm($user, $workspace, array_replace([
        'title' => 'סדנת קרמיקה',
        'properties' => [
            ['id' => 'name', 'name' => 'שם מלא', 'type' => 'text', 'required' => true],
            ['id' => 'email', 'name' => 'אימייל', 'type' => 'email'],
            ['id' => 'phone', 'name' => 'טלפון', 'type' => 'phone_number'],
        ],
    ], $data));
    $test->actingAsGuest();

    return $form;
}

function submitCharacterized(TestCase $test, Form $form): \Illuminate\Testing\TestResponse
{
    return $test->postJson(route('forms.answer', $form->slug), [
        'name' => 'דנה כהן',
        'email' => 'dana@example.test',
        'phone' => '+972501234567',
        'expected_form_revision' => $form->definition_revision,
    ]);
}

beforeEach(function () {
    Event::fake([FormSubmitted::class, SubmissionAwaitingPayment::class]);
});

it('acknowledges a queued response with the same keys', function () {
    $form = characterizedForm($this);

    $response = submitCharacterized($this, $form)->assertSuccessful();

    expect(array_keys($response->json()))->toEqualCanonicalizing([
        'type', 'message', 'is_first_submission', 'evidence', 'processing_status', 'form_revision', 'redirect',
    ])->and($response->json('processing_status'))->toBe('accepted')
        ->and($response->json('redirect'))->toBeFalse()
        ->and($response->json())->not->toHaveKey('payment');
});

it('acknowledges a stored response with the same keys', function () {
    $form = characterizedForm($this, ['editable_submissions' => true]);

    $response = submitCharacterized($this, $form)->assertSuccessful();

    expect(array_keys($response->json()))->toEqualCanonicalizing([
        'type', 'message', 'is_first_submission', 'evidence', 'processing_status', 'submission_target',
        'submission_status', 'form_revision', 'submission_id', 'submission_hash', 'submission_revision', 'etag',
        // Whether its respondent may still edit it: not once it is signed (27.10).
        'submission_editable',
        'redirect',
    ])->and($response->json('processing_status'))->toBe('saved')
        ->and($response->json('submission_editable'))->toBeTrue()
        ->and($response->json('submission_status'))->toBe(FormSubmission::STATUS_COMPLETED)
        ->and($response->json())->not->toHaveKey('payment');
});

it('announces the response once, with the stored answers and meta', function () {
    $form = characterizedForm($this);

    submitCharacterized($this, $form)->assertSuccessful();

    $submission = $form->submissions()->sole();
    Event::assertDispatchedTimes(FormSubmitted::class, 1);
    Event::assertDispatched(FormSubmitted::class, function (FormSubmitted $event) use ($form, $submission) {
        expect($event->form->id)->toBe($form->id)
            ->and($event->data)->toBe([...$submission->data, 'submission_id' => $submission->id])
            ->and($event->meta)->toBe($submission->meta ?? [])
            ->and($event->deliveryContext)->toBe(['version' => 1, 'drive_delivery_ids' => []])
            ->and($event->isEdit)->toBeFalse()
            ->and($event->matchedExisting)->toBeFalse();

        return true;
    });
    Event::assertNotDispatched(SubmissionAwaitingPayment::class);
});

it('stores the answers it was given, and nothing about a payment', function () {
    $form = characterizedForm($this);

    submitCharacterized($this, $form)->assertSuccessful();

    $submission = $form->submissions()->sole();
    expect($submission->status)->toBe(FormSubmission::STATUS_COMPLETED)
        ->and($submission->data)->toMatchArray([
            'name' => 'דנה כהן',
            'email' => 'dana@example.test',
            'phone' => '+972501234567',
        ])
        ->and(\App\Models\Payments\FormPayment::query()->count())->toBe(0);
});
