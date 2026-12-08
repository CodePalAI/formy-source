<?php

namespace App\Service\AI\Usage;

/**
 * What one provider attempt cost, from the table in `config/ai_usage.php`.
 *
 * Priced when the row is written, and only from rates OpenAI published: a
 * model, service tier or context length the table does not cover is unpriced,
 * not estimated. The tokens are kept either way, so a row can be repriced.
 *
 * The arithmetic is OpenAI's own (prompt-caching guide): cached and
 * cache-written tokens are part of the prompt count and are billed at their
 * own rates instead of the input rate; reasoning tokens are part of the
 * completion count and billed as output.
 */
final class AiUsagePricing
{
    /**
     * USD millionths, or null when the attempt cannot be priced honestly.
     *
     * A token count times a rate in USD per million tokens is already in USD
     * millionths, so no scaling is needed.
     */
    public static function costMicros(AiUsageAttempt $attempt): ?int
    {
        if (! $attempt->reportedUsage()) {
            return null;
        }

        $prompt = max(0, (int) $attempt->promptTokens);
        $rates = self::rates($attempt->model, $attempt->modelVersion, $attempt->serviceTier, $prompt);

        if ($rates === null) {
            return null;
        }

        $cached = max(0, (int) $attempt->cachedTokens);
        $written = max(0, (int) $attempt->cacheWriteTokens);
        $output = max(0, (int) $attempt->completionTokens);

        if (($cached > 0 && ! isset($rates['cached_input'])) || ($written > 0 && ! isset($rates['cache_write']))) {
            return null;
        }

        $micros = max(0, $prompt - $cached - $written) * (float) $rates['input']
            + $cached * (float) ($rates['cached_input'] ?? 0)
            + $written * (float) ($rates['cache_write'] ?? 0)
            + $output * (float) $rates['output'];

        return (int) round($micros);
    }

    public static function version(): ?string
    {
        $version = config('ai_usage.pricing.version');

        return is_string($version) && $version !== '' ? $version : null;
    }

    /**
     * The rates one request is billed at, or null when there are none.
     *
     * @return array{input: float, output: float, cached_input?: float, cache_write?: float}|null
     */
    public static function rates(string $model, ?string $modelVersion, ?string $serviceTier, int $promptTokens): ?array
    {
        $pricing = config('ai_usage.pricing', []);
        $models = is_array($pricing['models'] ?? null) ? $pricing['models'] : [];
        $key = self::modelKey($model, $modelVersion, $models);

        if ($key === null) {
            return null;
        }

        // A response that names no tier was served at the one asked for, and
        // the completer always asks for Standard.
        $tier = ($pricing['service_tiers'] ?? [])[$serviceTier ?? 'default'] ?? null;

        if (! is_string($tier)) {
            return null;
        }

        $context = $promptTokens > (int) ($pricing['long_context_threshold'] ?? 272_000) ? 'long' : 'short';
        $rates = $models[$key][$tier][$context] ?? null;

        return is_array($rates) && isset($rates['input'], $rates['output']) ? $rates : null;
    }

    /**
     * The table entry for a model: the alias the request named, or the dated
     * snapshot the response reported reduced to its alias.
     */
    private static function modelKey(string $model, ?string $modelVersion, array $models): ?string
    {
        foreach ([$model, $modelVersion] as $candidate) {
            if (! is_string($candidate) || $candidate === '') {
                continue;
            }

            if (isset($models[$candidate])) {
                return $candidate;
            }

            $alias = preg_replace('/-\d{4}-\d{2}-\d{2}$/', '', $candidate);

            if (is_string($alias) && $alias !== $candidate && isset($models[$alias])) {
                return $alias;
            }
        }

        return null;
    }
}
