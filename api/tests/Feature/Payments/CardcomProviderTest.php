<?php

use App\Models\Payments\PaymentAttempt;
use App\Models\Payments\PaymentConnection;
use App\Service\Payments\Providers\Cardcom\CardcomClient;
use App\Service\Payments\Providers\Cardcom\CardcomProvider;
use App\Service\Payments\Providers\CheckoutRequest;
use App\Service\Payments\Providers\ConnectionDraft;
use App\Service\Payments\Providers\CredentialCheck;
use App\Service\Payments\Providers\InvalidConnectionInputException;
use App\Service\Payments\Providers\PaymentProviderException;
use App\Service\Payments\Providers\ProviderResult;
use Illuminate\Http\Client\Request;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Tests\Helpers\CardcomFakes;

/*
|--------------------------------------------------------------------------
| Cardcom provider, against recorded Cardcom answers
|--------------------------------------------------------------------------
|
| Every request is faked; nothing here reaches Cardcom. The fixtures are live
| captures from the public test terminal where a script could produce them,
| and schema-derived where Cardcom's page requires a person (paid results).
|
*/

beforeEach(function () {
    Http::preventStrayRequests();
    config([
        'payments.cardcom.base_url' => CardcomClient::DEFAULT_BASE_URL,
        'payments.cardcom.webhook_base_url' => 'https://formy.test/api',
        'app.front_url' => 'https://formy.test',
    ]);
});

function cardcomProvider(): CardcomProvider
{
    return app(CardcomProvider::class);
}

function cardcomDraft(string $terminal = '123456', string $apiName = 'shop-api-name'): ConnectionDraft
{
    return new ConnectionDraft('cardcom', $terminal, ['api_name' => $apiName]);
}

function cardcomCheckoutRequest(array $overrides = []): CheckoutRequest
{
    return new CheckoutRequest(...array_replace([
        'reference' => 'pa_reference',
        'amountMinor' => 18050,
        'currency' => 'ILS',
        'maxInstallments' => 3,
        'productName' => 'סדנת קרמיקה',
        'successUrl' => 'https://formy.test/forms/workshop?payment=tok&r=success',
        'failureUrl' => 'https://formy.test/forms/workshop?payment=tok&r=failed',
        'cancelUrl' => 'https://formy.test/forms/workshop?payment=tok&r=cancelled',
        'webhookUrl' => 'https://formy.test/api/payments/webhooks/cardcom/secret',
        'issueDocument' => false,
        'payer' => ['name' => 'דנה כהן', 'email' => 'dana@example.test', 'phone' => '0501234567'],
    ], $overrides));
}

function cardcomAttempt(PaymentConnection $connection): PaymentAttempt
{
    return new PaymentAttempt([
        'public_id' => 'att_fixture_return_value',
        'provider_session_id' => '2c61a9b2-d432-45f0-b7ac-cbae4fc0a29c',
    ]);
}

describe('connect form input', function () {
    it('normalizes a terminal number and an API name', function () {
        $draft = cardcomProvider()->draftFromInput(['terminal_number' => ' 0001000 ', 'api_name' => ' cardtest26 ']);

        expect($draft->accountIdentifier)->toBe('1000')
            ->and($draft->credential('api_name'))->toBe('cardtest26');
    });

    it('refuses input that cannot be Cardcom credentials', function (array $input, string $field, string $reason) {
        expect(fn () => cardcomProvider()->draftFromInput($input))
            ->toThrow(fn (InvalidConnectionInputException $e) => expect([$e->field, $e->reason])->toBe([$field, $reason]));
    })->with([
        [['terminal_number' => '', 'api_name' => 'x'], 'terminal_number', 'required'],
        [['terminal_number' => '12a4', 'api_name' => 'x'], 'terminal_number', 'format'],
        [['terminal_number' => '0', 'api_name' => 'x'], 'terminal_number', 'format'],
        [['terminal_number' => '1234567890', 'api_name' => 'x'], 'terminal_number', 'format'],
        [['terminal_number' => '1000', 'api_name' => ''], 'api_name', 'required'],
        [['terminal_number' => '1000', 'api_name' => 'has space'], 'api_name', 'format'],
        [['terminal_number' => '1000', 'api_name' => 'שם'], 'api_name', 'format'],
    ]);

    it('keeps the API name out of a dumped draft', function () {
        expect(print_r(cardcomDraft(apiName: 'very-secret-name'), true))->not->toContain('very-secret-name');
    });
});

