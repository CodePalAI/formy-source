<?php

use App\Models\Payments\FormPayment;
use App\Models\Payments\PaymentAttempt;
use App\Models\Payments\PaymentConnection;
use App\Notifications\Payments\PaymentAttentionNotification;
use App\Service\Payments\PaymentCheckout;
use App\Service\Payments\PaymentFlowException;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Tests\Helpers\CardcomFakes;
use Tests\Helpers\PaymentScenario;

/*
|--------------------------------------------------------------------------
| Opening a payment page
|--------------------------------------------------------------------------
|
| For a response that owes money, Formy asks Cardcom for a hosted page with
| the amount frozen when the response was stored. Nothing the browser sends
| changes the amount. One payer clicking twice gets one page.
|
*/

const CHECKOUT_LP_ID = '9b2f7c1e-3d4a-4b5c-8d6e-7f8091a2b3c4';

beforeEach(function () {
    PaymentScenario::enable();
    Http::preventStrayRequests();
    Notification::fake();
});

function startCheckout(PaymentScenario $scenario): array
{
    return app(PaymentCheckout::class)->start($scenario->payment, $scenario->form->refresh());
}

function expectFlowRefusal(Closure $start, string $code): void
{
    try {
        $start();
    } catch (PaymentFlowException $e) {
        expect($e->flowCode)->toBe($code);

        return;
    }

    test()->fail("Expected the payment flow to refuse with {$code}.");
}

it('opens a Cardcom page for exactly the amount the response owes', function () {
    $scenario = PaymentScenario::create($this)->owing();
    Http::fake([CardcomFakes::CREATE => CardcomFakes::created(CHECKOUT_LP_ID)]);

    $result = startCheckout($scenario);

    $attempt = $scenario->payment->attempts()->sole();
    expect($result['reused'])->toBeFalse()
        ->and($result['redirect_url'])->toStartWith('https://secure.cardcom.solutions/')
        ->and($attempt->status)->toBe(PaymentAttempt::STATUS_OPEN)
        ->and($attempt->provider_session_id)->toBe(CHECKOUT_LP_ID)
        ->and($attempt->amount_minor)->toBe(18000)
        ->and($attempt->next_verification_at)->not->toBeNull();

    $shareUrl = $scenario->form->share_url;
    Http::assertSent(function (HttpRequest $request) use ($attempt, $scenario, $shareUrl) {
        $webhookPrefix = 'https://formy.test/api/payments/webhooks/cardcom/';

        return $request->url() === CardcomFakes::CREATE
            && $request['TerminalNumber'] === (int) PaymentScenario::TERMINAL
            && $request['ApiName'] === 'formyApi01'
            && $request['Amount'] === 180.0
            && $request['ISOCoinId'] === 1
            && $request['Language'] === 'he'
            && $request['ReturnValue'] === $attempt->public_id
            && $request['ProductName'] === 'סדנת קרמיקה'
            && $request['AdvancedDefinition']['MaxNumOfPayments'] === 3
            && $request['SuccessRedirectUrl'] === $shareUrl.'?payment='.$scenario->token.'&r=success'
            && $request['FailedRedirectUrl'] === $shareUrl.'?payment='.$scenario->token.'&r=failed'
            && str_starts_with($request['WebHookUrl'], $webhookPrefix)
            && hash('sha256', substr($request['WebHookUrl'], strlen($webhookPrefix))) === $attempt->webhook_token_hash
            && $request['UIDefinition']['CardOwnerNameValue'] === 'דנה כהן'
            && !isset($request['Document']);
    });
});

it('charges the amount frozen with the response, even after the owner changes the price', function () {
    $scenario = PaymentScenario::create($this)->owing();
    $properties = $scenario->form->properties;
    $properties[3]['amount'] = '999';
    $scenario->form->forceFill(['properties' => $properties])->save();
    Http::fake([CardcomFakes::CREATE => CardcomFakes::created(CHECKOUT_LP_ID)]);

    startCheckout($scenario);

    Http::assertSent(fn (HttpRequest $request) => $request['Amount'] === 180.0);
});

it('asks Cardcom to issue the document to the name the respondent gave', function () {
    $scenario = PaymentScenario::create($this, ['document' => [
        'mode' => 'cardcom', 'name_field_id' => 'name', 'email_field_id' => 'email',
    ]])->owing(['document_mode' => FormPayment::DOCUMENT_PROVIDER]);
    Http::fake([CardcomFakes::CREATE => CardcomFakes::created(CHECKOUT_LP_ID)]);

    startCheckout($scenario);

    Http::assertSent(fn (HttpRequest $request) => $request['Document']['Name'] === 'דנה כהן'
        && $request['Document']['Email'] === 'dana@example.test'
        && $request['Document']['IsSendByEmail'] === true
        && $request['Document']['Products'][0]['UnitCost'] === 180.0);
});

it('gives a payer who clicks twice the same page', function () {
    $scenario = PaymentScenario::create($this)->owing();
    Http::fake([CardcomFakes::CREATE => CardcomFakes::created(CHECKOUT_LP_ID)]);

    $first = startCheckout($scenario);
    $second = startCheckout($scenario);

    expect($second)->toBe(['redirect_url' => $first['redirect_url'], 'reused' => true]);
    Http::assertSentCount(1);
});

