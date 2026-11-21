<?php

namespace App\Service\Acquisition;

use Illuminate\Support\Facades\DB;
use LogicException;

/**
 * The acquisition channel vocabulary, and the one rule every report reads it by.
 *
 * `users.acquisition_channel` is written once, at signup, and never rewritten.
 * Before normalizer version 3 the classifier had no AI-assistant branch, so a
 * ChatGPT or Gemini signup was stored as `social` (the first classifier matched
 * substrings, and "chatgpt.com" contains "t.co"), `organic` (it saw "google" in
 * gemini.google.com) or `referral` (the label-boundary rules that replaced it
 * did not know assistants). Those rows still carry the first-touch evidence
 * that names the assistant.
 *
 * Reports therefore never group, filter or show the stored column directly.
 * They read {@see reported()} in PHP or {@see sql()} in a query: a stored row is
 * reported as `ai_assistant` when its own first-touch medium, source or
 * referrer names an assistant under the same precedence the classifier uses
 * for new signups; every other row is reported exactly as stored. Nothing is
 * backfilled. Taking a host out of {@see AiAssistantSources} restores the stored
 * reading for history, and a new signup already stores `ai_assistant`, which
 * this rule leaves as it is.
 */
final class AcquisitionChannel
{
    public const AI_ASSISTANT = 'ai_assistant';

    /**
     * Every channel, in the order reports and filters list them. A null or
     * empty stored channel is untracked, never one of these.
     */
    public const ALL = ['organic', 'ai_assistant', 'paid', 'social', 'referral', 'email', 'direct'];

    /**
     * The channel to report for a stored account.
     *
     * Precedence mirrors the classifier: a recorded paid channel always stands,
     * an explicit medium decides on its own, then the campaign source, and only
     * then the referrer. An untracked row stays untracked, so coverage counts
     * are unaffected.
     */
    public static function reported(?string $stored, ?string $source, ?string $medium, ?string $referrerDomain): ?string
    {
        if ($stored === null || $stored === '' || $stored === 'paid') {
            return $stored;
        }
        if (self::token($medium) !== null) {
            return AiAssistantSources::isMedium($medium) ? self::AI_ASSISTANT : $stored;
        }
        if (self::token($source) !== null) {
            return AiAssistantSources::isSource($source) ? self::AI_ASSISTANT : $stored;
        }

        return AiAssistantSources::isReferrer($referrerDomain) ? self::AI_ASSISTANT : $stored;
    }

    /**
     * {@see reported()} for an account row. The row must carry
     * `acquisition_channel`, `first_utm_source`, `first_utm_medium` and
     * `first_referrer_domain`; select all four when narrowing a query.
     */
    public static function forUser(object $user): ?string
    {
        return self::reported(
            $user->acquisition_channel ?? null,
            $user->first_utm_source ?? null,
            $user->first_utm_medium ?? null,
            $user->first_referrer_domain ?? null,
        );
    }

    /**
     * {@see reported()} as a SQL expression over the same four columns, for
     * GROUP BY, WHERE and ORDER BY on Postgres and SQLite alike.
     *
     * The lists are constants, so they are inlined as literals rather than
     * bound: an identical expression text is what lets Postgres accept the
     * same CASE in both SELECT and GROUP BY. Every literal is checked against a
     * strict character set first, so nothing here can carry a quote or a LIKE
     * wildcard.
     *
     * Lowercasing must match PHP's `strtolower()`, which folds ASCII only.
     * SQLite's LOWER() already does; Postgres folds by locale (`İ` becomes
     * `i`), so there it lowercases under the "C" collation.
     */
    public static function sql(string $table = 'users', ?string $driver = null): string
    {
        $driver ??= DB::connection()->getDriverName();
        $column = fn (string $name) => $table === '' ? $name : "{$table}.{$name}";
        $token = fn (string $name) => $driver === 'pgsql'
            ? 'LOWER(TRIM(' . $column($name) . ') COLLATE "C")'
            : 'LOWER(TRIM(' . $column($name) . '))';
        $stored = $column('acquisition_channel');
        $medium = $token('first_utm_medium');
        $source = $token('first_utm_source');
        $referrer = $token('first_referrer_domain');
        $ai = self::literal(self::AI_ASSISTANT);

        return 'CASE'
            . " WHEN {$stored} IS NULL OR {$stored} = '' OR {$stored} = 'paid' THEN {$stored}"
            . " WHEN {$medium} <> '' THEN CASE WHEN {$medium} IN (" . self::literals(AiAssistantSources::MEDIUMS) . ") THEN {$ai} ELSE {$stored} END"
            . " WHEN {$source} <> '' THEN CASE WHEN " . self::matches($source, AiAssistantSources::SOURCE_ALIASES) . " THEN {$ai} ELSE {$stored} END"
            . ' WHEN ' . self::matches($referrer, AiAssistantSources::APP_PACKAGES) . " THEN {$ai}"
            . " ELSE {$stored} END";
    }

    /**
     * Exact membership in `$exact` or in the assistant hosts, or a subdomain of
     * a host — the SQL twin of AiAssistantSources' label-boundary matching.
     */
    private static function matches(string $expression, array $exact): string
    {
        $clauses = ["{$expression} IN (" . self::literals([...$exact, ...AiAssistantSources::HOSTS]) . ')'];
        foreach (AiAssistantSources::HOSTS as $host) {
            if (!preg_match('/^[a-z0-9.-]+$/', $host)) {
                throw new LogicException("Unsafe assistant host for a LIKE pattern: {$host}");
            }
            $clauses[] = "{$expression} LIKE '%.{$host}'";
        }

        return '(' . implode(' OR ', $clauses) . ')';
    }

    private static function literals(array $values): string
    {
        return implode(', ', array_map(self::literal(...), $values));
    }

    private static function literal(string $value): string
    {
        if (!preg_match('/^[a-z0-9._-]+$/', $value)) {
            throw new LogicException("Unsafe acquisition literal: {$value}");
        }

        return "'{$value}'";
    }

    private static function token(?string $value): ?string
    {
        $value = $value === null ? '' : strtolower(trim($value));

        return $value === '' ? null : $value;
    }
}
