<?php

namespace App\Service\Morning;

/**
 * What Morning says about a tax invoice's Tax Authority allocation number.
 *
 * Licensed dealers, nonprofits and companies need an allocation number (מספר
 * הקצאה) on qualifying tax invoices. Morning requests it from the Tax
 * Authority when the business has connected its Morning account there; Formy
 * only records what Morning reports and never polls for it.
 *
 * - `taxAuthorityConfirmationInitiated` / `taxAuthorityConfirmationLastError`
 *   are documented on the create response; a non-zero error means the request
 *   for a number failed, and the owner has to look.
 * - `allocationNumber` is documented on the document itself, not on the create
 *   response. It is taken from whichever answer carries it — the create
 *   response if Morning includes it there, or a later read during link or
 *   reconciliation.
 *
 * Only tax invoices (305) are considered; the other enabled types never
 * receive an allocation number.
 */
final class MorningAllocation
{
    public const TAX_INVOICE = 305;

    public const REVIEW_REASON = 'tax_authority_allocation_failed';

    /**
     * @param array<string, mixed> $document a create response or a document
     * @return array{tax_authority_initiated?: bool|null, tax_authority_last_error?: int|null, allocation_number?: string|null}
     */
    public static function facts(array $document, ?int $documentType): array
    {
        $type = $documentType ?? (isset($document['type']) && is_numeric($document['type']) ? (int) $document['type'] : null);

        if ($type !== self::TAX_INVOICE) {
            return [];
        }

        $initiated = $document['taxAuthorityConfirmationInitiated'] ?? ($document['data']['taxAuthorityConfirmationInitiated'] ?? null);
        $lastError = $document['taxAuthorityConfirmationLastError'] ?? ($document['data']['taxAuthorityConfirmationLastError'] ?? null);

        return array_filter([
            'tax_authority_initiated' => is_bool($initiated) ? $initiated : null,
            'tax_authority_last_error' => is_numeric($lastError) ? (int) $lastError : null,
            'allocation_number' => self::allocationNumber($document),
        ], static fn ($value) => $value !== null);
    }

    public static function failed(array $facts): bool
    {
        return isset($facts['tax_authority_last_error']) && $facts['tax_authority_last_error'] !== 0;
    }

    /**
     * @param array<string, mixed> $document
     */
    private static function allocationNumber(array $document): ?string
    {
        $value = $document['allocationNumber'] ?? ($document['data']['allocationNumber'] ?? null);

        if (!is_scalar($value)) {
            return null;
        }

        $value = trim((string) $value);

        return $value === '' ? null : mb_substr($value, 0, 64);
    }
}