it('opens a new page once the short reuse window has passed', function () {
    $scenario = PaymentScenario::create($this)->owing();
    Http::fake([CardcomFakes::CREATE => Http::sequence()
        ->pushResponse(CardcomFakes::created(CHECKOUT_LP_ID))
        ->pushResponse(CardcomFakes::created('0d5e6f70-8192-4a3b-9c4d-5e6f708192a3'))]);

    startCheckout($scenario);
    $this->travel(31)->seconds();
    $second = startCheckout($scenario);

    expect($second['reused'])->toBeFalse()
        ->and($scenario->payment->attempts()->count())->toBe(2);
});

it('refuses a response that can no longer be paid', function (array $state) {
    $scenario = PaymentScenario::create($this)->owing($state);
    Http::fake();

    expectFlowRefusal(fn () => startCheckout($scenario), PaymentFlowException::NOT_PAYABLE);
    Http::assertNothingSent();
})->with([
    'paid' => [['status' => FormPayment::STATUS_PAID, 'paid_at' => now()]],
    'cancelled' => [['status' => FormPayment::STATUS_CANCELLED, 'cancelled_at' => now()]],
    'link expired' => [['resume_expires_at' => now()->subMinute()]],
]);

it('pauses every payment while the kill switch is off', function () {
    $scenario = PaymentScenario::create($this)->owing();
    config(['payments.cardcom.enabled' => false]);
    Http::fake();

    expectFlowRefusal(fn () => startCheckout($scenario), PaymentFlowException::PAUSED);
    Http::assertNothingSent();
});

it('lets an accepted response be paid after the plan or the launch switch changes', function () {
    $scenario = PaymentScenario::create($this)->owing();
    config(['payments.cardcom.customers_enabled' => false]);
    Http::fake([CardcomFakes::CREATE => CardcomFakes::created(CHECKOUT_LP_ID)]);

    expect(startCheckout($scenario)['reused'])->toBeFalse();
});

it('stops when the terminal no longer works, and tells the business', function () {
    $scenario = PaymentScenario::create($this)->owing();
    $scenario->connection->forceFill(['status' => PaymentConnection::STATUS_INVALID])->save();
    Http::fake();

    expectFlowRefusal(fn () => startCheckout($scenario), PaymentFlowException::UNAVAILABLE);
    Http::assertNothingSent();
    Notification::assertSentTo(
        $scenario->owner,
        PaymentAttentionNotification::class,
        fn ($n) => $n->kind === PaymentAttentionNotification::FORM_UNAVAILABLE,
    );
});

it('marks the terminal broken when Cardcom refuses its API name', function () {
    $scenario = PaymentScenario::create($this)->owing();
    Http::fake([CardcomFakes::CREATE => CardcomFakes::wrongApiName()]);

    expectFlowRefusal(fn () => startCheckout($scenario), PaymentFlowException::UNAVAILABLE);

    expect($scenario->connection->refresh()->status)->toBe(PaymentConnection::STATUS_INVALID)
        ->and($scenario->connection->last_error_code)->toBe('wrong_api_name')
        ->and($scenario->payment->attempts()->sole()->status)->toBe(PaymentAttempt::STATUS_ERROR);
});

it('tells the business when the key belongs to another terminal', function () {
    $scenario = PaymentScenario::create($this)->owing();
    Http::fake([CardcomFakes::CREATE => CardcomFakes::notLinked()]);

    expectFlowRefusal(fn () => startCheckout($scenario), PaymentFlowException::UNAVAILABLE);

    expect($scenario->connection->refresh())
        ->status->toBe(PaymentConnection::STATUS_INVALID)
        ->last_error_code->toBe('api_name_not_on_terminal');
});

it('asks the payer to try again when Cardcom is down', function () {
    $scenario = PaymentScenario::create($this)->owing();
    Http::fake([CardcomFakes::CREATE => Http::response('', 503)]);

    expectFlowRefusal(fn () => startCheckout($scenario), PaymentFlowException::PROVIDER_UNAVAILABLE);

    expect($scenario->payment->attempts()->sole()->status)->toBe(PaymentAttempt::STATUS_ERROR)
        ->and($scenario->payment->refresh()->status)->toBe(FormPayment::STATUS_AWAITING);
});

it('caps the pages one response may open', function () {
    config(['payments.cardcom.max_attempts_per_hour' => 2, 'payments.cardcom.checkout_reuse_seconds' => 1]);
    $scenario = PaymentScenario::create($this)->owing();
    Http::fake([CardcomFakes::CREATE => Http::sequence()
        ->pushResponse(CardcomFakes::created(CHECKOUT_LP_ID))
        ->pushResponse(CardcomFakes::created('0d5e6f70-8192-4a3b-9c4d-5e6f708192a3'))]);

    startCheckout($scenario);
    $this->travel(2)->seconds();
    startCheckout($scenario);
    $this->travel(2)->seconds();

    expectFlowRefusal(fn () => startCheckout($scenario), PaymentFlowException::ATTEMPTS_EXHAUSTED);
    Http::assertSentCount(2);
});

it('never sends what the respondent typed to the shared test terminal', function () {
    $scenario = PaymentScenario::create($this)->owing();
    $scenario->connection->forceFill([
        'account_identifier' => '1000',
        'environment' => PaymentConnection::ENVIRONMENT_TEST,
    ])->save();
    Http::fake([CardcomFakes::CREATE => CardcomFakes::created(CHECKOUT_LP_ID)]);

    startCheckout($scenario);

    Http::assertSent(fn (HttpRequest $request) => !isset($request['UIDefinition']) && $request['TerminalNumber'] === 1000);
});
