<?php

use App\Events\Forms\FormSubmitted;
use App\Events\Models\FormIntegrationCreated;
use App\Events\Payments\SubmissionAwaitingPayment;
use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Data\SpreadsheetTarget;
use App\Jobs\Integrations\DeliverDriveSubmissionJob;
use App\Jobs\Integrations\DeliverSheetsItemRowsJob;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\DriveSubmissionDelivery;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsSubmissionDelivery;
use App\Models\OAuthProvider;
use App\Models\Payments\FormPayment;
use App\Service\Integrations\Drive\DriveDeliveryRegistrar;
use App\Service\Payments\SubmissionCompletion;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\CardcomFakes;
use Tests\Helpers\PaymentScenario;
use Tests\TestCase;

/*
|--------------------------------------------------------------------------
| The owner's correction of a response that waits for its payment
|--------------------------------------------------------------------------
|
| An unpaid response is never announced, and correcting it from the
| dashboard does not announce it either: no FormSubmitted (the owner's
| email, webhooks and automations, Morning) and no Drive or Sheets delivery.
| The payment's completion announces it once, as a new response, with the
| answers as they stand then. Once it has been announced, a correction is
| announced as an update, as on any form.
|
*/

beforeEach(function () {
    PaymentScenario::enable();
    config(['google_drive.enabled' => true, 'google_drive.delivery_receipts_enabled' => true]);
    Http::preventStrayRequests();
    Notification::fake();
    Queue::fake([DeliverDriveSubmissionJob::class, DeliverSheetsItemRowsJob::class]);
    // FormIntegrationCreated would set the spreadsheet up with Google.
    Event::fake([FormSubmitted::class, SubmissionAwaitingPayment::class, FormIntegrationCreated::class]);
    $this->withoutMiddleware(ThrottleRequests::class);
});

/** The scenario's form, saving each response to Drive and its participants to a spreadsheet. */
function deliveringToDriveAndSheets(PaymentScenario $scenario): PaymentScenario
{
    $scenario->form->forceFill(['properties' => [
        ['id' => 'name', 'name' => 'שם מלא', 'type' => 'text', 'required' => true],
        ['id' => 'email', 'name' => 'אימייל', 'type' => 'email'],
        ['id' => 'phone', 'name' => 'טלפון', 'type' => 'phone_number'],
        ['id' => 'participants', 'name' => 'משתתפים', 'type' => 'repeater', 'repeater' => ['fields' => [
            ['id' => 'participant', 'name' => 'שם המשתתף', 'type' => 'text'],
        ]]],
        PaymentScenario::block($scenario->connection),
    ]])->save();

    $provider = OAuthProvider::factory()->for($scenario->owner)->create(['refresh_token' => '']);
    FormIntegration::factory()->for($scenario->form)->for($provider, 'provider')->create([
        'integration_id' => 'google_drive',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => ['root_folder_name' => 'סדנאות'],
    ]);
    FormIntegration::factory()->for($scenario->form)->for($provider, 'provider')->create([
        'integration_id' => 'google_sheets',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => new SpreadsheetData(
            url: 'https://docs.google.com/spreadsheets/d/workshop',
            spreadsheet_id: 'workshop',
            columns: [],
            sheet_id: 7,
            sheet_name: 'משתתפים',
            mode: 'new',
            row_mode: SpreadsheetTarget::ROW_MODE_ITEMS,
            repeater_field_id: 'participants',
        ),
    ]);
    $scenario->form->refresh();

    return $scenario;
}

function workshopAnswers(): array
{
    return [
        'name' => 'דנה כהן',
        'email' => 'dana@example.test',
        'phone' => '+972501234567',
        'participants' => [['participant' => 'דנה כהן']],
    ];
}

function workshopCorrection(): array
{
    return [
        'name' => 'דנה כהן-לוי',
        'email' => 'dana@example.test',
        'phone' => '+972501234567',
        'participants' => [['participant' => 'דנה כהן-לוי'], ['participant' => 'יעל לוי']],
    ];
}

