<?php

use App\Events\Forms\FormSubmitted;
use App\Events\Payments\SubmissionAwaitingPayment;
use App\Models\Forms\FormSubmission;
use App\Models\Payments\FormPayment;
use App\Models\Payments\PaymentConnection;
use App\Notifications\Payments\PaymentAttentionNotification;
use App\Service\Payments\FormCapacity;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Tests\Helpers\CardcomFakes;
use Tests\Helpers\PaymentScenario;
use Tests\TestCase;

/*
|--------------------------------------------------------------------------
| Submitting a form that takes a payment
|--------------------------------------------------------------------------
|
| The response is stored as it would be, and held: the payer gets a token
| for their payment, the owner sees the row waiting for payment, and nothing
| that announces a response (the owner's email, webhooks, Morning, Sheets,
| Drive) goes out until Cardcom confirms the money. The amount is the
| server's own figure. When the form cannot take payment the response is
| refused before anything is kept.
|
*/

beforeEach(function () {
    PaymentScenario::enable();
    Http::preventStrayRequests();
    Notification::fake();
    $this->withoutMiddleware(ThrottleRequests::class);
});

function submitPayable(TestCase $test, PaymentScenario $scenario, array $answers = []): \Illuminate\Testing\TestResponse
{
    $form = $scenario->form->refresh();

    return $test->postJson(route('forms.answer', $form->slug), array_replace([
        'name' => 'דנה כהן',
        'email' => 'dana@example.test',
        'phone' => '+972501234567',
    ], $answers, ['expected_form_revision' => $form->definition_revision]));
}

/** The scenario's form, priced per workshop. */
function pricedPerWorkshop(PaymentScenario $scenario): PaymentScenario
{
    $scenario->form->forceFill(['properties' => [
        ['id' => 'name', 'name' => 'שם מלא', 'type' => 'text', 'required' => true],
        ['id' => 'email', 'name' => 'אימייל', 'type' => 'email'],
        ['id' => 'phone', 'name' => 'טלפון', 'type' => 'phone_number'],
        ['id' => 'workshop', 'name' => 'סדנה', 'type' => 'select', 'required' => true, 'select' => ['options' => [
            ['id' => 'w-clay', 'name' => 'קרמיקה'],
            ['id' => 'w-wheel', 'name' => 'אובניים'],
            ['id' => 'w-intro', 'name' => 'שיעור היכרות'],
        ]]],
        PaymentScenario::block($scenario->connection, [
            'amount_source' => 'option_prices',
            'amount' => null,
            'amount_field_id' => 'workshop',
            'option_prices' => ['w-clay' => '180', 'w-wheel' => '240.50'],
        ]),
    ]])->save();

    return $scenario;
}

