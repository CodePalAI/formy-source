<?php

namespace App\Service\Payments\Providers\Cardcom;

use App\Service\Money\Money;
use App\Service\Money\MoneyValueException;
use App\Service\Payments\Providers\ProviderResult;

/**
 * Turns a GetLpResult answer into a ProviderResult.
 *
 * - top-level 0 and TranzactionInfo 0: a successful charge (still checked
 *   by the verifier against what Formy asked for).
 * - top-level 0 and any other TranzactionInfo code: declined. Not final:
 *   the payer may try another card on the same page.
 * - 5096 / 5119: nothing paid yet.
 * - 603 / 614 (HTTP 401): the credentials no longer work. Any other
 *   refusal (605 was seen once with working credentials) is an error,
 *   retried.
 * - anything else: an error, retried until the page expires.
 *
 * Cardholder details (name, email, phone, ID number, expiry, card prefix)
 * are in the answer and are deliberately never read.
 */
class CardcomResultMapper
{
    /** Cardcom's `Operation` enum (Swagger v11). */
    private const OPERATIONS = ['ChargeOnly', 'ChargeAndCreateToken', 'CreateTokenOnly', 'SuspendedDeal', 'Do3DSAndSubmit'];

    public function map(CardcomResponse $response): ProviderResult
    {
        if ($response->isCredentialFailure()) {
            return new ProviderResult(
                ProviderResult::INVALID_CREDENTIALS,
                $this->code($response->code()),
                CardcomResponseCodes::credentialReason($response->code()),
            );
        }

        $body = $response->body;
        $code = $response->code();

        if ($body === null || $code === null) {
            return ProviderResult::error($response->isTransient() ? 'provider_unavailable' : 'bad_response', $this->code($code));
        }

        $envelope = [
            'sessionId' => $this->string($body['LowProfileId'] ?? null, 64),
            'reference' => $this->string($body['ReturnValue'] ?? null, 250),
            'accountIdentifier' => $this->identifier($body['TerminalNumber'] ?? null),
            'operation' => $this->operation($body['Operation'] ?? null),
        ];

        if (CardcomResponseCodes::isPending($code)) {
            return new ProviderResult(ProviderResult::PENDING, $this->code($code), null, ...$envelope);
        }

        if ($code !== CardcomResponseCodes::OK) {
            return new ProviderResult(ProviderResult::ERROR, $this->code($code), $this->message($response->description()), ...$envelope);
        }

        $transaction = $body['TranzactionInfo'] ?? null;
        if (!is_array($transaction)) {
            return new ProviderResult(ProviderResult::ERROR, $this->code($code), 'missing_transaction', ...$envelope);
        }

        $transactionCode = is_numeric($transaction['ResponseCode'] ?? null) ? (int) $transaction['ResponseCode'] : null;

        if ($transactionCode === null || in_array($transactionCode, CardcomResponseCodes::NOT_CHARGED, true)
            || ($transaction['IsRefund'] ?? false) === true) {
            return new ProviderResult(ProviderResult::ERROR, 'tx:'.($transactionCode ?? 'none'), 'not_a_charge', ...$envelope);
        }

        if ($transactionCode !== CardcomResponseCodes::OK) {
            return new ProviderResult(
                ProviderResult::DECLINED,
                'tx:'.$transactionCode,
                $this->message($this->string($transaction['Description'] ?? null, 255)),
                ...$envelope,
            );
        }

        $coinId = is_numeric($transaction['CoinId'] ?? null) ? (int) $transaction['CoinId'] : null;
        [$documentType, $documentNumber, $documentUrl] = $this->document($body, $transaction);

        return new ProviderResult(
            status: ProviderResult::PAID,
            providerCode: '0',
            message: null,
            sessionId: $envelope['sessionId'],
            reference: $envelope['reference'],
            accountIdentifier: $this->identifier($transaction['TerminalNumber'] ?? null) ?? $envelope['accountIdentifier'],
            operation: $envelope['operation'],
            transactionId: $this->identifier($transaction['TranzactionId'] ?? null) ?? $this->identifier($body['TranzactionId'] ?? null),
            approvalNumber: $this->string($transaction['ApprovalNumber'] ?? null, 32),
            amountMinor: $this->minor($transaction['Amount'] ?? null),
            currency: $coinId === 1 ? 'ILS' : null,
            coinId: $coinId,
            installments: $this->installments($transaction['NumberOfPayments'] ?? null),
            firstPaymentMinor: $this->minor($transaction['FirstPaymentAmount'] ?? null),
            constPaymentMinor: $this->minor($transaction['ConstPaymentAmount'] ?? null),
            cardLast4: $this->last4($transaction),
            cardBrand: $this->string($transaction['Brand'] ?? null, 32) ?? $this->string($transaction['CardName'] ?? null, 32),
            cardIssuer: $this->string($transaction['Issuer'] ?? null, 32),
            isForeignCard: $this->foreign($body, $transaction),
            documentType: $documentType,
            documentNumber: $documentNumber,
            documentUrl: $documentUrl,
        );
    }

