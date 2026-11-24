<?php

namespace App\Service\Morning\Config;

use App\Models\Forms\Form;
use Illuminate\Validation\Rule;

/**
 * The saved shape of a Morning form integration.
 *
 * Everything here is non-secret and safe to serialize to the frontend, which
 * is why it may live in `form_integrations.data`. The connection is
 * referenced by id; credentials never appear.
 *
 * Formy validates *shape and safety* — required mappings, positive numbers,
 * supported currencies, allowed enum membership. It deliberately does not
 * choose tax treatment: the VAT type and the net/gross reading are the
 * accountant's decisions, and Formy's job is to make them explicit,
 * previewable and auditable rather than to infer them.
 */
class MorningIntegrationSettings
{
    public const CURRENCY_SOURCE_FIXED = 'fixed';
    public const CURRENCY_SOURCE_FIELD = 'field';

    /** Let Morning apply its own closing/reference rate for the document date. */
    public const RATE_STRATEGY_PROVIDER = 'provider';
    /** A rate the admin fixed in the configuration. */
    public const RATE_STRATEGY_FIXED = 'fixed';
    /** A rate carried on the submission itself. */
    public const RATE_STRATEGY_FIELD = 'field';

    public function __construct(
        public readonly ?int $connectionId,
        public readonly ?int $documentType,
        public readonly string $language,
        public readonly ?string $currency,
        public readonly string $currencySource,
        public readonly ?string $currencyFieldId,
        public readonly string $rateStrategy,
        public readonly ?string $rateValue,
        public readonly ?string $rateFieldId,
        public readonly ?int $vatType,
        public readonly bool $priceIncludesVat,
        public readonly ?MorningFieldMapping $clientEmail,
        public readonly ?MorningFieldMapping $clientName,
        /** @var array<string, MorningFieldMapping> blank-only enrichment */
        public readonly array $clientEnrichment,
        public readonly ?MorningFieldMapping $description,
        public readonly ?MorningFieldMapping $quantity,
        public readonly ?MorningFieldMapping $unitPrice,
        public readonly ?string $remarks,
        public readonly bool $sendEmail,
    ) {
    }

    /** Enrichment fields Morning exposes on a client that V1 will fill. */
    public const ENRICHMENT_FIELDS = ['phone', 'address', 'city', 'zip', 'country', 'tax_id'];

    /**
     * @param array<string, mixed>|object|null $data
     */
    public static function fromArray(mixed $data): self
    {
        $data = json_decode(json_encode($data ?? []), true) ?: [];

        $client = is_array($data['client'] ?? null) ? $data['client'] : [];
        $income = is_array($data['income'] ?? null) ? $data['income'] : [];
        $enrichmentConfig = is_array($client['enrichment'] ?? null) ? $client['enrichment'] : [];

        $enrichment = [];
        foreach (self::ENRICHMENT_FIELDS as $key) {
            $mapping = MorningFieldMapping::fromArray($enrichmentConfig[$key] ?? null);
            if ($mapping !== null) {
                $enrichment[$key] = $mapping;
            }
        }

        return new self(
            connectionId: isset($data['connection_id']) ? (int) $data['connection_id'] : null,
            documentType: isset($data['document_type']) ? (int) $data['document_type'] : null,
            language: in_array($data['language'] ?? null, ['he', 'en'], true) ? $data['language'] : 'he',
            currency: isset($data['currency']) && is_string($data['currency'])
                ? strtoupper($data['currency'])
                : null,
            currencySource: $data['currency_source'] ?? self::CURRENCY_SOURCE_FIXED,
            currencyFieldId: is_string($data['currency_field_id'] ?? null) ? $data['currency_field_id'] : null,
            rateStrategy: $data['rate_strategy'] ?? self::RATE_STRATEGY_PROVIDER,
            rateValue: isset($data['rate_value']) && is_scalar($data['rate_value'])
                ? (string) $data['rate_value']
                : null,
            rateFieldId: is_string($data['rate_field_id'] ?? null) ? $data['rate_field_id'] : null,
            vatType: isset($data['vat_type']) ? (int) $data['vat_type'] : null,
            priceIncludesVat: (bool) ($data['price_includes_vat'] ?? false),
            clientEmail: MorningFieldMapping::fromArray($client['email'] ?? null),
            clientName: MorningFieldMapping::fromArray($client['name'] ?? null),
            clientEnrichment: $enrichment,
            description: MorningFieldMapping::fromArray($income['description'] ?? null),
            quantity: MorningFieldMapping::fromArray($income['quantity'] ?? null),
            unitPrice: MorningFieldMapping::fromArray($income['unit_price'] ?? null),
            remarks: is_string($data['remarks'] ?? null) ? $data['remarks'] : null,
            sendEmail: (bool) ($data['send_email'] ?? false),
        );
    }