describe('a response that owes', function () {
    it('is stored and held for payment, and the payer gets their token', function () {
        Event::fake([FormSubmitted::class, SubmissionAwaitingPayment::class]);
        $scenario = PaymentScenario::create($this);
        $this->actingAsGuest();

        $response = submitPayable($this, $scenario)
            ->assertSuccessful()
            ->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('processing_status', 'saved')
            ->assertJsonPath('payment.required', true)
            ->assertJsonPath('payment.status', FormPayment::STATUS_AWAITING)
            ->assertJsonPath('payment.amount_minor', 18000)
            ->assertJsonPath('payment.currency', 'ILS')
            ->assertJsonPath('payment.max_installments', 3)
            ->assertJsonPath('payment.product_name', 'סדנת קרמיקה')
            ->assertJsonPath('payment.test_mode', false);

        $token = $response->json('payment.token');
        $submission = $scenario->form->submissions()->sole();
        $payment = FormPayment::query()->sole();

        expect($token)->toBeString()->toHaveLength(43)
            ->and($response->json())->not->toHaveKeys(['redirect', 'redirect_url', 'submitted_text'])
            ->and($submission->status)->toBe(FormSubmission::STATUS_COMPLETED)
            ->and($payment->form_submission_id)->toBe($submission->id)
            ->and($payment->status)->toBe(FormPayment::STATUS_AWAITING)
            ->and($payment->amount_minor)->toBe(18000)
            ->and($payment->amount_source)->toBe(FormPayment::SOURCE_FIXED)
            ->and($payment->payment_connection_id)->toBe($scenario->connection->id)
            ->and($payment->resume_token_hash)->toBe(FormPayment::hashToken($token))
            ->and($payment->resume_expires_at->isAfter(now()->addDays(13)))->toBeTrue()
            ->and(FormPayment::findByResumeToken($token)?->id)->toBe($payment->id);

        Event::assertNotDispatched(FormSubmitted::class);
        Event::assertDispatched(SubmissionAwaitingPayment::class, fn ($event) => $event->submission->id === $submission->id
            && $event->payment->id === $payment->id);
        Notification::assertNothingSent();
    });

    it('owes the server\'s figure, whatever the browser says about the amount', function () {
        Event::fake([FormSubmitted::class, SubmissionAwaitingPayment::class]);
        $scenario = pricedPerWorkshop(PaymentScenario::create($this));
        $this->actingAsGuest();

        submitPayable($this, $scenario, [
            // What the browser sends for a choice: its label.
            'workshop' => 'אובניים',
            'pay' => ['amount' => 1, 'status' => 'paid'],
            'amount_minor' => 100,
            'payment' => ['amount_minor' => 100],
        ])->assertSuccessful()->assertJsonPath('payment.amount_minor', 24050);

        $submission = $scenario->form->submissions()->sole();
        expect(FormPayment::query()->sole()->amount_minor)->toBe(24050)
            ->and(FormPayment::query()->sole()->amount_inputs)->toMatchArray(['field_id' => 'workshop'])
            ->and($submission->data)->not->toHaveKeys(['pay', 'amount_minor', 'payment']);
    });

    it('goes through like any other response when it owes nothing', function () {
        Event::fake([FormSubmitted::class, SubmissionAwaitingPayment::class]);
        $scenario = pricedPerWorkshop(PaymentScenario::create($this));
        $this->actingAsGuest();

        $response = submitPayable($this, $scenario, ['workshop' => 'שיעור היכרות'])->assertSuccessful();

        expect($response->json())->not->toHaveKey('payment')
            ->and(FormPayment::query()->count())->toBe(0);
        Event::assertDispatched(FormSubmitted::class, fn ($event) => !array_key_exists('payment', $event->deliveryContext));
        Event::assertNotDispatched(SubmissionAwaitingPayment::class);
    });

    it('owes nothing when the payment is off the payer\'s path', function () {
        Event::fake([FormSubmitted::class, SubmissionAwaitingPayment::class]);
        $scenario = PaymentScenario::create($this, ['logic' => [
            'conditions' => ['operatorIdentifier' => 'and', 'children' => [[
                'identifier' => 'name',
                'value' => ['operator' => 'equals', 'property_meta' => ['id' => 'name', 'type' => 'text'], 'value' => 'צוות'],
            ]]],
            'actions' => ['hide-block'],
        ]]);
        $this->actingAsGuest();

        submitPayable($this, $scenario, ['name' => 'צוות'])->assertSuccessful();

        expect(FormPayment::query()->count())->toBe(0);
        Event::assertDispatched(FormSubmitted::class);
    });

    it('is paid in full: a page, Cardcom\'s confirmation, and only then the announcement', function () {
        Event::fake([FormSubmitted::class, SubmissionAwaitingPayment::class]);
        $scenario = PaymentScenario::create($this);
        $this->actingAsGuest();
        $token = submitPayable($this, $scenario)->assertSuccessful()->json('payment.token');
        $base = '/forms/'.$scenario->form->slug.'/payments/'.$token;

        Http::fake([CardcomFakes::CREATE => CardcomFakes::created('5f0c1d2e-3a4b-4c5d-8e9f-0a1b2c3d4e5f')]);
        $this->postJson($base.'/checkout')->assertOk()->assertJsonStructure(['redirect_url']);
        Event::assertNotDispatched(FormSubmitted::class);

        $scenario->payment = FormPayment::query()->sole();
        $scenario->attempt = $scenario->payment->attempts()->sole();
        Http::fake([CardcomFakes::RESULT => $scenario->paidAnswer()]);

        $this->postJson($base.'/verify')
            ->assertOk()
            ->assertJsonPath('status', FormPayment::STATUS_PAID)
            ->assertJsonPath('paid.card_last4', '0008');

        $submission = $scenario->form->submissions()->sole();
        Event::assertDispatchedTimes(FormSubmitted::class, 1);
        Event::assertDispatched(FormSubmitted::class, fn ($event) => $event->data['submission_id'] === $submission->id
            && $event->deliveryContext['payment'] === ['public_id' => $scenario->payment->public_id]);
        expect($scenario->payment->refresh()->completion_dispatched_at)->not->toBeNull();

        // Cardcom's webhook and the payer's own return arrive late: nothing is sent twice.
        $this->postJson($base.'/verify')->assertOk();
        Event::assertDispatchedTimes(FormSubmitted::class, 1);
    });
});

