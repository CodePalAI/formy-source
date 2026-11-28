<?php

use App\Jobs\Payments\CompletePaidSubmissionJob;
use App\Jobs\Payments\VerifyPaymentAttemptJob;
use App\Models\Payments\FormPayment;
use App\Models\Payments\PaymentAttempt;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Tests\Helpers\CardcomFakes;
use Tests\Helpers\PaymentScenario;

/*
|--------------------------------------------------------------------------
| The payer's side, and Cardcom's webhook
|--------------------------------------------------------------------------
|
| A respondent reaches their payment with the token they got on submitting.
| The token is the only key; a wrong one, or one for another form, finds
| nothing. Cardcom's webhook is unsigned, so it only nudges a check with
| Cardcom; it answers every caller the same.
|
*/

const ENDPOINT_LP_ID = '7a1d2c3b-4e5f-4a6b-9c8d-0e1f2a3b4c5d';

beforeEach(function () {
    PaymentScenario::enable();
    Http::preventStrayRequests();
    Notification::fake();
    $this->withoutMiddleware(ThrottleRequests::class);
});

function paymentUrl(PaymentScenario $scenario, string $suffix = '', ?string $token = null): string
{
    return '/forms/'.$scenario->form->slug.'/payments/'.($token ?? $scenario->token).$suffix;
}

describe('the payment status', function () {
    it('shows what the response owes, without who it is for or any secret', function () {
        $scenario = PaymentScenario::create($this)->owing();

        $response = $this->getJson(paymentUrl($scenario))
            ->assertOk()
            ->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('status', FormPayment::STATUS_AWAITING)
            ->assertJsonPath('amount_minor', 18000)
            ->assertJsonPath('currency', 'ILS')
            ->assertJsonPath('max_installments', 3)
            ->assertJsonPath('product_name', 'סדנת קרמיקה')
            ->assertJsonPath('can_pay', true)
            ->assertJsonPath('form.title', 'סדנת קרמיקה');

        $body = $response->getContent();
        expect($body)->not->toContain('formyApi01')
            ->not->toContain($scenario->connection->public_id)
            ->not->toContain(PaymentScenario::TERMINAL)
            ->not->toContain('dana@example.test')
            ->and($response->json())->not->toHaveKeys(['paid', 'ending', 'form.properties']);
    });

    it('finds nothing with a wrong token or another form\'s', function () {
        $scenario = PaymentScenario::create($this)->owing();
        $other = $this->createForm($scenario->owner, $scenario->workspace);

        $this->getJson(paymentUrl($scenario, '', str_repeat('x', 43)))->assertNotFound();
        $this->getJson('/forms/'.$other->slug.'/payments/'.$scenario->token)->assertNotFound();
        $this->getJson(paymentUrl($scenario, '', 'short'))->assertNotFound();
    });

    it('shows the receipt and the form\'s ending once paid', function () {
        $scenario = PaymentScenario::create($this)->withPage();
        Bus::fake([CompletePaidSubmissionJob::class]);
        Http::fake([CardcomFakes::RESULT => $scenario->paidAnswer([], [
            'DocumentInfo' => ['ResponseCode' => 0, 'DocumentType' => 'Receipt', 'DocumentNumber' => 77, 'DocumentUrl' => 'https://secure.cardcom.solutions/doc/77'],
        ])]);

        $this->postJson(paymentUrl($scenario, '/verify'))
            ->assertOk()
            ->assertJsonPath('status', FormPayment::STATUS_PAID)
            ->assertJsonPath('can_pay', false)
            ->assertJsonPath('paid.card_last4', '0008')
            ->assertJsonPath('paid.installments', 1)
            ->assertJsonPath('paid.transaction_id', fn ($id) => is_string($id) && $id !== '')
            ->assertJsonPath('paid.document_number', '77')
            ->assertJsonPath('paid.document_url', 'https://secure.cardcom.solutions/doc/77')
            ->assertJsonStructure([
                'form' => ['border_radius'],
                'ending' => ['submitted_text', 're_fillable', 'success_template', 'success_cta_text', 'success_cta_url'],
            ]);
    });

    it('still answers after the form was closed', function () {
        $scenario = PaymentScenario::create($this)->owing();
        $scenario->form->forceFill(['visibility' => 'closed'])->save();

        $this->getJson(paymentUrl($scenario))->assertOk()->assertJsonPath('can_pay', true);
    });
});