describe('checking credentials when connecting', function () {
    it('passes when a page can be created and read back', function () {
        Http::fake([
            CardcomFakes::CREATE => CardcomFakes::created('5f0c3a62-6e0b-4a4f-9d1e-3d9a3b8d1a11'),
            CardcomFakes::RESULT => CardcomFakes::pending('5f0c3a62-6e0b-4a4f-9d1e-3d9a3b8d1a11', 'formy-connection-check', 123456),
        ]);

        expect(cardcomProvider()->checkCredentials(cardcomDraft())->passed())->toBeTrue();

        Http::assertSent(fn (Request $request) => $request->url() === CardcomFakes::CREATE
            && $request['TerminalNumber'] === 123456
            && $request['ApiName'] === 'shop-api-name'
            && $request['Amount'] === 1
            && $request['ISOCoinId'] === 1
            && $request['WebHookUrl'] === 'https://formy.test/api/payments/webhooks/cardcom/connection-check');
        Http::assertSent(fn (Request $request) => $request->url() === CardcomFakes::RESULT
            && $request['LowProfileId'] === '5f0c3a62-6e0b-4a4f-9d1e-3d9a3b8d1a11');
    });

    it('names a wrong API name and one that is not on the terminal apart', function (Closure $answer, string $reason, string $code) {
        Http::fake([CardcomFakes::CREATE => $answer()]);

        $check = cardcomProvider()->checkCredentials(cardcomDraft());

        expect($check->outcome)->toBe(CredentialCheck::INVALID)
            ->and($check->reason)->toBe($reason)
            ->and($check->providerCode)->toBe($code);
        Http::assertSentCount(1);
    })->with([
        'wrong API name' => [fn () => CardcomFakes::wrongApiName(), 'wrong_api_name', '603'],
        'API name not on this terminal' => [fn () => CardcomFakes::notLinked(), 'api_name_not_on_terminal', '614'],
    ]);

    it('is inconclusive, not invalid, when Cardcom cannot be reached', function () {
        Http::fake([CardcomFakes::CREATE => Http::failedConnection('timed out')]);

        $check = cardcomProvider()->checkCredentials(cardcomDraft());

        expect($check->outcome)->toBe(CredentialCheck::INCONCLUSIVE)
            ->and($check->reason)->toBe('network');
        Http::assertSentCount(1);
    });

    it('is inconclusive when Cardcom answers with a server error', function () {
        Http::fake([CardcomFakes::CREATE => Http::response('upstream', 502)]);

        expect(cardcomProvider()->checkCredentials(cardcomDraft())->outcome)->toBe(CredentialCheck::INCONCLUSIVE);
    });

    it('is inconclusive, not wrong credentials, when Cardcom refuses with a code it has not documented', function () {
        // Seen live: 605 with HTTP 401 for working test credentials, gone minutes later.
        Http::fake([CardcomFakes::CREATE => Http::response(['ResponseCode' => 605, 'Description' => 'שגיאה'], 401)]);

        $check = cardcomProvider()->checkCredentials(cardcomDraft());

        expect([$check->outcome, $check->reason, $check->providerCode])
            ->toBe([CredentialCheck::INCONCLUSIVE, 'provider_unavailable', '605']);
    });

    it('refuses a terminal that cannot create payment pages', function () {
        Http::fake([CardcomFakes::CREATE => Http::response(['ResponseCode' => 5033, 'Description' => 'מודול לא פעיל'])]);

        $check = cardcomProvider()->checkCredentials(cardcomDraft());

        expect($check->outcome)->toBe(CredentialCheck::INVALID)
            ->and($check->reason)->toBe('create_rejected')
            ->and($check->providerCode)->toBe('5033');
    });
});

describe('the daily health check', function () {
    it('asks about a page that cannot exist and creates nothing', function () {
        Http::fake([CardcomFakes::RESULT => CardcomFakes::response('get-lp-result-not-found')]);
        $connection = PaymentConnection::factory()->create();

        expect(cardcomProvider()->healthCheck($connection)->passed())->toBeTrue();
        Http::assertNotSent(fn (Request $request) => $request->url() === CardcomFakes::CREATE);
    });

    it('notices credentials that stopped working', function () {
        Http::fake([CardcomFakes::RESULT => CardcomFakes::wrongApiName()]);
        $connection = PaymentConnection::factory()->create();

        expect(cardcomProvider()->healthCheck($connection)->rejected())->toBeTrue();
    });

    it('leaves a working connection alone when Cardcom refuses with an undocumented code', function () {
        Http::fake([CardcomFakes::RESULT => Http::response(['ResponseCode' => 605], 401)]);
        $connection = PaymentConnection::factory()->create();

        expect(cardcomProvider()->healthCheck($connection)->outcome)->toBe(CredentialCheck::INCONCLUSIVE);
    });
});

