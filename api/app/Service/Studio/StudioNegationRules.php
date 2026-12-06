<?php

namespace App\Service\Studio;

use App\Enums\SettingsKey;
use App\Models\Setting;
use Throwable;

/**
 * Whether Document Studio reads "not" by the narrow patterns of 4(b)
 * (design v10, approved October 23; {@see StudioNegationPatterns}): off by
 * default, and off the chat reads a request's "not" exactly as before. On,
 * without a deploy (`studio:negation-rules --on`), a few exact sentence
 * shapes are read as they are meant, and nothing else changes. A stored
 * setting, never the plans or the feature flags.
 */
final class StudioNegationRules
{
    public static function on(): bool
    {
        try {
            return (Setting::get(SettingsKey::STUDIO_NEGATION_RULES)['on'] ?? false) === true;
        } catch (Throwable) {
            return false;
        }
    }

    /** Switches it on or off, saying who and when. */
    public static function switchTo(bool $on, ?string $by = null): void
    {
        Setting::set(SettingsKey::STUDIO_NEGATION_RULES, ['on' => $on, 'by' => $by, 'at' => now()->toIso8601String()]);
    }

    /** @return array{on: bool, by: ?string, at: ?string} */
    public static function state(): array
    {
        $state = (array) (Setting::get(SettingsKey::STUDIO_NEGATION_RULES) ?? []);

        return ['on' => ($state['on'] ?? false) === true, 'by' => $state['by'] ?? null, 'at' => $state['at'] ?? null];
    }
}
