<?php

use App\Jobs\Payments\CompletePaidSubmissionJob;
use App\Models\Payments\FormPayment;
use App\Models\Payments\PaymentAttempt;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Tests\Helpers\CardcomFakes;
use Tests\Helpers\PaymentScenario;

/*
|--------------------------------------------------------------------------
| The safety net: payments:reconcile
|--------------------------------------------------------------------------
|
| Every five minutes. Nothing depends on Cardcom's webhook arriving or the
| payer coming back: open pages are checked with Cardcom on a backoff, pages
| that never opened are given up, requests nobody paid expire (giving their
| place back), and a paid response whose notifications never went out is sent
| again. It runs with payments switched off too: money already in flight is
| always verified.
|
*/

beforeEach(function () {
    PaymentScenario::enable();
    Http::preventStrayRequests();
    Bus::fake([CompletePaidSubmissionJob::class]);
    Notification::fake();
});

it('checks the pages that are due with Cardcom, and only those', function () {
    $due = PaymentScenario::create($this)->withPage(['next_verification_at' => now()->subMinute()]);
    $later = PaymentAttempt::factory()->create([
        'form_payment_id' => $due->payment->id,
        'next_verification_at' => now()->addMinutes(10),
    ]);
    Http::fake([CardcomFakes::RESULT => $due->paidAnswer()]);

    $this->artisan('payments:reconcile')
        ->expectsOutputToContain('Checked 1 page(s)')
        ->assertSuccessful();

    expect($due->payment->refresh()->status)->toBe(FormPayment::STATUS_PAID)
        ->and($later->refresh()->status)->toBe(PaymentAttempt::STATUS_OPEN);
    Http::assertSentCount(1);
    Http::assertSent(fn (HttpRequest $request) => $request['LowProfileId'] === $due->attempt->provider_session_id);
    Bus::assertDispatched(CompletePaidSubmissionJob::class, fn ($job) => $job->paymentId === $due->payment->id);
});

it('checks a page Cardcom has not answered for again later, not on every run', function () {
    $scenario = PaymentScenario::create($this)->withPage(['next_verification_at' => null]);
    Http::fake([CardcomFakes::RESULT => $scenario->pendingAnswer()]);

    $this->artisan('payments:reconcile')->assertSuccessful();

    $attempt = $scenario->attempt->refresh();
    expect($attempt->status)->toBe(PaymentAttempt::STATUS_OPEN)
        ->and($attempt->next_verification_at)->not->toBeNull()
        ->and($attempt->next_verification_at->isFuture())->toBeTrue()
        ->and($scenario->payment->refresh()->status)->toBe(FormPayment::STATUS_AWAITING);

    $this->artisan('payments:reconcile')->assertSuccessful();
    Http::assertSentCount(1);
});

it('keeps verifying payments already in flight while payments are switched off', function () {
    $scenario = PaymentScenario::create($this)->withPage(['next_verification_at' => now()->subMinute()]);
    config(['payments.cardcom.enabled' => false, 'payments.cardcom.customers_enabled' => false]);
    Http::fake([CardcomFakes::RESULT => $scenario->paidAnswer()]);

    $this->artisan('payments:reconcile')->assertSuccessful();

    expect($scenario->payment->refresh()->status)->toBe(FormPayment::STATUS_PAID);
});

it('gives up a page that never reached Cardcom after an hour', function () {
    $scenario = PaymentScenario::create($this)->owing();
    $stuck = PaymentAttempt::factory()->create([
        'form_payment_id' => $scenario->payment->id,
        'status' => PaymentAttempt::STATUS_CREATING,
        'provider_session_id' => null,
        'created_at' => now()->subMinutes(61),
    ]);
    $recent = PaymentAttempt::factory()->create([
        'form_payment_id' => $scenario->payment->id,
        'status' => PaymentAttempt::STATUS_ERROR,
        'provider_session_id' => null,
        'created_at' => now()->subMinutes(10),
    ]);

    $this->artisan('payments:reconcile')
        ->expectsOutputToContain('gave up 1')
        ->assertSuccessful();

    expect($stuck->refresh()->status)->toBe(PaymentAttempt::STATUS_EXPIRED)
        ->and($stuck->next_verification_at)->toBeNull()
        ->and($recent->refresh()->status)->toBe(PaymentAttempt::STATUS_ERROR);
    Http::assertNothingSent();
});

