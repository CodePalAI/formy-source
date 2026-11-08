<?php

namespace App\Service\Payments\Providers\Cardcom;

use App\Models\Payments\PaymentAttempt;
use App\Models\Payments\PaymentConnection;
use App\Service\Money\Money;
use App\Service\Payments\PaymentsAvailability;
use App\Service\Payments\Providers\CheckoutRequest;
use App\Service\Payments\Providers\CheckoutSession;
use App\Service\Payments\Providers\ConnectionDraft;
use App\Service\Payments\Providers\CredentialCheck;
use App\Service\Payments\Providers\InvalidConnectionInputException;
use App\Service\Payments\Providers\PaymentProvider;
use App\Service\Payments\Providers\PaymentProviderException;
use App\Service\Payments\Providers\ProviderCapabilities;
use App\Service\Payments\Providers\ProviderResult;
use Illuminate\Support\Str;

/**
 * Cardcom (קארדקום), API v11, hosted LowProfile page.
 *
 * The business connects its own terminal with its terminal number and API
 * name. The payer pays on Cardcom's page, so card details never reach
 * Formy. Every result is read back with GetLpResult using the business's
 * own credentials; the webhook is only ever a hint to do that sooner.
 */
class CardcomProvider implements PaymentProvider
{
    public const KEY = 'cardcom';

    /** Cardcom's ISOCoinId for shekels. */
    public const COIN_ILS = 1;

    /** UIDefinition prefill fields are capped at 50 characters. */
    private const PREFILL_MAX = 50;

    public function __construct(
        private readonly CardcomClient $client,
        private readonly CardcomResultMapper $mapper,
    ) {
    }

    public function key(): string
    {
        return self::KEY;
    }

    public function capabilities(): ProviderCapabilities
    {
        return new ProviderCapabilities(
            maxInstallments: (int) config('payments.cardcom.max_installments', 12),
            currencies: ['ILS'],
            issuesDocuments: true,
            refunds: false,
            testAccounts: array_map('intval', (array) config('payments.cardcom.test_terminals', [])),
        );
    }

    public function draftFromInput(array $input): ConnectionDraft
    {
        $terminal = trim((string) ($input['terminal_number'] ?? ''));
        $apiName = trim((string) ($input['api_name'] ?? ''));

        if ($terminal === '') {
            throw new InvalidConnectionInputException('terminal_number', 'required');
        }

        // Cardcom's TerminalNumber is an int32.
        if (preg_match('/^\d{1,9}$/', $terminal) !== 1 || (int) $terminal < 1) {
            throw new InvalidConnectionInputException('terminal_number', 'format');
        }

        if ($apiName === '') {
            throw new InvalidConnectionInputException('api_name', 'required');
        }

        if (preg_match('/^[\x21-\x7E]{1,100}$/', $apiName) !== 1) {
            throw new InvalidConnectionInputException('api_name', 'format');
        }

        return new ConnectionDraft(self::KEY, (string) (int) $terminal, ['api_name' => $apiName]);
    }

    /**
     * Creates a ₪1 page nobody will open (it expires on its own and charges
     * nothing), then reads it back. Proves the API name, that it belongs to
     * the terminal, that the terminal can create payment pages, and that
     * GetLpResult works with these credentials, which verification needs.
     */
    public function checkCredentials(ConnectionDraft $draft): CredentialCheck
    {
        $apiName = (string) $draft->credential('api_name');
        $terminal = (int) $draft->accountIdentifier;
        $home = front_url('/');

        try {
            $created = $this->client->createLowProfile([
                'TerminalNumber' => $terminal,
                'ApiName' => $apiName,
                'ReturnValue' => 'formy-connection-check',
                'Amount' => 1,
                'SuccessRedirectUrl' => $home,
                'FailedRedirectUrl' => $home,
                'WebHookUrl' => $this->webhookBaseUrl().'/payments/webhooks/cardcom/connection-check',
                'ProductName' => 'בדיקת חיבור ל-Formy',
                'Language' => 'he',
                'ISOCoinId' => self::COIN_ILS,
            ], ['purpose' => 'connection_check']);
        } catch (PaymentProviderException $e) {
            return CredentialCheck::inconclusive($e->reason);
        }

        if ($created->isCredentialFailure()) {
            return CredentialCheck::invalid(CardcomResponseCodes::credentialReason($created->code()), (string) $created->code());
        }

        if ($created->isTransient() || $created->code() === null) {
            return CredentialCheck::inconclusive('provider_unavailable', $created->code() === null ? null : (string) $created->code());
        }

        $lowProfileId = $created->body['LowProfileId'] ?? null;
        if ($created->code() !== CardcomResponseCodes::OK || !is_string($lowProfileId) || $lowProfileId === '') {
            return CredentialCheck::invalid('create_rejected', (string) $created->code());
        }

        try {
            $result = $this->client->getLpResult($terminal, $apiName, $lowProfileId, ['purpose' => 'connection_check']);
        } catch (PaymentProviderException $e) {
            return CredentialCheck::inconclusive($e->reason);
        }

        if ($result->isCredentialFailure()) {
            return CredentialCheck::invalid(CardcomResponseCodes::credentialReason($result->code()), (string) $result->code());
        }

        return CardcomResponseCodes::isPending($result->code())
            ? CredentialCheck::ok()
            : CredentialCheck::inconclusive('unexpected_result', $result->code() === null ? null : (string) $result->code());
    }

