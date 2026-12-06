<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use Illuminate\Support\Facades\Log;

/**
 * Structured warnings about server PDF renders, for CloudWatch.
 *
 * Production logs through the `stack` channel to stderr (LOG_STACK), which
 * ECS ships to /ecs/formy/{api,queue,queue-documents}. Each is a WARNING
 * whose message starts with its event name, so the line reads
 * `[time] production.WARNING: PdfRenderRefused: ...`. The metric filters in
 * infra/terraform/alarms.tf match exactly that by position (the level, then
 * the event as the message's first word), so keep both. The context carries
 * the same name as `event`, with the render's form and submission ids (see
 * within()).
 *
 * Never a URL: a stored file's URL carries a signature in its query, and its
 * path can carry a respondent's file name. Only hosts are logged (hostOf()).
 */
final class PdfLog
{
    /** @var array<string, mixed> */
    private static array $context = [];

    /**
     * Run $work with $context (form_id, submission_id, ...) attached to every
     * PdfLog line it writes.
     *
     * @template T
     *
     * @param  array<string, mixed>  $context
     * @param  callable(): T  $work
     * @return T
     */
    public static function within(array $context, callable $work): mixed
    {
        $previous = self::$context;
        self::$context = array_filter($context, fn ($value) => $value !== null) + $previous;
        try {
            return $work();
        } finally {
            self::$context = $previous;
        }
    }

    /** @return array<string, mixed> */
    public static function context(): array
    {
        return self::$context;
    }

    /**
     * @param  array<string, mixed>  $context
     */
    public static function warning(string $event, string $message, array $context = []): void
    {
        Log::warning("{$event}: {$message}", ['event' => $event] + $context + self::$context);
    }

    /** The host a URL points at ("data" for a data: URL), never its path or query. */
    public static function hostOf(mixed $url): string
    {
        if (! is_string($url) || $url === '') {
            return '';
        }
        if (preg_match('/^([a-z][a-z0-9+.-]*):/i', $url, $scheme) === 1 && ! in_array(strtolower($scheme[1]), ['http', 'https'], true)) {
            return strtolower($scheme[1]);
        }
        $host = parse_url($url, PHP_URL_HOST);

        return is_string($host) ? strtolower($host) : '';
    }

    /**
     * Runner entries ({url, reason, type, required}) with each URL reduced to
     * its host.
     *
     * @param  list<array<string, mixed>>  $entries
     * @return list<array<string, mixed>>
     */
    public static function describe(array $entries, int $limit = 20): array
    {
        return array_map(function (array $entry) {
            $described = ['host' => self::hostOf($entry['url'] ?? null)];
            foreach (['reason', 'type', 'required'] as $key) {
                if (array_key_exists($key, $entry)) {
                    $described[$key] = $entry[$key];
                }
            }

            return $described;
        }, array_slice(array_values($entries), 0, $limit));
    }
}
