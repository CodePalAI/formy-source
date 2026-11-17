<?php

namespace App\Service\Studio;

use App\Enums\SettingsKey;
use App\Models\Setting;
use InvalidArgumentException;
use Throwable;

/**
 * How Document Studio's chat asks the model, tuned without a deploy
 * (`studio:ai-calls`). Each request of a call is a leg: the first
 * (`primary`), the second a hedged call sends when the first has not
 * answered (`hedge`), and the quiet once-more after an understanding
 * stalled on both (`retry`), then its fallback without the model. A leg may
 * ask another model or another processing tier: the stalls of October 21-23
 * were gpt-6.1-sol's alone (B-F05: never nano's or mini's in the same
 * minutes), so only a leg on another model, or another tier, is not stuck
 * when the first is.
 *
 * Nothing set is the config, as before: every leg on the chat's model, at
 * the Standard tier, at the config's times, and no once-more.
 */
final class StudioAiCalls
{
    /** The tiers a leg may ask for: Standard, Priority (twice the price), Flex. */
    public const TIERS = ['default', 'priority', 'flex'];

    /** An understanding's every request together, at most, in seconds: its hedged call (25 s), then once more (15 s). */
    public const BUDGET = 40;

    /** The calls whose legs may be tuned: hedged ones. */
    public const CALLS = ['understand', 'document'];

    /** What may be set, each with what it takes. */
    public const KEYS = [
        'understand.tier' => 'tier',
        'understand.hedge_after' => 'seconds',
        'understand.hedge_within' => 'whole_seconds',
        'understand.hedge_model' => 'model',
        'understand.hedge_tier' => 'tier',
        'document.tier' => 'tier',
        'document.hedge_after' => 'seconds',
        'document.hedge_within' => 'whole_seconds',
        'document.hedge_model' => 'model',
        'document.hedge_tier' => 'tier',
        'retry.on' => 'switch',
        'retry.model' => 'model',
        'retry.tier' => 'tier',
        'retry.within' => 'whole_seconds',
        'budget' => 'whole_seconds',
    ];

    /** @return array<string, mixed> what was set and kept, nothing else; a setting that cannot be read is none */
    public static function stored(): array
    {
        try {
            $value = Setting::get(SettingsKey::STUDIO_AI_CALLS);
        } catch (Throwable) {
            return [];
        }

        return is_array($value['values'] ?? null) ? $value['values'] : [];
    }

    /** When the settings were last changed, and by whom; null when never. */
    public static function changed(): ?string
    {
        try {
            $value = Setting::get(SettingsKey::STUDIO_AI_CALLS);
        } catch (Throwable) {
            return null;
        }

        return is_array($value) && isset($value['at']) ? $value['at'] . (isset($value['by']) ? ' by ' . $value['by'] : '') : null;
    }

    /** One value as set, or null where nothing is. */
    public static function get(string $key): mixed
    {
        return self::stored()[$key] ?? null;
    }

    /**
     * Sets values (each already {@see parse()}d; null takes one out), saying
     * who and when.
     *
     * @param  array<string, mixed>  $values
     */
    public static function set(array $values, ?string $by = null): void
    {
        $stored = self::stored();
        foreach ($values as $key => $value) {
            if (! array_key_exists($key, self::KEYS)) {
                throw new InvalidArgumentException("there is no setting \"{$key}\".");
            }
            if ($value === null) {
                unset($stored[$key]);
            } else {
                $stored[$key] = $value;
            }
        }
        ksort($stored);

        Setting::set(SettingsKey::STUDIO_AI_CALLS, ['values' => $stored, 'by' => $by, 'at' => now()->toIso8601String()]);
    }

    /**
     * A value as typed, checked: a tier of {@see TIERS}, a model the usage
     * log prices, seconds, or on/off. "null" takes the setting out.
     *
     * @throws InvalidArgumentException saying what is wrong
     */
    public static function parse(string $key, string $raw): mixed
    {
        $kind = self::KEYS[$key] ?? throw new InvalidArgumentException("there is no setting \"{$key}\"; one of: " . implode(', ', array_keys(self::KEYS)) . '.');
        $raw = trim($raw);
        if (in_array(strtolower($raw), ['null', ''], true)) {
            return null;
        }

        return match ($kind) {
            'tier' => in_array($raw, self::TIERS, true) ? $raw : throw new InvalidArgumentException("{$key}: a tier is one of " . implode(', ', self::TIERS) . '.'),
            'model' => in_array($raw, self::models(), true) ? $raw : throw new InvalidArgumentException("{$key}: \"{$raw}\" is not a model the usage log prices; one of " . implode(', ', self::models()) . '.'),
            'switch' => match (strtolower($raw)) {
                'on', 'true', '1' => true,
                'off', 'false', '0' => false,
                default => throw new InvalidArgumentException("{$key}: on or off."),
            },
            'seconds' => is_numeric($raw) && (float) $raw > 0 && (float) $raw <= 120 ? (float) $raw : throw new InvalidArgumentException("{$key}: seconds, more than 0 and at most 120."),
            default => ctype_digit($raw) && (int) $raw >= 5 && (int) $raw <= 120 ? (int) $raw : throw new InvalidArgumentException("{$key}: whole seconds, from 5 to 120."),
        };
    }

    /** @return list<string> the models a leg may ask: those the usage log or the review prices */
    public static function models(): array
    {
        return array_values(array_unique([
            ...array_keys((array) config('ai_usage.pricing.models', [])),
            ...array_keys((array) config('review.prices', [])),
        ]));
    }

    /**
     * Whether a stalled understanding is asked once more: `retry.on`; before
     * that was set, the switch `studio:stall-retry` kept on its own.
     */
    public static function retryOn(): bool
    {
        $on = self::get('retry.on');
        if (is_bool($on)) {
            return $on;
        }
        try {
            return (Setting::get(SettingsKey::STUDIO_STALL_RETRY)['on'] ?? false) === true;
        } catch (Throwable) {
            return false;
        }
    }

    /** An understanding's every request together, at most, in seconds. */
    public static function budget(): int
    {
        return (int) (self::get('budget') ?? self::BUDGET);
    }

    /**
     * A call's first request's tier, and its hedge's when, by when, on which
     * model and tier, as set; null where nothing is (the config's, the
     * chat's model, Standard).
     *
     * @return array{tier: ?string, after: ?float, within: ?int, hedge_model: ?string, hedge_tier: ?string}
     */
    public static function call(string $name): array
    {
        $stored = self::stored();

        return [
            'tier' => $stored["{$name}.tier"] ?? null,
            'after' => isset($stored["{$name}.hedge_after"]) ? (float) $stored["{$name}.hedge_after"] : null,
            'within' => isset($stored["{$name}.hedge_within"]) ? (int) $stored["{$name}.hedge_within"] : null,
            'hedge_model' => $stored["{$name}.hedge_model"] ?? null,
            'hedge_tier' => $stored["{$name}.hedge_tier"] ?? null,
        ];
    }

    /**
     * The once-more's model, tier and wait, as set; null where nothing is
     * (the chat's model, Standard, `studio.chat.timeouts.understand_retry`).
     *
     * @return array{model: ?string, tier: ?string, within: ?int}
     */
    public static function retry(): array
    {
        $stored = self::stored();

        return [
            'model' => $stored['retry.model'] ?? null,
            'tier' => $stored['retry.tier'] ?? null,
            'within' => isset($stored['retry.within']) ? (int) $stored['retry.within'] : null,
        ];
    }
}
