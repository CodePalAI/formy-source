<?php

use App\Jobs\Payments\CompletePaidSubmissionJob;
use App\Models\Payments\FormPayment;
use App\Models\Payments\PaymentAttempt;
use App\Models\Payments\PaymentConnection;
use App\Notifications\Payments\PaymentAttentionNotification;
use App\Service\Payments\PaymentVerifier;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Tests\Helpers\CardcomFakes;
use Tests\Helpers\PaymentScenario;

/*
|--------------------------------------------------------------------------
| Verifying a payment page with Cardcom
|--------------------------------------------------------------------------
|
| The only way a response becomes paid. Formy asks Cardcom itself
| (GetLpResult, with the business's own terminal and API name) and counts a
| charge only when every fact matches what it asked for. Anything else is
| held for a person. Running it again, or in parallel, changes nothing.
|
*/

beforeEach(function () {
    PaymentScenario::enable();
    Http::preventStrayRequests();
    Bus::fake([CompletePaidSubmissionJob::class]);
    Notification::fake();
});

function verifyPage(PaymentScenario $scenario): string
{
    return app(PaymentVerifier::class)->verify($scenario->attempt);
}

it('marks the response paid when Cardcom confirms exactly the charge Formy asked for', function () {
    $scenario = PaymentScenario::create($this)->withPage();
    Http::fake([CardcomFakes::RESULT => $scenario->paidAnswer()]);

    expect(verifyPage($scenario))->toBe(PaymentAttempt::STATUS_PAID);

    $attempt = $scenario->attempt->refresh();
    $payment = $scenario->payment->refresh();
    expect($payment->status)->toBe(FormPayment::STATUS_PAID)
        ->and($payment->paid_attempt_id)->toBe($attempt->id)
        ->and($payment->paid_at)->not->toBeNull()
        ->and($attempt->transaction_id)->toBe('180000001')
        ->and($attempt->approval_number)->toBe('0012345')
        ->and($attempt->paid_amount_minor)->toBe(18000)
        ->and($attempt->card_last4)->toBe('0008')
        ->and($attempt->card_brand)->toBe('Visa')
        ->and($attempt->verified_at)->not->toBeNull()
        ->and($attempt->next_verification_at)->toBeNull();

    Bus::assertDispatched(CompletePaidSubmissionJob::class, fn ($job) => $job->paymentId === $payment->id);
    Notification::assertNothingSent();

    Http::assertSent(fn (HttpRequest $request) => $request->url() === CardcomFakes::RESULT
        && $request['TerminalNumber'] === (int) PaymentScenario::TERMINAL
        && $request['ApiName'] === 'formyApi01'
        && $request['LowProfileId'] === $scenario->attempt->provider_session_id);
});

it('keeps the installments, and Cardcom\'s document when it issued one', function () {
    $scenario = PaymentScenario::create($this)->withPage();
    Http::fake([CardcomFakes::RESULT => $scenario->paidAnswer([
        'NumberOfPayments' => 3, 'FirstPaymentAmount' => 60.0, 'ConstPaymentAmount' => 60.0,
    ], [
        'DocumentInfo' => [
            'ResponseCode' => 0,
            'DocumentType' => 'TaxInvoiceAndReceipt',
            'DocumentNumber' => 10234,
            'DocumentUrl' => 'https://secure.cardcom.solutions/Interface/GetDocument?doc=abc',
        ],
    ])]);

    verifyPage($scenario);

    $attempt = $scenario->attempt->refresh();
    expect($attempt->installments)->toBe(3)
        ->and($attempt->first_payment_minor)->toBe(6000)
        ->and($attempt->const_payment_minor)->toBe(6000)
        ->and($attempt->document_number)->toBe('10234')
        ->and($attempt->document_type)->toBe('TaxInvoiceAndReceipt')
        ->and($attempt->document_url)->toBe('https://secure.cardcom.solutions/Interface/GetDocument?doc=abc')
        ->and($attempt->flags ?? [])->toBe([]);
});

it('flags more installments than the form allowed, but keeps the money', function () {
    $scenario = PaymentScenario::create($this)->withPage(['max_installments' => 2]);
    Http::fake([CardcomFakes::RESULT => $scenario->paidAnswer(['NumberOfPayments' => 6])]);

    expect(verifyPage($scenario))->toBe(PaymentAttempt::STATUS_PAID)
        ->and($scenario->attempt->refresh()->flags)->toBe([PaymentAttempt::FLAG_INSTALLMENTS_ABOVE_MAX]);
});