describe('creating a payment page', function () {
    it('asks for the server amount in shekels with installments and the payer prefilled', function () {
        Http::fake([CardcomFakes::CREATE => CardcomFakes::created('5f0c3a62-6e0b-4a4f-9d1e-3d9a3b8d1a11')]);
        $connection = PaymentConnection::factory()->create(['account_identifier' => '123456']);

        $session = cardcomProvider()->createCheckout($connection, cardcomCheckoutRequest());

        expect($session->sessionId)->toBe('5f0c3a62-6e0b-4a4f-9d1e-3d9a3b8d1a11')
            ->and($session->url)->toStartWith('https://secure.cardcom.solutions/')
            ->and($session->expiresAt->greaterThan(now()->addHours(23)))->toBeTrue();

        Http::assertSent(fn (Request $request) => $request['Amount'] === 180.5
            && $request['ISOCoinId'] === 1
            && $request['Language'] === 'he'
            && $request['ReturnValue'] === 'pa_reference'
            && $request['AdvancedDefinition'] === ['MinNumOfPayments' => 1, 'MaxNumOfPayments' => 3]
            && $request['UIDefinition'] === [
                'CardOwnerNameValue' => 'דנה כהן',
                'CardOwnerEmailValue' => 'dana@example.test',
                'CardOwnerPhoneValue' => '0501234567',
            ]
            && !isset($request['Document']));
    });

    it('never sends what a respondent typed to the shared test terminal', function () {
        Http::fake([CardcomFakes::CREATE => CardcomFakes::created('5f0c3a62-6e0b-4a4f-9d1e-3d9a3b8d1a11')]);
        $connection = PaymentConnection::factory()->testTerminal()->create();

        cardcomProvider()->createCheckout($connection, cardcomCheckoutRequest(['issueDocument' => true]));

        Http::assertSent(function (Request $request) {
            $body = json_encode($request->data(), JSON_UNESCAPED_UNICODE);

            return !isset($request['UIDefinition'])
                && $request['Document']['Name'] === 'לקוח'
                && $request['Document']['IsSendByEmail'] === false
                && !str_contains($body, 'דנה')
                && !str_contains($body, 'dana@example.test')
                && !str_contains($body, '0501234567');
        });
    });

    it('asks Cardcom to issue the document when the form says so', function () {
        Http::fake([CardcomFakes::CREATE => CardcomFakes::created('5f0c3a62-6e0b-4a4f-9d1e-3d9a3b8d1a11')]);
        $connection = PaymentConnection::factory()->create();

        cardcomProvider()->createCheckout($connection, cardcomCheckoutRequest([
            'issueDocument' => true,
            'payer' => ['name' => 'דנה כהן', 'email' => 'dana@example.test', 'phone' => '0501234567', 'tax_id' => '515555555'],
        ]));

        Http::assertSent(fn (Request $request) => $request['Document'] === [
            'Name' => 'דנה כהן',
            'TaxId' => '515555555',
            'Email' => 'dana@example.test',
            'Mobile' => '0501234567',
            'IsSendByEmail' => true,
            'DocumentTypeToCreate' => 'Auto',
            'IsAllowEditDocument' => true,
            'Language' => 'he',
            'Products' => [['Description' => 'סדנת קרמיקה', 'UnitCost' => 180.5, 'Quantity' => 1]],
        ]);
    });

    it('refuses what Cardcom itself would wrongly accept', function (array $overrides) {
        Http::fake();
        $connection = PaymentConnection::factory()->create();

        expect(fn () => cardcomProvider()->createCheckout($connection, cardcomCheckoutRequest($overrides)))
            ->toThrow(fn (PaymentProviderException $e) => expect($e->reason)->toBe('invalid_request'));
        Http::assertNothingSent();
    })->with([
        'zero amount' => [['amountMinor' => 0]],
        'below the minimum' => [['amountMinor' => 99]],
        'above the maximum' => [['amountMinor' => 5_000_001]],
        'another currency' => [['currency' => 'USD']],
        'too many installments' => [['maxInstallments' => 13]],
        'no installments' => [['maxInstallments' => 0]],
        'a long reference' => [['reference' => str_repeat('r', 251)]],
        'a long return URL' => [['successUrl' => 'https://formy.test/'.str_repeat('a', 500)]],
        'not a web URL' => [['webhookUrl' => 'javascript:alert(1)']],
    ]);

    it('never retries creating a page', function () {
        Http::fake([CardcomFakes::CREATE => Http::failedConnection('timed out')]);
        $connection = PaymentConnection::factory()->create();

        expect(fn () => cardcomProvider()->createCheckout($connection, cardcomCheckoutRequest()))
            ->toThrow(fn (PaymentProviderException $e) => expect($e->reason)->toBe('network'));
        Http::assertSentCount(1);
    });

    it('refuses to send the payer anywhere but Cardcom', function (string $url) {
        Http::fake([CardcomFakes::CREATE => CardcomFakes::created('5f0c3a62-6e0b-4a4f-9d1e-3d9a3b8d1a11', $url)]);
        $connection = PaymentConnection::factory()->create();

        expect(fn () => cardcomProvider()->createCheckout($connection, cardcomCheckoutRequest()))
            ->toThrow(fn (PaymentProviderException $e) => expect($e->reason)->toBe('unexpected_host'));
    })->with([
        'https://evil.example/pay',
        'http://secure.cardcom.solutions/External/lowProfileClearing/1000.aspx',
        'https://secure.cardcom.solutions.evil.example/pay',
        'https://user:pass@secure.cardcom.solutions/pay',
    ]);

    it('reports credentials Cardcom no longer accepts', function () {
        Http::fake([CardcomFakes::CREATE => CardcomFakes::wrongApiName()]);
        $connection = PaymentConnection::factory()->create();

        expect(fn () => cardcomProvider()->createCheckout($connection, cardcomCheckoutRequest()))
            ->toThrow(fn (PaymentProviderException $e) => expect([$e->reason, $e->providerCode, $e->credentialReason])
                ->toBe(['invalid_credentials', '603', 'wrong_api_name']));
    });

    it('names a key that belongs to another terminal', function () {
        Http::fake([CardcomFakes::CREATE => CardcomFakes::notLinked()]);
        $connection = PaymentConnection::factory()->create();

        expect(fn () => cardcomProvider()->createCheckout($connection, cardcomCheckoutRequest()))
            ->toThrow(fn (PaymentProviderException $e) => expect([$e->reason, $e->providerCode, $e->credentialReason])
                ->toBe(['invalid_credentials', '614', 'api_name_not_on_terminal']));
    });

    it('reports an undocumented refusal as Cardcom being unavailable, not as wrong credentials', function () {
        Http::fake([CardcomFakes::CREATE => Http::response(['ResponseCode' => 605], 401)]);
        $connection = PaymentConnection::factory()->create();

        expect(fn () => cardcomProvider()->createCheckout($connection, cardcomCheckoutRequest()))
            ->toThrow(fn (PaymentProviderException $e) => expect([$e->reason, $e->providerCode])->toBe(['provider_unavailable', '605']));
    });
});

