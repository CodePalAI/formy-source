<?php

use App\Events\Forms\FormSubmitted;
use App\Events\Payments\SubmissionAwaitingPayment;
use App\Models\Forms\Form;
use App\Models\Payments\FormPayment;
use App\Service\Payments\SubmissionCompletion;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Tests\Helpers\PaymentScenario;
use Tests\TestCase;

/*
|--------------------------------------------------------------------------
| A paid response is announced exactly as an unpaid form's would be
|--------------------------------------------------------------------------
|
| SubmissionCompletion rebuilds FormSubmitted from the stored response once
| the payment is verified. Everything downstream (the owner's email,
| webhooks, Zapier/Make/n8n, Morning, Sheets, Drive) reads that payload, so
| it must be the payload the same answers produce on a form that takes no
| payment, plus the payment's reference. And it is sent once.
|
*/

beforeEach(function () {
    PaymentScenario::enable();
    Http::preventStrayRequests();
    Notification::fake();
    $this->withoutMiddleware(ThrottleRequests::class);
    Event::fake([FormSubmitted::class, SubmissionAwaitingPayment::class]);
});

function parityAnswers(Form $form): array
{
    return [
        'name' => 'דנה כהן',
        'email' => 'dana@example.test',
        'phone' => '+972501234567',
        'expected_form_revision' => $form->refresh()->definition_revision,
    ];
}

/** @return list<FormSubmitted> */
function announcements(): array
{
    return Event::dispatched(FormSubmitted::class)->map(fn (array $call) => $call[0])->values()->all();
}

it('sends the payload an unpaid form sends, plus the payment', function () {
    $scenario = PaymentScenario::create($this);
    $plain = $this->createForm($scenario->owner, $scenario->workspace, [
        'title' => 'סדנת קרמיקה',
        'properties' => array_values(array_filter($scenario->form->properties, fn (array $field) => $field['type'] !== 'payment')),
    ]);
    $this->actingAsGuest();

    $this->postJson(route('forms.answer', $plain->slug), parityAnswers($plain))->assertSuccessful();
    $this->postJson(route('forms.answer', $scenario->form->slug), parityAnswers($scenario->form))->assertSuccessful();
    expect(announcements())->toHaveCount(1);

    $payment = FormPayment::query()->sole();
    $payment->forceFill(['status' => FormPayment::STATUS_PAID, 'paid_at' => now()])->save();
    expect(app(SubmissionCompletion::class)->complete($payment))->toBeTrue();

    [$unpaid, $paid] = announcements();
    $without = fn (array $data) => array_diff_key($data, ['submission_id' => true]);

    expect($paid->form->id)->toBe($scenario->form->id)
        ->and($paid->data['submission_id'])->toBe($payment->form_submission_id)
        ->and($without($paid->data))->toBe($without($unpaid->data))
        ->and(array_keys($paid->meta))->toBe(array_keys($unpaid->meta))
        ->and($paid->deliveryContext)->toBe($unpaid->deliveryContext + ['payment' => ['public_id' => $payment->public_id]])
        ->and($paid->isEdit)->toBe($unpaid->isEdit)
        ->and($paid->matchedExisting)->toBe($unpaid->matchedExisting);
});

it('announces a paid response once, however often it is asked', function () {
    $scenario = PaymentScenario::create($this)->owing(['status' => FormPayment::STATUS_PAID, 'paid_at' => now()]);
    $completion = app(SubmissionCompletion::class);

    expect($completion->complete($scenario->payment))->toBeTrue()
        ->and($completion->complete($scenario->payment->refresh()))->toBeFalse()
        ->and($completion->complete($scenario->payment))->toBeFalse();

    Event::assertDispatchedTimes(FormSubmitted::class, 1);
    expect($scenario->payment->refresh()->completion_dispatched_at)->not->toBeNull();
});

it('stops asking once the paid response or its form is gone', function (string $gone) {
    $scenario = PaymentScenario::create($this)->owing(['status' => FormPayment::STATUS_PAID, 'paid_at' => now()->subMinutes(10)]);
    match ($gone) {
        'response' => $scenario->submission->delete(),
        'form' => $scenario->form->delete(),
    };

    expect(app(SubmissionCompletion::class)->complete($scenario->payment->refresh()))->toBeFalse();

    Event::assertNotDispatched(FormSubmitted::class);
    // Claimed all the same, so the reconcile sweep does not send it back here
    // every five minutes.
    expect($scenario->payment->refresh()->completion_dispatched_at)->not->toBeNull();
})->with(['response', 'form']);

it('announces nothing for a payment that is not paid', function (string $status) {
    $scenario = PaymentScenario::create($this)->owing(['status' => $status]);

    expect(app(SubmissionCompletion::class)->complete($scenario->payment))->toBeFalse();

    Event::assertNotDispatched(FormSubmitted::class);
    expect($scenario->payment->refresh()->completion_dispatched_at)->toBeNull();
})->with([
    FormPayment::STATUS_AWAITING,
    FormPayment::STATUS_EXPIRED,
    FormPayment::STATUS_CANCELLED,
    FormPayment::STATUS_NEEDS_REVIEW,
]);