describe('a charge that does not match', function () {
    it('holds the response for review and tells the business', function (Closure $answer, string $reason) {
        $scenario = PaymentScenario::create($this)->withPage();
        Http::fake([CardcomFakes::RESULT => $answer($scenario)]);

        expect(verifyPage($scenario))->toBe(PaymentAttempt::STATUS_AMOUNT_MISMATCH);

        $payment = $scenario->payment->refresh();
        expect($payment->status)->toBe(FormPayment::STATUS_NEEDS_REVIEW)
            ->and($payment->review_reason)->toBe('mismatch_'.$reason)
            ->and($payment->paid_at)->toBeNull();
        Bus::assertNotDispatched(CompletePaidSubmissionJob::class);
        Notification::assertSentTo(
            $scenario->owner,
            PaymentAttentionNotification::class,
            fn ($n) => $n->kind === PaymentAttentionNotification::NEEDS_REVIEW,
        );
    })->with([
        'amount' => [fn (PaymentScenario $s) => $s->paidAnswer(['Amount' => 1.0]), 'amount'],
        'reference' => [fn (PaymentScenario $s) => $s->paidAnswer([], ['ReturnValue' => 'someone-else']), 'reference'],
        'terminal' => [fn (PaymentScenario $s) => $s->paidAnswer(['TerminalNumber' => 999999], ['TerminalNumber' => 999999]), 'account'],
        'page' => [fn (PaymentScenario $s) => $s->paidAnswer([], ['LowProfileId' => '00000000-0000-0000-0000-000000000000']), 'session'],
        'currency' => [fn (PaymentScenario $s) => $s->paidAnswer(['CoinId' => 2]), 'currency'],
        'operation' => [fn (PaymentScenario $s) => $s->paidAnswer([], ['Operation' => 'ChargeAndCreateToken']), 'operation'],
    ]);

    it('alerts once however many times the page is checked', function () {
        $scenario = PaymentScenario::create($this)->withPage();
        Http::fake([CardcomFakes::RESULT => $scenario->paidAnswer(['Amount' => 1.0])]);

        verifyPage($scenario);
        verifyPage($scenario);

        Notification::assertSentToTimes($scenario->owner, PaymentAttentionNotification::class, 1);
        Http::assertSentCount(1);
    });
});

it('keeps a second charge for the same response apart and tells the business to refund it', function () {
    // The payer opened the page twice (two tabs) and paid on both.
    $scenario = PaymentScenario::create($this)->withPage();
    $first = $scenario->attempt;
    $firstAnswer = $scenario->paidAnswer();
    $scenario->withPage();
    Http::fake([CardcomFakes::RESULT => Http::sequence()
        ->pushResponse($firstAnswer)
        ->pushResponse($scenario->paidAnswer(['TranzactionId' => 180000002]))]);

    expect(app(PaymentVerifier::class)->verify($first))->toBe(PaymentAttempt::STATUS_PAID)
        ->and(verifyPage($scenario))->toBe(PaymentAttempt::STATUS_DUPLICATE_PAID);

    $payment = $scenario->payment->refresh();
    expect($payment->status)->toBe(FormPayment::STATUS_PAID)
        ->and($payment->paid_attempt_id)->toBe($first->id);
    Bus::assertDispatchedTimes(CompletePaidSubmissionJob::class, 1);
    Notification::assertSentTo(
        $scenario->owner,
        PaymentAttentionNotification::class,
        fn ($n) => $n->kind === PaymentAttentionNotification::DUPLICATE_CHARGE,
    );
});

it('pays a request that had expired when the money arrives late', function () {
    $scenario = PaymentScenario::create($this)->owing(['status' => FormPayment::STATUS_EXPIRED, 'expired_at' => now()])->withPage();
    Http::fake([CardcomFakes::RESULT => $scenario->paidAnswer()]);

    expect(verifyPage($scenario))->toBe(PaymentAttempt::STATUS_PAID)
        ->and($scenario->payment->refresh()->status)->toBe(FormPayment::STATUS_PAID);
    Bus::assertDispatched(CompletePaidSubmissionJob::class);
});