describe('reading a result', function () {
    it('reads a paid result without any cardholder details', function () {
        Http::fake([CardcomFakes::RESULT => CardcomFakes::response('get-lp-result-paid')]);
        $connection = PaymentConnection::factory()->testTerminal()->create();

        $result = cardcomProvider()->fetchResult($connection, cardcomAttempt($connection));

        expect($result->status)->toBe(ProviderResult::PAID)
            ->and($result->sessionId)->toBe('2c61a9b2-d432-45f0-b7ac-cbae4fc0a29c')
            ->and($result->reference)->toBe('att_fixture_return_value')
            ->and($result->accountIdentifier)->toBe('1000')
            ->and($result->operation)->toBe('ChargeOnly')
            ->and($result->transactionId)->toBe('180000001')
            ->and($result->approvalNumber)->toBe('0012345')
            ->and($result->amountMinor)->toBe(18000)
            ->and($result->currency)->toBe('ILS')
            ->and($result->installments)->toBe(1)
            ->and($result->cardLast4)->toBe('0008')
            ->and($result->cardBrand)->toBe('Visa')
            ->and($result->cardIssuer)->toBe('CAL')
            ->and($result->isForeignCard)->toBeFalse()
            ->and($result->documentNumber)->toBeNull();

        $everything = json_encode((array) $result, JSON_UNESCAPED_UNICODE);
        expect($everything)->not->toContain('payer@example.test')
            ->not->toContain('Formy Test')
            ->not->toContain('0500000000')
            ->not->toContain('000000018')
            ->not->toContain('458028');
    });

    it('reads Cardcom\'s operation in its enum spelling, whatever the case', function () {
        Http::fake([CardcomFakes::RESULT => Http::sequence()
            ->push(CardcomFakes::fixture('get-lp-result-paid', ['Operation' => 'chargeonly']))
            ->push(CardcomFakes::fixture('get-lp-result-paid', ['Operation' => 'Refund']))
            ->push(CardcomFakes::fixture('get-lp-result-paid', ['Operation' => 1]))]);
        $connection = PaymentConnection::factory()->testTerminal()->create();
        $attempt = cardcomAttempt($connection);

        expect(cardcomProvider()->fetchResult($connection, $attempt)->operation)->toBe('ChargeOnly')
            ->and(cardcomProvider()->fetchResult($connection, $attempt)->operation)->toBe('Refund')
            ->and(cardcomProvider()->fetchResult($connection, $attempt)->operation)->toBeNull();
    });

    it('reads installments, documents and foreign cards', function () {
        Http::fake([CardcomFakes::RESULT => Http::sequence()
            ->push(CardcomFakes::fixture('get-lp-result-paid-installments'))
            ->push(CardcomFakes::fixture('get-lp-result-paid-document'))
            ->push(CardcomFakes::fixture('get-lp-result-paid-foreign'))]);
        $connection = PaymentConnection::factory()->testTerminal()->create();
        $attempt = cardcomAttempt($connection);

        $installments = cardcomProvider()->fetchResult($connection, $attempt);
        $document = cardcomProvider()->fetchResult($connection, $attempt);
        $foreign = cardcomProvider()->fetchResult($connection, $attempt);

        expect([$installments->installments, $installments->firstPaymentMinor, $installments->constPaymentMinor])->toBe([3, 6000, 6000])
            ->and([$document->documentType, $document->documentNumber, $document->documentUrl])->toBe(['TaxInvoiceAndReceipt', '10234', null])
            ->and([$foreign->isForeignCard, $foreign->cardIssuer])->toBe([true, 'NonIsrael']);
    });

    it('treats a declined card as a retry on the same page, not a final answer', function () {
        Http::fake([CardcomFakes::RESULT => CardcomFakes::response('get-lp-result-declined')]);
        $connection = PaymentConnection::factory()->testTerminal()->create();

        $result = cardcomProvider()->fetchResult($connection, cardcomAttempt($connection));

        expect($result->status)->toBe(ProviderResult::DECLINED)
            ->and($result->providerCode)->toBe('tx:33')
            ->and($result->amountMinor)->toBeNull();
    });

    it('reads a page nobody has paid yet as pending', function (string $fixture) {
        Http::fake([CardcomFakes::RESULT => CardcomFakes::response($fixture)]);
        $connection = PaymentConnection::factory()->testTerminal()->create();

        expect(cardcomProvider()->fetchResult($connection, cardcomAttempt($connection))->status)->toBe(ProviderResult::PENDING);
    })->with(['get-lp-result-pending', 'get-lp-result-not-found']);

    it('never reads a hold or a refund as a payment', function (array $transaction) {
        Http::fake([CardcomFakes::RESULT => CardcomFakes::response('get-lp-result-paid', ['TranzactionInfo' => $transaction])]);
        $connection = PaymentConnection::factory()->testTerminal()->create();

        expect(cardcomProvider()->fetchResult($connection, cardcomAttempt($connection))->status)->toBe(ProviderResult::ERROR);
    })->with([
        'J5 hold' => [['ResponseCode' => 701]],
        'J2 check' => [['ResponseCode' => 700]],
        'refund' => [['IsRefund' => true]],
    ]);

    it('reports credentials that stopped working', function () {
        Http::fake([CardcomFakes::RESULT => CardcomFakes::notLinked()]);
        $connection = PaymentConnection::factory()->create();

        $result = cardcomProvider()->fetchResult($connection, cardcomAttempt($connection));

        expect([$result->status, $result->providerCode, $result->message])
            ->toBe([ProviderResult::INVALID_CREDENTIALS, '614', 'api_name_not_on_terminal']);
    });

    it('retries an undocumented refusal instead of reading it as wrong credentials', function () {
        Http::fake([CardcomFakes::RESULT => Http::response(['ResponseCode' => 605, 'Description' => 'שגיאה'], 401)]);
        $connection = PaymentConnection::factory()->create();

        $result = cardcomProvider()->fetchResult($connection, cardcomAttempt($connection));

        expect([$result->status, $result->providerCode])->toBe([ProviderResult::ERROR, '605']);
    });

    it('retries reading a result on network errors, then reports an error', function () {
        Http::fake([CardcomFakes::RESULT => Http::failedConnection('reset')]);
        $connection = PaymentConnection::factory()->create();

        $result = cardcomProvider()->fetchResult($connection, cardcomAttempt($connection));

        expect([$result->status, $result->message])->toBe([ProviderResult::ERROR, 'network']);
        Http::assertSentCount(3);
    });

    it('reports an answer that is not JSON as an error', function () {
        Http::fake([CardcomFakes::RESULT => Http::response('<html>maintenance</html>', 200)]);
        $connection = PaymentConnection::factory()->create();

        expect(cardcomProvider()->fetchResult($connection, cardcomAttempt($connection))->status)->toBe(ProviderResult::ERROR);
    });
});

