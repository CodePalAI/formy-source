<?php

namespace App\Service\Morning;

/**
 * How Formy decides that two client records are the same person.
 *
 * The rule is deliberately narrow: an exactly equal normalized email, and
 * nothing else. Name and phone matching are the classic way an automated
 * bookkeeping integration bills the wrong customer, and unlike a bad email
 * that mistake is permanent once a document exists.
 */
class MorningClientIdentity
{
    /**
     * Normalize for comparison only. The address is lowercased and trimmed —
     * nothing more. Gmail dot/plus folding is deliberately not applied: two
     * addresses that a provider treats as distinct must stay distinct here,
     * or Formy would enrich the wrong client record.
     */
    public static function normalizeEmail(?string $email): ?string
    {
        if ($email === null) {
            return null;
        }

        $email = mb_strtolower(trim($email));

        if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            return null;
        }

        return $email;
    }

    /**
     * Map Formy's enrichment keys to Morning's client field names.
     *
     * @return string
     */
    public static function providerFieldFor(string $key): string
    {
        return match ($key) {
            'phone' => 'phone',
            'address' => 'address',
            'city' => 'city',
            'zip' => 'zip',
            'country' => 'country',
            'tax_id' => 'taxId',
            default => $key,
        };
    }

    /**
     * Every normalized email on a Morning client record.
     *
     * @param array<string, mixed> $client
     * @return list<string>
     */
    public static function emailsOf(array $client): array
    {
        $emails = $client['emails'] ?? [];

        if (is_string($emails)) {
            $emails = [$emails];
        }

        if (!is_array($emails)) {
            return [];
        }

        return array_values(array_filter(array_map(
            static fn ($email) => is_string($email) ? self::normalizeEmail($email) : null,
            $emails,
        )));
    }

    /**
     * Exact membership test. A provider search may be fuzzy or prefix-based;
     * this is the local check that decides whether a returned record really
     * is the customer, independent of how the search behaved.
     *
     * @param array<string, mixed> $client
     */
    public static function matches(array $client, string $normalizedEmail): bool
    {
        return in_array($normalizedEmail, self::emailsOf($client), true);
    }
}
