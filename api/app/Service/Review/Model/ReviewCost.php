<?php

namespace App\Service\Review\Model;

/**
 * What a model call cost, from its token counts and config/review.php's
 * price table (USD per million tokens at the Standard tier, times the tier).
 */
final class ReviewCost
{
    /**
     * Cached input (read from the provider's prompt cache) is billed at the
     * cached rate; the 25% premium on the one request that writes the cache
     * is not counted — a fraction of a cent per document.
     */
    public static function usd(string $model, string $tier, int $inputTokens, int $outputTokens, int $cachedTokens = 0): float
    {
        $prices = (array) config('review.prices', []);
        $row = $prices[$model] ?? (array) (reset($prices) ?: []);
        $multiplier = (float) (((array) config('review.tier_multipliers', []))[$tier] ?? 1.0);
        $cached = max(0, min($cachedTokens, $inputTokens));

        $usd = (($inputTokens - $cached) * (float) ($row['input'] ?? 0)
            + $cached * (float) ($row['cached_input'] ?? $row['input'] ?? 0)
            + $outputTokens * (float) ($row['output'] ?? 0)) / 1_000_000;

        return round($usd * $multiplier, 6);
    }
}