it('expires a request nobody paid once its link runs out', function () {
    $scenario = PaymentScenario::create($this)->owing(['resume_expires_at' => now()->subMinute()]);

    $this->artisan('payments:reconcile')
        ->expectsOutputToContain('expired 1 request(s)')
        ->assertSuccessful();

    $payment = $scenario->payment->refresh();
    expect($payment->status)->toBe(FormPayment::STATUS_EXPIRED)
        ->and($payment->expired_at)->not->toBeNull()
        ->and($payment->isPayable())->toBeFalse();
});

it('waits for a page that may still be paid before it expires the request', function () {
    $scenario = PaymentScenario::create($this)
        ->owing(['resume_expires_at' => now()->subMinute()])
        ->withPage(['next_verification_at' => now()->addMinutes(3)]);

    $this->artisan('payments:reconcile')->assertSuccessful();

    expect($scenario->payment->refresh()->status)->toBe(FormPayment::STATUS_AWAITING);
    Http::assertNothingSent();
});

it('expires a request whose last page was declined, once that page has closed', function () {
    $scenario = PaymentScenario::create($this)
        ->owing(['resume_expires_at' => now()->subMinute()])
        ->withPage([
            'status' => PaymentAttempt::STATUS_DECLINED,
            'expires_at' => now()->subHours(2),
            'next_verification_at' => now()->subMinute(),
        ]);
    Http::fake([CardcomFakes::RESULT => $scenario->declinedAnswer()]);

    $this->artisan('payments:reconcile')
        ->expectsOutputToContain('expired 1 request(s)')
        ->assertSuccessful();

    expect($scenario->attempt->refresh()->status)->toBe(PaymentAttempt::STATUS_EXPIRED)
        ->and($scenario->payment->refresh()->status)->toBe(FormPayment::STATUS_EXPIRED);
});

it('leaves requests whose link is still good, and requests already settled, alone', function () {
    $scenario = PaymentScenario::create($this)->owing();
    $paid = $scenario->another([
        'status' => FormPayment::STATUS_PAID,
        'paid_at' => now()->subMinute(),
        'resume_expires_at' => now()->subMinute(),
    ]);
    $cancelled = $scenario->another([
        'status' => FormPayment::STATUS_CANCELLED,
        'cancelled_at' => now()->subDay(),
        'resume_expires_at' => now()->subMinute(),
    ]);

    $this->artisan('payments:reconcile')->assertSuccessful();

    expect($scenario->payment->refresh()->status)->toBe(FormPayment::STATUS_AWAITING)
        ->and($paid->payment->refresh()->status)->toBe(FormPayment::STATUS_PAID)
        ->and($cancelled->payment->refresh()->status)->toBe(FormPayment::STATUS_CANCELLED);
});

it('sends a paid response\'s notifications again when their job never ran', function () {
    $scenario = PaymentScenario::create($this);
    $missed = $scenario->another([
        'status' => FormPayment::STATUS_PAID,
        'paid_at' => now()->subMinutes(6),
        'completion_dispatched_at' => null,
    ]);
    $justPaid = $scenario->another([
        'status' => FormPayment::STATUS_PAID,
        'paid_at' => now()->subMinute(),
        'completion_dispatched_at' => null,
    ]);
    $done = $scenario->another([
        'status' => FormPayment::STATUS_PAID,
        'paid_at' => now()->subHour(),
        'completion_dispatched_at' => now()->subHour(),
    ]);

    $this->artisan('payments:reconcile')
        ->expectsOutputToContain('resent 1 completion(s)')
        ->assertSuccessful();

    Bus::assertDispatchedTimes(CompletePaidSubmissionJob::class, 1);
    Bus::assertDispatched(CompletePaidSubmissionJob::class, fn ($job) => $job->paymentId === $missed->payment->id);
    Bus::assertNotDispatched(CompletePaidSubmissionJob::class, fn ($job) => in_array($job->paymentId, [$justPaid->payment->id, $done->payment->id], true));
});

it('only counts on a dry run', function () {
    $scenario = PaymentScenario::create($this)
        ->owing(['resume_expires_at' => now()->subMinute()])
        ->withPage(['next_verification_at' => now()->subMinute()]);

    $this->artisan('payments:reconcile', ['--dry-run' => true])
        ->expectsOutputToContain('Would check 1 page(s)')
        ->assertSuccessful();

    expect($scenario->attempt->refresh()->status)->toBe(PaymentAttempt::STATUS_OPEN)
        ->and($scenario->payment->refresh()->status)->toBe(FormPayment::STATUS_AWAITING);
    Http::assertNothingSent();
    Bus::assertNothingDispatched();
});
