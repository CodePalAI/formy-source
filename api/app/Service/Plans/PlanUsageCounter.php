<?php

namespace App\Service\Plans;

use Illuminate\Support\Facades\DB;

/**
 * Monthly usage counters for metered capabilities.
 *
 * Two capabilities cost Formy real money per use: an AI generation buys OpenAI
 * tokens, and a WhatsApp/SMS message buys a Twilio delivery. Both therefore
 * need a *quota*, and a quota needs a counter that survives a cache flush —
 * otherwise a routine deploy silently refills every account's paid capacity.
 *
 * The period is always the calendar month, even for annual subscribers whose
 * signature allowance pools across a year. Pooling a year of messaging credits
 * would let a single account spend twelve months of Twilio budget in its first
 * week, which is the one failure mode a per-message cost cannot absorb.
 */
class PlanUsageCounter
{
    public const METRIC_AI_GENERATIONS = 'ai_generations';
    public const METRIC_MESSAGING_CREDITS = 'messaging_credits';

    public const SCOPE_USER = 'user';
    public const SCOPE_WORKSPACE = 'workspace';

    public static function currentPeriod(): string
    {
        return now()->format('Y-m');
    }

    /**
     * How much of `$metric` this scope has consumed in the selected month.
     */
    public static function used(
        string $scopeType,
        int|string|null $scopeId,
        string $metric,
        ?string $period = null,
    ): int {
        $period = self::resolvePeriod($period);
        if ($scopeId === null) {
            return 0;
        }

        return (int) DB::table('plan_usage_counters')
            ->where('scope_type', $scopeType)
            ->where('scope_id', (int) $scopeId)
            ->where('metric', $metric)
            ->where('period', $period)
            ->value('used');
    }

    /**
     * Consume `$amount` units and return the new total.
     *
     * The increment is done as one database upsert rather than read-modify-write
     * in PHP, so two concurrent submissions cannot both read the same value and
     * collectively overshoot the quota. It also remains safe inside a caller's
     * transaction: catching a losing INSERT is not viable on PostgreSQL because
     * the constraint error aborts that transaction before a retry can run.
     *
     * The returned total is a re-read, not the value this particular increment
     * produced, so a burst can hand two callers the same (already inflated)
     * number. That is deliberate: the counter only ever rises within a period,
     * so the caller that reads an over-limit total is never one that should
     * have been allowed through, and callers that compare the return value
     * against a cap therefore cannot let usage settle above it. What they can
     * do, at a simultaneous boundary burst, is refuse a claim that would have
     * fit — a transient, self-correcting refusal rather than an overspend.
     * Returning the increment's own value would need `UPDATE ... RETURNING`
     * (absent on MySQL) or a row lock on a hot path, which is not worth it.
     */
    public static function increment(
        string $scopeType,
        int|string|null $scopeId,
        string $metric,
        int $amount = 1,
        ?string $period = null,
    ): int {
        $period = self::resolvePeriod($period);
        if ($scopeId === null || $amount < 1) {
            return self::used($scopeType, $scopeId, $metric, $period);
        }

        $keys = [
            'scope_type' => $scopeType,
            'scope_id' => (int) $scopeId,
            'metric' => $metric,
            'period' => $period,
        ];

        $timestamp = now();

        DB::table('plan_usage_counters')->upsert(
            [$keys + [
                'used' => $amount,
                'created_at' => $timestamp,
                'updated_at' => $timestamp,
            ]],
            ['scope_type', 'scope_id', 'metric', 'period'],
            [
                'used' => DB::raw('plan_usage_counters.used + ' . $amount),
                'updated_at' => $timestamp,
            ],
        );

        return self::used($scopeType, $scopeId, $metric, $period);
    }

    /**
     * Give back units charged for work that never happened — a Twilio send
     * that failed outright, an AI job that died before calling the model.
     * Never drops below zero.
     *
     * `$period` is the month the *charge* was written to, which is not always
     * the month the refund runs in: an AI job may be accepted at 23:59 on the
     * last of the month and fail up to three minutes later (`GenerateAiForm`
     * has `$timeout = 180`). Defaulting to the current period would then miss
     * the row entirely — charging the customer for an error — or, worse,
     * decrement the new month's counter and hand out a free generation in a
     * month where nothing failed. Callers that charge and refund in one request
     * can leave it null.
     */
    public static function refund(
        string $scopeType,
        int|string|null $scopeId,
        string $metric,
        int $amount = 1,
        ?string $period = null,
    ): void {
        if ($scopeId === null || $amount < 1) {
            return;
        }

        DB::table('plan_usage_counters')
            ->where('scope_type', $scopeType)
            ->where('scope_id', (int) $scopeId)
            ->where('metric', $metric)
            ->where('period', $period ?? self::currentPeriod())
            ->where('used', '>=', $amount)
            ->decrement('used', $amount, ['updated_at' => now()]);
    }

    /** The period a charge made at `$chargedAt` was written to. */
    public static function periodFor(\DateTimeInterface $chargedAt): string
    {
        return $chargedAt->format('Y-m');
    }

    private static function resolvePeriod(?string $period): string
    {
        $period ??= self::currentPeriod();
        if (!preg_match('/\A[0-9]{4}-(?:0[1-9]|1[0-2])\z/', $period)) {
            throw new \InvalidArgumentException('Invalid usage counter period.');
        }

        return $period;
    }
}