    private function code(?int $code): ?string
    {
        return $code === null ? null : (string) $code;
    }

    /**
     * Cardcom's operation in the spelling of its own enum (Swagger
     * `Operation`), whatever the case it came back in. A value outside the
     * enum is kept as it came, so the verifier holds the payment for review.
     */
    private function operation(mixed $value): ?string
    {
        $operation = $this->string($value, 32);
        if ($operation === null) {
            return null;
        }

        foreach (self::OPERATIONS as $known) {
            if (strcasecmp($known, $operation) === 0) {
                return $known;
            }
        }

        return $operation;
    }

    private function string(mixed $value, int $max): ?string
    {
        if (!is_string($value)) {
            return null;
        }

        $clean = trim((string) preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $value));

        return $clean === '' ? null : mb_substr($clean, 0, $max);
    }

    private function message(?string $value): ?string
    {
        return $this->string($value, 255);
    }

    /** Terminal numbers and transaction ids: positive integers, kept as strings. */
    private function identifier(mixed $value): ?string
    {
        if (is_int($value) || (is_string($value) && ctype_digit($value))) {
            $normalized = ltrim((string) $value, '0');

            return $normalized === '' ? null : mb_substr($normalized, 0, 32);
        }

        if (is_float($value) && $value > 0 && floor($value) === $value) {
            return sprintf('%.0F', $value);
        }

        return null;
    }

    private function minor(mixed $value): ?int
    {
        if ($value === null || $value === '') {
            return null;
        }

        try {
            return Money::toMinor(Money::parse($value, 'amount'));
        } catch (MoneyValueException) {
            return null;
        }
    }

    private function installments(mixed $value): ?int
    {
        if (!is_numeric($value)) {
            return null;
        }

        $count = (int) $value;

        return $count >= 1 && $count <= 99 ? $count : null;
    }

    private function last4(array $transaction): ?string
    {
        $string = $transaction['Last4CardDigitsString'] ?? null;
        if (is_string($string) && preg_match('/^\d{4}$/', $string) === 1) {
            return $string;
        }

        $number = $transaction['Last4CardDigits'] ?? null;
        if (is_int($number) && $number >= 0 && $number <= 9999) {
            return str_pad((string) $number, 4, '0', STR_PAD_LEFT);
        }

        return null;
    }

    private function foreign(array $body, array $transaction): ?bool
    {
        if (is_bool($transaction['IsAbroadCard'] ?? null)) {
            return $transaction['IsAbroadCard'];
        }

        if (($transaction['CardInfo'] ?? null) === 'NonIsraeli') {
            return true;
        }

        return is_bool($body['UIValues']['IsAbroadCard'] ?? null) ? $body['UIValues']['IsAbroadCard'] : null;
    }

    /** @return array{0: ?string, 1: ?string, 2: ?string} */
    private function document(array $body, array $transaction): array
    {
        $info = is_array($body['DocumentInfo'] ?? null) ? $body['DocumentInfo'] : null;

        if ($info !== null && (int) ($info['ResponseCode'] ?? -1) === 0) {
            $number = $this->identifier($info['DocumentNumber'] ?? null);
            if ($number !== null) {
                return [
                    $this->string($info['DocumentType'] ?? null, 40),
                    $number,
                    $this->url($info['DocumentUrl'] ?? null),
                ];
            }
        }

        $number = $this->identifier($transaction['DocumentNumber'] ?? null);
        if ($number === null) {
            return [null, null, null];
        }

        return [
            $this->string($transaction['DocumentType'] ?? null, 40),
            $number,
            $this->url($transaction['DocumentUrl'] ?? null),
        ];
    }

    private function url(mixed $value): ?string
    {
        if (!is_string($value) || $value === '' || strlen($value) > 2000) {
            return null;
        }

        return parse_url($value, PHP_URL_SCHEME) === 'https' ? $value : null;
    }
}