describe('keeping the API name secret', function () {
    it('never writes the API name to a log line', function () {
        $logged = [];
        $reads = 0;
        Event::listen(MessageLogged::class, function (MessageLogged $event) use (&$logged) {
            $logged[] = $event->message.' '.json_encode($event->context);
        });

        Http::fake([
            CardcomFakes::CREATE => Http::sequence()
                ->push(CardcomFakes::fixture('create-success'))
                ->push(CardcomFakes::fixture('wrong-key'), 401),
            CardcomFakes::RESULT => function (Request $request) use (&$reads) {
                return ++$reads === 1
                    ? Http::response(CardcomFakes::fixture('get-lp-result-paid'))
                    : Http::failedConnection('timed out')($request);
            },
        ]);
        $connection = PaymentConnection::factory()->create(['credentials' => ['api_name' => 'super-secret-api-name']]);
        $attempt = new PaymentAttempt(['public_id' => 'pa_x', 'provider_session_id' => '2c61a9b2-d432-45f0-b7ac-cbae4fc0a29c']);

        cardcomProvider()->createCheckout($connection, cardcomCheckoutRequest());
        rescue(fn () => cardcomProvider()->createCheckout($connection, cardcomCheckoutRequest()), report: false);
        cardcomProvider()->fetchResult($connection, $attempt);
        cardcomProvider()->fetchResult($connection, $attempt);

        expect($logged)->not->toBeEmpty()
            ->and(implode("\n", $logged))->not->toContain('super-secret-api-name');
    });

    it('redacts credentials from a payload at any depth', function () {
        expect(CardcomClient::redact([
            'ApiName' => 'secret',
            'TerminalNumber' => 1000,
            'AdvancedDefinition' => ['ApiPassword' => 'secret2', 'MaxNumOfPayments' => 3],
        ]))->toBe([
            'ApiName' => '[redacted]',
            'TerminalNumber' => 1000,
            'AdvancedDefinition' => ['ApiPassword' => '[redacted]', 'MaxNumOfPayments' => 3],
        ]);
    });

    it('keeps the credentials out of a serialized connection', function () {
        $connection = PaymentConnection::factory()->create(['credentials' => ['api_name' => 'super-secret-api-name']]);

        expect(json_encode($connection->fresh()->toArray()))->not->toContain('super-secret-api-name')
            ->and((string) DB::table('payment_connections')->value('credentials'))->not->toContain('super-secret-api-name');
    });
});

it('talks only to Cardcom in production, whatever the configuration says', function () {
    config(['payments.cardcom.base_url' => 'https://evil.example']);
    app()->detectEnvironment(fn () => 'production');

    try {
        expect(app(CardcomClient::class)->baseUrl())->toBe(CardcomClient::DEFAULT_BASE_URL);
    } finally {
        app()->detectEnvironment(fn () => 'testing');
    }

    expect(app(CardcomClient::class)->baseUrl())->toBe('https://evil.example');
});