/** The owner saves a correction from the dashboard, through the route it uses. */
function correctAsOwner(TestCase $test, PaymentScenario $scenario, FormSubmission $submission): \Illuminate\Testing\TestResponse
{
    $test->actingAsGuest()->actingAsUser($scenario->owner);
    $submission->refresh();

    return $test->putJson(route('open.forms.submissions.update', [
        'form' => $scenario->form,
        'submission_id' => $submission->id,
    ]), workshopCorrection() + [
        'expected_form_revision' => $scenario->form->refresh()->definition_revision,
        'expected_submission_revision' => $submission->submission_revision,
    ]);
}

function unannouncedPaymentState(string $state): array
{
    return match ($state) {
        'awaiting' => [],
        'expired' => ['status' => FormPayment::STATUS_EXPIRED, 'expired_at' => now()],
        'cancelled' => ['status' => FormPayment::STATUS_CANCELLED, 'cancelled_at' => now()],
        'needs_review' => ['status' => FormPayment::STATUS_NEEDS_REVIEW, 'review_reason' => 'mismatch_amount'],
        'paid_not_announced' => ['status' => FormPayment::STATUS_PAID, 'paid_at' => now()],
    };
}

it('holds the owner\'s correction of an unpaid response, and the payment announces it once, corrected', function () {
    $scenario = deliveringToDriveAndSheets(PaymentScenario::create($this));
    $this->actingAsGuest();

    $token = $this->postJson(route('forms.answer', $scenario->form->slug), workshopAnswers() + [
        'expected_form_revision' => $scenario->form->definition_revision,
    ])->assertSuccessful()->assertJsonPath('payment.status', FormPayment::STATUS_AWAITING)->json('payment.token');
    $submission = $scenario->form->submissions()->sole();

    Event::assertNotDispatched(FormSubmitted::class);
    Event::assertDispatchedTimes(SubmissionAwaitingPayment::class, 1);
    expect(DriveSubmissionDelivery::query()->count())->toBe(0)
        ->and(SheetsSubmissionDelivery::query()->count())->toBe(0);

    // The payer opens a payment page, and the owner corrects the response
    // from the dashboard before the payer pays.
    $base = '/forms/'.$scenario->form->slug.'/payments/'.$token;
    Http::fake([CardcomFakes::CREATE => CardcomFakes::created('5f0c1d2e-3a4b-4c5d-8e9f-0a1b2c3d4e5f')]);
    $this->postJson($base.'/checkout')->assertOk();

    correctAsOwner($this, $scenario, $submission)
        ->assertSuccessful()
        ->assertJsonPath('data.data.name', 'דנה כהן-לוי');

    Event::assertNotDispatched(FormSubmitted::class);
    expect($submission->refresh()->data['name'])->toBe('דנה כהן-לוי')
        ->and(FormPayment::query()->sole()->status)->toBe(FormPayment::STATUS_AWAITING)
        ->and(DriveSubmissionDelivery::query()->count())->toBe(0)
        ->and(SheetsSubmissionDelivery::query()->count())->toBe(0);
    Queue::assertNothingPushed();

    // Cardcom confirms the charge.
    $scenario->payment = FormPayment::query()->sole();
    $scenario->attempt = $scenario->payment->attempts()->sole();
    Http::fake([CardcomFakes::RESULT => $scenario->paidAnswer()]);
    $this->actingAsGuest();
    $this->postJson($base.'/verify')->assertOk()->assertJsonPath('status', FormPayment::STATUS_PAID);

    $stored = $submission->refresh();
    Event::assertDispatchedTimes(FormSubmitted::class, 1);
    Event::assertDispatched(FormSubmitted::class, fn (FormSubmitted $event) => $event->data === [...$stored->data, 'submission_id' => $stored->id]
        && $event->data['name'] === 'דנה כהן-לוי'
        && !$event->isEdit
        && !$event->matchedExisting
        && $event->deliveryContext['payment'] === ['public_id' => $scenario->payment->public_id]);
    expect(DriveSubmissionDelivery::query()->sole()->source_hash)->toBe(DriveDeliveryRegistrar::sourceHash($stored->data))
        ->and(SheetsSubmissionDelivery::query()->sole()->frozenAnswers()['name'])->toBe('דנה כהן-לוי')
        ->and(SheetsSubmissionDelivery::query()->sole()->expected_rows)->toBe(2);

    // Cardcom's webhook and the payer's own return arrive late: nothing more.
    $this->postJson($base.'/verify')->assertOk();
    Event::assertDispatchedTimes(FormSubmitted::class, 1);
    expect(DriveSubmissionDelivery::query()->count())->toBe(1)
        ->and(SheetsSubmissionDelivery::query()->count())->toBe(1);
});

