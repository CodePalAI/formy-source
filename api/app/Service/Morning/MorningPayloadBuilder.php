<?php

namespace App\Service\Morning;

use App\Models\Forms\FormSubmission;
use App\Service\Morning\Config\MorningIntegrationSettings;

/**
 * Turns a submission plus a saved configuration into the exact document body
 * Formy will send to Morning — and nothing else.
 *
 * This class performs no I/O. That is deliberate: the same builder runs for
 * the preview and for the real issuance, so what an admin approves in the
 * editor is byte-for-byte what gets issued. Anything that needs the network
 * (currency support, client matching) happens around it, never inside it.
 */
class MorningPayloadBuilder
{
    /** Document-level VAT type: the document is exempt from VAT. */
    private const DOCUMENT_VAT_EXEMPT = 1;

    /** Row-level VAT type: VAT is added on top of the row price. */
    private const ROW_VAT_ADDED = 0;

    /** Row-level VAT type: the row price already includes VAT. */
    private const ROW_VAT_INCLUDED = 1;

    /** Row-level VAT type: the row is exempt from VAT. */
    private const ROW_VAT_EXEMPT = 2;

    public function __construct(
        private readonly MorningCurrencyService $currencies,
    ) {
    }

    /**
     * @param array<string, mixed> $submission keyed by form field id
     */
    public function build(
        MorningIntegrationSettings $settings,
        array $submission,
        string $reference,
    ): MorningDocumentPayload {
        $currency = $this->resolveCurrency($settings, $submission);
        $rate = $this->resolveExchangeRate($settings, $submission, $currency);

        $client = $this->buildClient($settings, $submission);
        $income = $this->buildIncomeRow($settings, $submission, $currency, $rate);

        $remarks = $this->buildRemarks($settings, $reference);

        // Morning decides whether to mail the document from the recipient
        // addresses on the request — there is no "email this" flag. Sending is
        // therefore expressed by *including* the address, and suppressed by
        // omitting it. The address is still carried on the payload for client
        // resolution, which needs it either way.
        $documentClient = $client;
        unset($documentClient['send']);

        if (!$settings->sendEmail) {
            unset($documentClient['emails']);
        }

        $body = [
            'type' => $settings->documentType,
            'lang' => $settings->language,
            'currency' => $currency,
            'vatType' => $settings->vatType,
            'client' => $documentClient,
            'income' => [$income],
            'remarks' => $remarks,
        ];

        return new MorningDocumentPayload(
            body: $body,
            clientLookup: $client,
            reference: $reference,
            currency: $currency,
            clientEmail: $client['emails'][0],
            priceIncludesVat: $settings->priceIncludesVat,
            sendEmail: $settings->sendEmail,
            requestHash: $this->hash($body),
        );
    }

    /**
     * The canonical hash of a request. Two builds of the same configuration
     * and the same submission must produce the same hash, so a reconciliation
     * can prove that a document found at the provider is the one this row was
     * about — and so a changed configuration is visibly a different request.
     *
     * @param array<string, mixed> $body
     */
    public function hash(array $body): string
    {
        return hash('sha256', $this->canonicalJson($body));
    }

