<?php

use App\Jobs\Payments\CompletePaidSubmissionJob;
use App\Models\AdminAuditLog;
use App\Models\Payments\FormPayment;
use App\Models\User;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Tests\Helpers\CardcomFakes;
use Tests\Helpers\PaymentScenario;

/*
|--------------------------------------------------------------------------
| The owner's payment actions
|--------------------------------------------------------------------------
|
| From a response: check its payment with Cardcom now, copy the payer's link
| to send again, or cancel the request. Editors of the form only, audited.
|
*/

beforeEach(function () {
    PaymentScenario::enable();
    Http::preventStrayRequests();
    Notification::fake();
    $this->withoutMiddleware(ThrottleRequests::class);
    config(['audit.categories.submission' => true]);
});

function ownerPaymentUrl(PaymentScenario $scenario, string $action): string
{
    return route('open.forms.submissions.payment.'.$action, [$scenario->form, $scenario->submission->id]);
}

it('checks a payment with Cardcom on request', function () {
    Bus::fake([CompletePaidSubmissionJob::class]);
    $scenario = PaymentScenario::create($this)->withPage();
    Http::fake([CardcomFakes::RESULT => $scenario->paidAnswer()]);

    $this->postJson(ownerPaymentUrl($scenario, 'check'))
        ->assertOk()
        ->assertJsonPath('payment.status', FormPayment::STATUS_PAID)
        ->assertJsonPath('payment.paid.card_last4', '0008')
        ->assertJsonPath('payment.paid.transaction_id', '180000001')
        ->assertJsonMissingPath('payment.resume_token');

    expect(AdminAuditLog::query()->where('action', 'submission.payment_checked')->exists())->toBeTrue();
});

it('gives the owner the payer\'s link while it can still be paid', function () {
    $scenario = PaymentScenario::create($this)->owing();

    $url = $this->postJson(ownerPaymentUrl($scenario, 'link'))
        ->assertOk()
        ->assertHeader('Cache-Control', 'no-store, private')
        ->json('url');

    expect($url)->toBe($scenario->form->share_url.'?payment='.$scenario->token)
        ->and(AdminAuditLog::query()->where('action', 'submission.payment_link_copied')->exists())->toBeTrue();

    $scenario->payment->forceFill(['status' => FormPayment::STATUS_PAID, 'paid_at' => now()])->save();
    $this->postJson(ownerPaymentUrl($scenario, 'link'))->assertStatus(409);
});

it('cancels a request that was not paid, once', function () {
    $scenario = PaymentScenario::create($this)->owing();

    $this->postJson(ownerPaymentUrl($scenario, 'cancel'))
        ->assertOk()
        ->assertJsonPath('payment.status', FormPayment::STATUS_CANCELLED);

    $payment = $scenario->payment->refresh();
    expect($payment->cancelled_at)->not->toBeNull()
        ->and($payment->cancelled_by)->toBe($scenario->owner->id)
        ->and(AdminAuditLog::query()->where('action', 'submission.payment_cancelled')->count())->toBe(1);

    $this->postJson(ownerPaymentUrl($scenario, 'cancel'))->assertStatus(409);
});

it('does not cancel a paid request', function () {
    $scenario = PaymentScenario::create($this)->owing(['status' => FormPayment::STATUS_PAID, 'paid_at' => now()]);

    $this->postJson(ownerPaymentUrl($scenario, 'cancel'))->assertStatus(409);
    expect($scenario->payment->refresh()->status)->toBe(FormPayment::STATUS_PAID);
});

it('keeps the actions to the form\'s editors', function () {
    $scenario = PaymentScenario::create($this)->owing();

    $this->actingAs(User::factory()->create());
    foreach (['check', 'link', 'cancel'] as $action) {
        $this->postJson(ownerPaymentUrl($scenario, $action))->assertForbidden();
    }

    expect($scenario->payment->refresh()->status)->toBe(FormPayment::STATUS_AWAITING);
});

it('finds nothing for a response without a payment', function () {
    $scenario = PaymentScenario::create($this);
    $scenario->submission = $scenario->form->submissions()->create(['data' => ['name' => 'x'], 'status' => 'completed']);

    $this->postJson(ownerPaymentUrl($scenario, 'check'))->assertNotFound();
});