    /**
     * Asks about a page id that cannot exist. A working pair answers 5096
     * ("not found"); a wrong or unlinked API name answers 603 / 614. Nothing
     * is created.
     */
    public function healthCheck(PaymentConnection $connection): CredentialCheck
    {
        $apiName = $connection->credential('api_name');
        if ($apiName === null) {
            return CredentialCheck::invalid('missing_credentials');
        }

        try {
            $result = $this->client->getLpResult(
                (int) $connection->account_identifier,
                $apiName,
                (string) Str::uuid(),
                ['purpose' => 'health_check', 'connection' => $connection->public_id],
            );
        } catch (PaymentProviderException $e) {
            return CredentialCheck::inconclusive($e->reason);
        }

        if ($result->isCredentialFailure()) {
            return CredentialCheck::invalid(CardcomResponseCodes::credentialReason($result->code()), (string) $result->code());
        }

        return CardcomResponseCodes::isPending($result->code())
            ? CredentialCheck::ok()
            : CredentialCheck::inconclusive('unexpected_result', $result->code() === null ? null : (string) $result->code());
    }

    public function createCheckout(PaymentConnection $connection, CheckoutRequest $request): CheckoutSession
    {
        $apiName = $connection->credential('api_name');
        if ($apiName === null) {
            throw new PaymentProviderException('invalid_credentials', credentialReason: 'missing_credentials');
        }

        $this->assertSendable($request);

        $testTerminal = $connection->isTestEnvironment()
            || PaymentsAvailability::isTestTerminal($connection->account_identifier);

        $payload = [
            'TerminalNumber' => (int) $connection->account_identifier,
            'ApiName' => $apiName,
            'ReturnValue' => $request->reference,
            'Amount' => (float) Money::fromMinor($request->amountMinor),
            'SuccessRedirectUrl' => $request->successUrl,
            'FailedRedirectUrl' => $request->failureUrl,
            'CancelRedirectUrl' => $request->cancelUrl,
            'WebHookUrl' => $request->webhookUrl,
            'ProductName' => mb_substr($request->productName, 0, 250),
            'Language' => $request->language,
            'ISOCoinId' => self::COIN_ILS,
            'AdvancedDefinition' => [
                'MinNumOfPayments' => 1,
                'MaxNumOfPayments' => max(1, $request->maxInstallments),
            ],
        ];

        // A shared public test terminal is visible to every Cardcom
        // developer, so nothing a respondent typed is sent to it.
        $payer = $testTerminal ? [] : $request->payer;
        $ui = array_filter([
            'CardOwnerNameValue' => $this->prefill($payer['name'] ?? null),
            'CardOwnerEmailValue' => $this->prefill($payer['email'] ?? null),
            'CardOwnerPhoneValue' => $this->prefill($payer['phone'] ?? null),
        ]);
        if ($ui !== []) {
            $payload['UIDefinition'] = $ui;
        }

        if ($request->issueDocument) {
            $payload['Document'] = array_filter([
                // Cardcom requires a recipient name; the payer may correct it
                // on the page (IsAllowEditDocument).
                'Name' => $this->prefill($payer['name'] ?? null) ?? 'לקוח',
                // A business's tax invoice over the reporting threshold needs
                // the customer's number (ח.פ. or ת.ז.).
                'TaxId' => $this->prefill($payer['tax_id'] ?? null),
                'Email' => $this->prefill($payer['email'] ?? null),
                'Mobile' => $this->prefill($payer['phone'] ?? null),
                'IsSendByEmail' => isset($payer['email']) && $this->prefill($payer['email']) !== null,
                'DocumentTypeToCreate' => 'Auto',
                'IsAllowEditDocument' => true,
                'Language' => $request->language,
                'Products' => [[
                    'Description' => mb_substr($request->productName, 0, 250),
                    'UnitCost' => (float) Money::fromMinor($request->amountMinor),
                    'Quantity' => 1,
                ]],
            ], static fn ($value) => $value !== null);
        }

        $response = $this->client->createLowProfile($payload, ['attempt' => $request->reference]);

        if ($response->isCredentialFailure()) {
            throw new PaymentProviderException(
                'invalid_credentials',
                (string) $response->code(),
                credentialReason: CardcomResponseCodes::credentialReason($response->code()),
            );
        }

        $lowProfileId = $response->body['LowProfileId'] ?? null;
        $url = $response->body['Url'] ?? null;

        if ($response->code() !== CardcomResponseCodes::OK || !is_string($lowProfileId) || !is_string($url)) {
            throw new PaymentProviderException(
                $response->isTransient() ? 'provider_unavailable' : 'rejected',
                $response->code() === null ? null : (string) $response->code(),
            );
        }

        if (!$this->isCardcomPageUrl($url) || preg_match('/^[0-9a-fA-F-]{36}$/', $lowProfileId) !== 1) {
            throw new PaymentProviderException('unexpected_host');
        }

        return new CheckoutSession(
            sessionId: strtolower($lowProfileId),
            url: $url,
            expiresAt: now()->addHours((int) config('payments.cardcom.attempt_ttl_hours', 24)),
        );
    }