    /**
     * @param array<string, mixed> $body
     */
    private function canonicalJson(array $body): string
    {
        $normalize = function (mixed $value) use (&$normalize): mixed {
            if (!is_array($value)) {
                return $value;
            }

            // Only object-like arrays get sorted; list order is meaningful.
            if (array_is_list($value)) {
                return array_map($normalize, $value);
            }

            ksort($value);

            return array_map($normalize, $value);
        };

        return json_encode($normalize($body), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }

    private function resolveCurrency(MorningIntegrationSettings $settings, array $submission): string
    {
        $currency = $settings->resolveCurrency($submission);

        if ($currency === null || $currency === '') {
            throw new MorningValueException('currency', 'missing');
        }

        if (!preg_match('/^[A-Z]{3}$/', $currency)) {
            throw new MorningValueException('currency', 'invalid');
        }

        // Refuses a stale fallback list: an unsupported currency must fail
        // loudly here rather than be rejected by Morning halfway through.
        $this->currencies->assertSupported($currency);

        return $currency;
    }

    private function resolveExchangeRate(
        MorningIntegrationSettings $settings,
        array $submission,
        string $currency,
    ): ?string {
        if (!$settings->requiresExchangeRate($currency)) {
            return null;
        }

        if ($settings->rateStrategy === MorningIntegrationSettings::RATE_STRATEGY_PROVIDER) {
            return null;
        }

        $raw = $settings->rateStrategy === MorningIntegrationSettings::RATE_STRATEGY_FIXED
            ? $settings->rateValue
            : ($submission[$settings->rateFieldId] ?? null);

        if ($raw === null || (is_string($raw) && trim($raw) === '')) {
            throw new MorningValueException('rate', 'missing');
        }

        if (is_array($raw) || is_bool($raw)) {
            throw new MorningValueException('rate', 'not_scalar');
        }

        $rate = MorningMoney::parsePositive((string) $raw, 'rate', MorningMoney::RATE_SCALE);

        $min = (string) config('morning.exchange_rate.min', '0.000001');
        $max = (string) config('morning.exchange_rate.max', '1000000');

        if (MorningMoney::lessThan($rate, $min) || MorningMoney::greaterThan($rate, $max)) {
            throw new MorningValueException('rate', 'out_of_range');
        }

        return $rate;
    }

    /**
     * @return array<string, mixed>
     */
    private function buildClient(MorningIntegrationSettings $settings, array $submission): array
    {
        $email = $settings->clientEmail?->resolve($submission);

        if ($email === null) {
            throw new MorningValueException('client.email', 'missing');
        }

        $email = MorningClientIdentity::normalizeEmail($email);

        if ($email === null) {
            throw new MorningValueException('client.email', 'invalid');
        }

        $name = $settings->clientName?->resolve($submission);

        if ($name === null || $name === '') {
            // Morning requires a client name. Falling back to the email keeps
            // the document valid and identifiable rather than failing a
            // submission over a blank optional field.
            $name = $email;
        }

        $client = [
            'name' => mb_substr($name, 0, 100),
            'emails' => [$email],
            // Morning defaults a new client to "email them on every document"
            // whenever it has an address. State the customer's choice at
            // creation instead of inheriting that default; on an existing
            // client the flag is theirs and is left alone.
            'send' => $settings->sendEmail,
        ];

        foreach ($settings->clientEnrichment as $key => $mapping) {
            $value = $mapping->resolve($submission);

            if ($value === null) {
                continue;
            }

            $client[MorningClientIdentity::providerFieldFor($key)] = mb_substr($value, 0, 100);
        }

        return $client;
    }

    /**
     * @return array<string, mixed>
     */
    private function buildIncomeRow(
        MorningIntegrationSettings $settings,
        array $submission,
        string $currency,
        ?string $rate,
    ): array {
        $description = $settings->description?->resolve($submission);

        if ($description === null) {
            throw new MorningValueException('income.description', 'missing');
        }

        $rawQuantity = $settings->quantity?->resolve($submission);
        $quantity = $rawQuantity === null
            ? '1'
            : MorningMoney::parsePositive($rawQuantity, 'income.quantity');

        $rawPrice = $settings->unitPrice?->resolve($submission);

        if ($rawPrice === null) {
            throw new MorningValueException('income.unit_price', 'missing');
        }

        // Zero is allowed (a free line on a quote is legitimate); negative is
        // not, because a credit is a different document type entirely.
        $price = MorningMoney::parseNonNegative($rawPrice, 'income.unit_price');

        $maxQuantity = (string) config('morning.line_limits.max_quantity', '100000');
        $maxPrice = (string) config('morning.line_limits.max_unit_price', '10000000');

        if (MorningMoney::greaterThan($quantity, $maxQuantity)) {
            throw new MorningValueException('income.quantity', 'out_of_range');
        }

        if (MorningMoney::greaterThan($price, $maxPrice)) {
            throw new MorningValueException('income.unit_price', 'out_of_range');
        }

        $row = [
            'description' => mb_substr($description, 0, (int) config('morning.line_limits.max_description_length', 250)),
            'quantity' => $quantity,
            'price' => $price,
            'currency' => $currency,
            'vatType' => self::rowVatType($settings),
        ];

        // The exchange rate belongs to the row, not the document: it is what
        // converts this row's `currency` into the business currency.
        if ($rate !== null) {
            $row['currencyRate'] = $rate;
        }

        return $row;
    }

    /**
     * Translate the document-level VAT type into the row-level one.
     *
     * These are two different enumerations that happen to share small integer
     * values, which is exactly the kind of overlap that hides a bug:
     *
     *   document: 0 = business default, 1 = exempt,           2 = mixed
     *   row:      0 = VAT added,        1 = included in price, 2 = exempt
     *
     * Copying the document value onto the row — as this did — turned an
     * *exempt* document into rows priced VAT-inclusive, and a default document
     * into rows with VAT added regardless of what the customer configured.
     * Neither reading of that mistake produces the right total.
     */
    private static function rowVatType(MorningIntegrationSettings $settings): int
    {
        if ($settings->vatType === self::DOCUMENT_VAT_EXEMPT) {
            return self::ROW_VAT_EXEMPT;
        }

        return $settings->priceIncludesVat ? self::ROW_VAT_INCLUDED : self::ROW_VAT_ADDED;
    }

    private function buildRemarks(MorningIntegrationSettings $settings, string $reference): string
    {
        $remarks = trim((string) $settings->remarks);

        return trim($remarks === '' ? $reference : $remarks . "\n" . $reference);
    }

    /**
     * The stable, non-secret marker Formy writes onto every document so an
     * ambiguous create can be resolved by searching the provider instead of
     * being retried into a duplicate.
     */
    public static function buildReference(int $formIntegrationId, int $submissionId): string
    {
        $prefix = (string) config('morning.reference_prefix', 'Formy');

        return sprintf('%s-%d-%d', $prefix, $formIntegrationId, $submissionId);
    }

    public static function referenceForSubmission(int $formIntegrationId, FormSubmission $submission): string
    {
        return self::buildReference($formIntegrationId, $submission->id);
    }
}