    /**
     * Currency is resolved per submission when it is mapped to a field, so
     * "the document currency" is only known at issuance time.
     *
     * @param array<string, mixed> $submission
     */
    public function resolveCurrency(array $submission): ?string
    {
        if ($this->currencySource !== self::CURRENCY_SOURCE_FIELD) {
            return $this->currency;
        }

        $raw = $submission[$this->currencyFieldId] ?? null;

        return is_string($raw) && trim($raw) !== '' ? strtoupper(trim($raw)) : null;
    }

    public function requiresExchangeRate(?string $currency): bool
    {
        return $currency !== null && $currency !== 'ILS';
    }

    /**
     * Every form field this configuration depends on. Used to invalidate the
     * integration when a mapped field is deleted or changes type.
     *
     * @return list<string>
     */
    public function referencedFieldIds(): array
    {
        $ids = [];

        foreach ([$this->clientEmail, $this->clientName, $this->description, $this->quantity, $this->unitPrice] as $mapping) {
            $ids = array_merge($ids, $mapping?->fieldIds() ?? []);
        }

        foreach ($this->clientEnrichment as $mapping) {
            $ids = array_merge($ids, $mapping->fieldIds());
        }

        if ($this->currencySource === self::CURRENCY_SOURCE_FIELD && $this->currencyFieldId !== null) {
            $ids[] = $this->currencyFieldId;
        }

        if ($this->rateStrategy === self::RATE_STRATEGY_FIELD && $this->rateFieldId !== null) {
            $ids[] = $this->rateFieldId;
        }

        return array_values(array_unique($ids));
    }

    /**
     * Field ids that no longer exist on the form.
     *
     * @return list<string>
     */
    public function missingFieldIds(?Form $form): array
    {
        if (!$form) {
            return [];
        }

        $existing = collect($form->properties ?? [])
            ->pluck('id')
            ->filter()
            ->map(fn ($id) => (string) $id)
            ->all();

        return array_values(array_filter(
            $this->referencedFieldIds(),
            static fn (string $id) => !in_array($id, $existing, true),
        ));
    }

    /**
     * Request rules for creating/updating the integration.
     *
     * These are structural only. Whether the configuration can actually issue
     * a document is decided by MorningConfigurationValidator, which needs the
     * connection and the provider and therefore cannot run here.
     *
     * @return array<string, mixed>
     */
    public static function validationRules(?Form $form): array
    {
        $fieldIds = collect($form?->properties ?? [])->pluck('id')->filter()->map(fn ($id) => (string) $id)->all();
        $inFields = ['nullable', 'string', Rule::in($fieldIds)];

        $mapping = static fn (string $prefix, array $extra = []): array => array_merge([
            $prefix => ['nullable', 'array'],
            $prefix . '.source' => ['required_with:' . $prefix, Rule::in(['fixed', 'field'])],
            $prefix . '.value' => ['nullable', 'string', 'max:500'],
            $prefix . '.field_id' => $extra['field_rule'] ?? ['nullable', 'string'],
        ], $extra['extra'] ?? []);

        $rules = array_merge(
            [
                'connection_id' => ['required', 'integer', 'min:1'],
                'document_type' => [
                    'required',
                    'integer',
                    Rule::in((array) config('morning.allowed_document_types', [])),
                ],
                'language' => ['nullable', Rule::in(['he', 'en'])],

                'currency_source' => ['required', Rule::in(['fixed', 'field'])],
                'currency' => ['required_if:currency_source,fixed', 'nullable', 'string', 'size:3'],
                'currency_field_id' => array_merge(['required_if:currency_source,field'], $inFields),

                'rate_strategy' => ['required', Rule::in(['provider', 'fixed', 'field'])],
                'rate_value' => ['required_if:rate_strategy,fixed', 'nullable', 'string', 'max:32'],
                'rate_field_id' => array_merge(['required_if:rate_strategy,field'], $inFields),

                'vat_type' => [
                    'required',
                    'integer',
                    Rule::in((array) config('morning.allowed_vat_types', [])),
                ],
                'price_includes_vat' => ['nullable', 'boolean'],

                'remarks' => ['nullable', 'string', 'max:1000'],
                'send_email' => ['nullable', 'boolean'],

                'client' => ['required', 'array'],
                'client.enrichment' => ['nullable', 'array'],
                'income' => ['required', 'array'],
            ],
            $mapping('client.email', ['field_rule' => $inFields]),
            $mapping('client.name', ['field_rule' => $inFields]),
            $mapping('income.description', ['field_rule' => $inFields]),
            $mapping('income.quantity', ['field_rule' => $inFields]),
            $mapping('income.unit_price', ['field_rule' => $inFields]),
        );

        // An email is the only client identifier V1 will match on, so it is
        // structurally required rather than merely validated at issuance.
        $rules['client.email'] = ['required', 'array'];

        foreach (self::ENRICHMENT_FIELDS as $key) {
            $rules = array_merge($rules, $mapping('client.enrichment.' . $key, ['field_rule' => $inFields]));
        }

        return $rules;
    }
}