it('leaves a declined page open, because the payer may try another card', function () {
    $scenario = PaymentScenario::create($this)->withPage();
    Http::fake([CardcomFakes::RESULT => $scenario->declinedAnswer()]);

    expect(verifyPage($scenario))->toBe(PaymentAttempt::STATUS_DECLINED);

    $attempt = $scenario->attempt->refresh();
    expect($attempt->isFinal())->toBeFalse()
        ->and($attempt->last_provider_code)->toBe('tx:33')
        ->and($attempt->next_verification_at)->not->toBeNull()
        ->and($scenario->payment->refresh()->status)->toBe(FormPayment::STATUS_AWAITING);
});

it('lets a declined page go once it has closed, so its request can expire', function () {
    $scenario = PaymentScenario::create($this)->withPage();
    Http::fake([CardcomFakes::RESULT => $scenario->declinedAnswer()]);

    $this->travelTo($scenario->attempt->expires_at->copy()->addMinutes(61));

    expect(verifyPage($scenario))->toBe(PaymentAttempt::STATUS_EXPIRED)
        ->and($scenario->attempt->refresh()->isFinal())->toBeTrue()
        ->and($scenario->payment->refresh()->status)->toBe(FormPayment::STATUS_AWAITING);
});

it('checks a quiet page less and less often, and once more just after it closes', function () {
    $scenario = PaymentScenario::create($this)->withPage(['verification_count' => 9, 'expires_at' => now()->addDays(3)]);
    Http::fake([CardcomFakes::RESULT => $scenario->pendingAnswer()]);

    verifyPage($scenario);
    $attempt = $scenario->attempt->refresh();
    // Past the end of the backoff the gap stays at its longest; it never
    // shrinks back.
    expect((int) round(now()->diffInMinutes($attempt->next_verification_at)))->toBe(360);

    $this->travelTo($attempt->expires_at->copy()->addMinutes(-10));
    verifyPage($scenario);
    $closing = $attempt->expires_at->copy()->addMinutes(61);
    expect($scenario->attempt->refresh()->next_verification_at->toIso8601String())->toBe($closing->toIso8601String());
});

it('waits on a page nobody has paid yet, then lets it expire', function () {
    $scenario = PaymentScenario::create($this)->withPage();
    Http::fake([CardcomFakes::RESULT => $scenario->pendingAnswer()]);

    expect(verifyPage($scenario))->toBe(PaymentAttempt::STATUS_OPEN)
        ->and($scenario->attempt->refresh()->verification_count)->toBe(1);

    $this->travelTo($scenario->attempt->expires_at->copy()->addMinutes(61));

    expect(verifyPage($scenario))->toBe(PaymentAttempt::STATUS_EXPIRED)
        ->and($scenario->payment->refresh()->status)->toBe(FormPayment::STATUS_AWAITING);
});

it('marks the terminal broken when Cardcom refuses the API name, and keeps the page to check again', function () {
    $scenario = PaymentScenario::create($this)->withPage();
    Http::fake([CardcomFakes::RESULT => CardcomFakes::wrongApiName()]);

    expect(verifyPage($scenario))->toBe(PaymentAttempt::STATUS_OPEN)
        ->and($scenario->connection->refresh()->status)->toBe(PaymentConnection::STATUS_INVALID)
        ->and($scenario->attempt->refresh()->isFinal())->toBeFalse();
});

it('retries when Cardcom cannot answer', function () {
    $scenario = PaymentScenario::create($this)->withPage();
    Http::fake([CardcomFakes::RESULT => Http::response('', 503)]);

    expect(verifyPage($scenario))->toBe(PaymentAttempt::STATUS_OPEN)
        ->and($scenario->attempt->refresh()->next_verification_at)->not->toBeNull()
        ->and($scenario->payment->refresh()->status)->toBe(FormPayment::STATUS_AWAITING);
});

it('does not ask Cardcom again about a page it already settled', function () {
    $scenario = PaymentScenario::create($this)->withPage(['status' => PaymentAttempt::STATUS_PAID]);
    Http::fake();

    expect(verifyPage($scenario))->toBe(PaymentAttempt::STATUS_PAID);
    Http::assertNothingSent();
});

it('still verifies pages on a disconnected terminal during its grace period', function () {
    $scenario = PaymentScenario::create($this)->withPage();
    $scenario->connection->forceFill([
        'status' => PaymentConnection::STATUS_REVOKED,
        'revoked_at' => now(),
    ])->save();
    Http::fake([CardcomFakes::RESULT => $scenario->paidAnswer()]);

    expect(verifyPage($scenario))->toBe(PaymentAttempt::STATUS_PAID);
});