it('announces nothing for a correction while the payment has not been announced', function (string $state) {
    $scenario = deliveringToDriveAndSheets(PaymentScenario::create($this))->owing(unannouncedPaymentState($state), workshopAnswers());

    correctAsOwner($this, $scenario, $scenario->submission)->assertSuccessful();

    Event::assertNotDispatched(FormSubmitted::class);
    expect($scenario->submission->refresh()->data['name'])->toBe('דנה כהן-לוי')
        ->and($scenario->payment->refresh()->completion_dispatched_at)->toBeNull()
        ->and(DriveSubmissionDelivery::query()->count())->toBe(0)
        ->and(SheetsSubmissionDelivery::query()->count())->toBe(0);
    // Only what the stored response itself changes: its caches and quotas.
    Event::assertDispatched(SubmissionAwaitingPayment::class, fn (SubmissionAwaitingPayment $event) => $event->payment->is($scenario->payment)
        && $event->submission->is($scenario->submission));
    Queue::assertNothingPushed();
})->with(['awaiting', 'expired', 'cancelled', 'needs_review', 'paid_not_announced']);

it('announces a correction made between the charge and its announcement with that announcement', function () {
    $scenario = deliveringToDriveAndSheets(PaymentScenario::create($this))->owing(unannouncedPaymentState('paid_not_announced'), workshopAnswers());

    correctAsOwner($this, $scenario, $scenario->submission)->assertSuccessful();
    Event::assertNotDispatched(FormSubmitted::class);

    expect(app(SubmissionCompletion::class)->complete($scenario->payment->refresh()))->toBeTrue();

    $stored = $scenario->submission->refresh();
    Event::assertDispatchedTimes(FormSubmitted::class, 1);
    Event::assertDispatched(FormSubmitted::class, fn (FormSubmitted $event) => $event->data === [...$stored->data, 'submission_id' => $stored->id]
        && $event->data['name'] === 'דנה כהן-לוי'
        && !$event->isEdit);
    expect(SheetsSubmissionDelivery::query()->sole()->expected_rows)->toBe(2);
});

it('announces the owner\'s correction of an announced paid response as an update, as on any form', function () {
    $scenario = deliveringToDriveAndSheets(PaymentScenario::create($this))->owing(unannouncedPaymentState('paid_not_announced'), workshopAnswers());
    expect(app(SubmissionCompletion::class)->complete($scenario->payment))->toBeTrue();
    Event::assertDispatchedTimes(FormSubmitted::class, 1);

    correctAsOwner($this, $scenario, $scenario->submission)->assertSuccessful();

    Event::assertDispatchedTimes(FormSubmitted::class, 2);
    Event::assertDispatched(FormSubmitted::class, fn (FormSubmitted $event) => $event->isEdit
        && !$event->matchedExisting
        && $event->data['name'] === 'דנה כהן-לוי'
        && !array_key_exists('payment', $event->deliveryContext));
    Event::assertNotDispatched(SubmissionAwaitingPayment::class);
    // Drive keeps each version; the spreadsheet got the response once.
    expect(DriveSubmissionDelivery::query()->count())->toBe(2)
        ->and(SheetsSubmissionDelivery::query()->count())->toBe(1);
});