describe('opening the payment page', function () {
    it('sends the payer to Cardcom', function () {
        $scenario = PaymentScenario::create($this)->owing();
        Http::fake([CardcomFakes::CREATE => CardcomFakes::created(ENDPOINT_LP_ID)]);

        $this->postJson(paymentUrl($scenario, '/checkout'), ['amount' => 1])
            ->assertOk()
            ->assertJsonPath('redirect_url', fn (string $url) => str_starts_with($url, 'https://secure.cardcom.solutions/'));

        expect($scenario->payment->attempts()->sole()->amount_minor)->toBe(18000);
    });

    it('brings a payer who paid in a tab of their own back to a page that says so', function () {
        $scenario = PaymentScenario::create($this)->owing();
        Http::fake([CardcomFakes::CREATE => Http::sequence([
            CardcomFakes::created(ENDPOINT_LP_ID),
            CardcomFakes::created('8b2e3d4c-5f60-4b7c-8d9e-1f2a3b4c5d6e'),
        ])]);

        $this->postJson(paymentUrl($scenario, '/checkout'), ['new_tab' => true])->assertOk();
        $scenario = $scenario->another();
        $this->postJson(paymentUrl($scenario, '/checkout'))->assertOk();

        $sent = collect(Http::recorded())->map(fn ($pair) => $pair[0]['SuccessRedirectUrl'] ?? null)->filter()->values();
        expect($sent)->toHaveCount(2)
            ->and($sent[0])->toContain('r=success&tab=1')
            ->and($sent[1])->toEndWith('r=success');
    });

    it('explains, in the payer\'s words, why it cannot', function () {
        $scenario = PaymentScenario::create($this)->owing(['status' => FormPayment::STATUS_PAID, 'paid_at' => now()]);

        $this->postJson(paymentUrl($scenario, '/checkout'))
            ->assertStatus(409)
            ->assertJsonPath('code', 'payment_not_payable')
            ->assertJsonPath('message', trans('messages.payments.respondent.payment_not_payable'));

        config(['payments.cardcom.enabled' => false]);
        $scenario = $scenario->another();
        $this->postJson(paymentUrl($scenario, '/checkout'))
            ->assertStatus(503)
            ->assertJsonPath('code', 'payment_paused');
    });
});

describe('Cardcom\'s webhook', function () {
    function webhookUrl(string $token): string
    {
        return '/payments/webhooks/cardcom/'.$token;
    }

    it('asks Cardcom about the page it names, and trusts nothing in its body', function () {
        Bus::fake([VerifyPaymentAttemptJob::class]);
        $scenario = PaymentScenario::create($this)->withPage();

        $this->postJson(webhookUrl($scenario->webhookToken), [
            'LowProfileId' => $scenario->attempt->provider_session_id,
            'ResponseCode' => 0,
            'TranzactionInfo' => ['Amount' => 180],
        ])->assertOk()->assertSeeText('OK');

        Bus::assertDispatched(VerifyPaymentAttemptJob::class, fn ($job) => $job->attemptId === $scenario->attempt->id);
        $attempt = $scenario->attempt->refresh();
        expect($attempt->webhook_count)->toBe(1)
            ->and($attempt->webhook_received_at)->not->toBeNull()
            ->and($attempt->status)->toBe(PaymentAttempt::STATUS_OPEN)
            ->and($scenario->payment->refresh()->status)->toBe(FormPayment::STATUS_AWAITING);
    });

    it('marks the response paid only after Cardcom confirms it', function () {
        Bus::fake([CompletePaidSubmissionJob::class]);
        $scenario = PaymentScenario::create($this)->withPage();
        Http::fake([CardcomFakes::RESULT => $scenario->paidAnswer()]);

        $this->postJson(webhookUrl($scenario->webhookToken))->assertOk();

        expect($scenario->payment->refresh()->status)->toBe(FormPayment::STATUS_PAID);
        Http::assertSentCount(1);
    });

    it('answers an unknown address the same way, and checks nothing', function () {
        Bus::fake([VerifyPaymentAttemptJob::class]);

        $this->postJson(webhookUrl(str_repeat('a', 43)))->assertOk()->assertSeeText('OK');
        $this->get(webhookUrl(str_repeat('b', 43)))->assertOk();

        Bus::assertNotDispatched(VerifyPaymentAttemptJob::class);
    });

    it('does not check a page that is already settled', function () {
        Bus::fake([VerifyPaymentAttemptJob::class]);
        $scenario = PaymentScenario::create($this)->withPage(['status' => PaymentAttempt::STATUS_PAID]);

        $this->postJson(webhookUrl($scenario->webhookToken))->assertOk();

        Bus::assertNotDispatched(VerifyPaymentAttemptJob::class);
    });

    it('needs no session or cookies', function () {
        $scenario = PaymentScenario::create($this)->withPage(['status' => PaymentAttempt::STATUS_PAID]);

        $response = $this->call('POST', webhookUrl($scenario->webhookToken), [], [], [], ['CONTENT_TYPE' => 'application/x-www-form-urlencoded']);

        $response->assertOk();
        expect($response->headers->getCookies())->toBe([]);
    });
});