describe('a form that cannot take the payment', function () {
    it('refuses the response before keeping anything, and tells the owner once', function () {
        $scenario = PaymentScenario::create($this);
        $scenario->connection->forceFill(['status' => PaymentConnection::STATUS_INVALID])->save();
        $this->actingAsGuest();

        submitPayable($this, $scenario)
            ->assertStatus(422)
            ->assertJsonPath('code', 'payment_unavailable')
            ->assertJsonPath('message', trans('messages.payments.respondent.unavailable'));
        submitPayable($this, $scenario)->assertStatus(422);

        expect($scenario->form->submissions()->count())->toBe(0)
            ->and(FormPayment::query()->count())->toBe(0);
        Notification::assertSentToTimes($scenario->owner, PaymentAttentionNotification::class, 1);
    });

    it('refuses quietly while Formy has payments switched off', function () {
        $scenario = PaymentScenario::create($this);
        config(['payments.cardcom.enabled' => false]);
        $this->actingAsGuest();

        submitPayable($this, $scenario)->assertStatus(422)->assertJsonPath('code', 'payment_unavailable');

        expect($scenario->form->submissions()->count())->toBe(0);
        Notification::assertNothingSent();
    });

    it('refuses an amount it cannot charge, keeps nothing, and tells the owner', function () {
        $scenario = PaymentScenario::create($this, ['amount' => '0.5']);
        $this->actingAsGuest();

        submitPayable($this, $scenario)
            ->assertStatus(422)
            ->assertJsonPath('code', 'payment_amount_unavailable')
            ->assertJsonPath('message', trans('messages.payments.respondent.amount_unavailable'));

        expect($scenario->form->submissions()->count())->toBe(0)
            ->and(FormPayment::query()->count())->toBe(0);
        Notification::assertSentTo($scenario->owner, PaymentAttentionNotification::class);
    });
});

describe('the response limit', function () {
    it('counts places: a response waiting for payment holds one, a cancelled one gives it back', function () {
        Event::fake([FormSubmitted::class, SubmissionAwaitingPayment::class]);
        $scenario = PaymentScenario::create($this, [], ['max_submissions_count' => 1]);
        $this->actingAsGuest();

        submitPayable($this, $scenario)->assertSuccessful();
        expect($scenario->form->refresh()->max_number_of_submissions_reached)->toBeTrue();
        submitPayable($this, $scenario, ['name' => 'יעל לוי'])->assertForbidden();

        $payment = FormPayment::query()->sole();
        $payment->forceFill(['status' => FormPayment::STATUS_CANCELLED, 'cancelled_at' => now()])->save();
        FormCapacity::forget($scenario->form);

        expect($scenario->form->refresh()->max_number_of_submissions_reached)->toBeFalse();
        submitPayable($this, $scenario, ['name' => 'יעל לוי'])->assertSuccessful();
        expect($scenario->form->submissions()->count())->toBe(2);
    });
});
