<?php

namespace App\Service\Morning\Config;

use App\Service\Morning\MorningValueException;

/**
 * One configurable value on a Morning document: either a constant the admin
 * typed, or a form field to read from each submission.
 *
 * Fields are referenced by id, never by label. A label-based mapping silently
 * re-points at a different question the moment someone renames a field — and
 * on a fiscal document that means the wrong description or the wrong price,
 * discovered only after the document exists.
 */
class MorningFieldMapping
{
    public const SOURCE_FIXED = 'fixed';
    public const SOURCE_FIELD = 'field';

    private function __construct(
        public readonly string $source,
        public readonly ?string $value,
        public readonly ?string $fieldId,
    ) {
    }

    public static function fixed(?string $value): self
    {
        return new self(self::SOURCE_FIXED, $value, null);
    }

    public static function field(?string $fieldId): self
    {
        return new self(self::SOURCE_FIELD, null, $fieldId);
    }

    /**
     * @param array<string, mixed>|null $config
     */
    public static function fromArray(?array $config): ?self
    {
        if (!is_array($config)) {
            return null;
        }

        $source = $config['source'] ?? null;

        if ($source === self::SOURCE_FIELD) {
            $fieldId = $config['field_id'] ?? null;

            return is_string($fieldId) && $fieldId !== '' ? self::field($fieldId) : null;
        }

        if ($source === self::SOURCE_FIXED) {
            $value = $config['value'] ?? null;

            return is_scalar($value) ? self::fixed((string) $value) : null;
        }

        return null;
    }

    public function isField(): bool
    {
        return $this->source === self::SOURCE_FIELD;
    }

    /**
     * Resolve against a submission payload keyed by field id.
     *
     * Returns null for "not answered". Callers decide whether that is fatal:
     * a missing price blocks issuance, a missing enrichment field simply
     * means there is nothing to enrich with.
     *
     * @param array<string, mixed> $submission
     */
    public function resolve(array $submission): ?string
    {
        if (!$this->isField()) {
            $value = $this->value;

            return $value === null || trim($value) === '' ? null : trim($value);
        }

        $raw = $submission[$this->fieldId] ?? null;

        // A multi-value answer has no single sensible reading on an invoice
        // line, so it is refused rather than joined into a guess.
        if (is_array($raw)) {
            throw new MorningValueException($this->fieldId ?? 'field', 'not_scalar');
        }

        if ($raw === null || (is_string($raw) && trim($raw) === '')) {
            return null;
        }

        if (is_bool($raw)) {
            throw new MorningValueException($this->fieldId ?? 'field', 'not_scalar');
        }

        return trim((string) $raw);
    }

    /**
     * The field ids this mapping depends on, so the editor can detect a
     * deleted field and force the integration back to invalid.
     *
     * @return list<string>
     */
    public function fieldIds(): array
    {
        return $this->isField() && $this->fieldId !== null ? [$this->fieldId] : [];
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return array_filter([
            'source' => $this->source,
            'value' => $this->value,
            'field_id' => $this->fieldId,
        ], static fn ($v) => $v !== null);
    }
}
