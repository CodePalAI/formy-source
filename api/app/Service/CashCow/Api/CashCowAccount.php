<?php

namespace App\Service\CashCow\Api;

/**
 * The merchant account behind an account token, from `GET /Accounts/Info`.
 *
 * `storeId` (CashCow's `current_store_id`) is the identity Formy keys a store
 * on: it is also the `store_id` global every storefront page exposes, which is
 * how the storefront loader finds its store without a domain lookup.
 */
final class CashCowAccount
{
    /**
     * @param  list<string>  $storeUrls
     */
    public function __construct(
        public readonly int $storeId,
        public readonly ?string $accountId,
        public readonly ?string $companyName,
        public readonly ?string $firstName,
        public readonly ?string $lastName,
        public readonly ?string $email,
        public readonly array $storeUrls,
        public readonly ?int $pricePlanId,
    ) {}

    public function ownerName(): ?string
    {
        $name = trim(($this->firstName ?? '').' '.($this->lastName ?? ''));

        return $name === '' ? null : $name;
    }

    /**
     * @param  array<string,mixed>  $data
     */
    public static function fromResponse(array $data): ?self
    {
        $storeId = filter_var($data['current_store_id'] ?? null, FILTER_VALIDATE_INT);

        if ($storeId === false || $storeId <= 0) {
            return null;
        }

        $planId = filter_var($data['price_plan_id'] ?? null, FILTER_VALIDATE_INT);
        $email = self::text($data['email'] ?? null, 254);

        return new self(
            storeId: $storeId,
            accountId: self::text($data['id'] ?? null, 64),
            companyName: self::text($data['company_name'] ?? null, 190),
            firstName: self::text($data['first_name'] ?? null, 120),
            lastName: self::text($data['last_name'] ?? null, 120),
            email: $email !== null && filter_var($email, FILTER_VALIDATE_EMAIL) ? mb_strtolower($email) : null,
            storeUrls: self::urls($data['store_urls'] ?? null),
            pricePlanId: $planId === false ? null : $planId,
        );
    }

    private static function text(mixed $value, int $max): ?string
    {
        if (! is_string($value) && ! is_int($value)) {
            return null;
        }

        $text = trim(strip_tags((string) $value));

        return $text === '' ? null : mb_substr($text, 0, $max);
    }

    /**
     * Documented as a string, returned as a list by the partner API: accept
     * both, keep only absolute http(s) URLs, normalised to their origin.
     *
     * @return list<string>
     */
    public static function urls(mixed $value): array
    {
        $candidates = is_array($value)
            ? $value
            : preg_split('/[\s,;|]+/', is_string($value) ? $value : '', -1, PREG_SPLIT_NO_EMPTY);

        $urls = [];

        foreach ((array) $candidates as $candidate) {
            if (! is_string($candidate)) {
                continue;
            }

            $candidate = trim($candidate);

            if ($candidate !== '' && ! preg_match('#^https?://#i', $candidate)) {
                $candidate = 'https://'.$candidate;
            }

            $parts = parse_url($candidate);

            if (! is_array($parts) || ! isset($parts['host']) || ! in_array(strtolower($parts['scheme'] ?? ''), ['http', 'https'], true)) {
                continue;
            }

            $host = strtolower($parts['host']);

            if (! preg_match('/^[a-z0-9.-]+\.[a-z0-9-]{2,}$/', $host)) {
                continue;
            }

            $urls[] = 'https://'.$host;
        }

        return array_values(array_unique(array_slice($urls, 0, 10)));
    }
}