    public function fetchResult(PaymentConnection $connection, PaymentAttempt $attempt): ProviderResult
    {
        $apiName = $connection->credential('api_name');
        if ($apiName === null) {
            return new ProviderResult(ProviderResult::INVALID_CREDENTIALS, null, 'missing_credentials');
        }

        if ($attempt->provider_session_id === null) {
            return ProviderResult::error('no_session');
        }

        try {
            $response = $this->client->getLpResult(
                (int) $connection->account_identifier,
                $apiName,
                $attempt->provider_session_id,
                ['attempt' => $attempt->public_id],
            );
        } catch (PaymentProviderException $e) {
            return ProviderResult::error($e->reason);
        }

        return $this->mapper->map($response);
    }

    public function webhookBaseUrl(): string
    {
        return rtrim((string) config('payments.cardcom.webhook_base_url', ''), '/');
    }

    /**
     * Cardcom accepts amounts, URLs and references it should refuse (spike,
     * 20.10.2026: Amount 0, URLs over 500 characters, a ReturnValue over 250,
     * plain http). Formy refuses them itself.
     */
    private function assertSendable(CheckoutRequest $request): void
    {
        $min = Money::toMinor((string) config('payments.cardcom.min_amount', '1.00'));
        $max = Money::toMinor((string) config('payments.cardcom.max_amount', '50000.00'));

        if ($request->currency !== 'ILS' || $request->amountMinor < $min || $request->amountMinor > $max) {
            throw new PaymentProviderException('invalid_request', null, 'Amount or currency outside what Formy sends.');
        }

        if ($request->reference === '' || strlen($request->reference) > 250) {
            throw new PaymentProviderException('invalid_request', null, 'Reference too long.');
        }

        $maxInstallments = (int) config('payments.cardcom.max_installments', 12);
        if ($request->maxInstallments < 1 || $request->maxInstallments > $maxInstallments) {
            throw new PaymentProviderException('invalid_request', null, 'Installments out of range.');
        }

        foreach ([$request->successUrl, $request->failureUrl, $request->cancelUrl, $request->webhookUrl] as $url) {
            $scheme = parse_url($url, PHP_URL_SCHEME);
            if (strlen($url) > 500 || !in_array($scheme, ['http', 'https'], true)
                || (app()->environment('production') && $scheme !== 'https')) {
                throw new PaymentProviderException('invalid_request', null, 'A return or webhook URL is not usable.');
            }
        }
    }

    private function isCardcomPageUrl(string $url): bool
    {
        $parts = parse_url($url);
        $expectedScheme = parse_url($this->client->baseUrl(), PHP_URL_SCHEME);

        return is_array($parts)
            && ($parts['host'] ?? null) === $this->client->pageHost()
            && ($parts['scheme'] ?? null) === $expectedScheme
            && !isset($parts['user'])
            && !isset($parts['pass']);
    }

    private function prefill(mixed $value): ?string
    {
        if (!is_string($value)) {
            return null;
        }

        $clean = trim((string) preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $value));

        return $clean === '' ? null : mb_substr($clean, 0, self::PREFILL_MAX);
    }
}
