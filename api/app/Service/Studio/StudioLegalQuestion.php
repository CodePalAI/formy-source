<?php

namespace App\Service\Studio;

use App\Enums\SettingsKey;
use App\Models\Setting;
use Throwable;

/**
 * Whether a plan that renames asks the legal question first: what to do
 * where the name stands in legal text (confidentiality waivers, bank
 * instructions, consents). Off by default since R4 (BTL, October 21: "too
 * stiff"): legal texts are changed like any other, while a law's name and a
 * protected term stay as they are either way. On, without a deploy
 * (`studio:legal-question --on`), the plan asks again, «לסמן לבדיקה» as its
 * default. A stored setting, never the plans or the feature flags.
 */
final class StudioLegalQuestion
{
    public static function asked(): bool
    {
        try {
            return (Setting::get(SettingsKey::STUDIO_LEGAL_QUESTION)['on'] ?? false) === true;
        } catch (Throwable) {
            return false;
        }
    }

    /** Switches it on or off, saying who and when. */
    public static function switchTo(bool $on, ?string $by = null): void
    {
        Setting::set(SettingsKey::STUDIO_LEGAL_QUESTION, ['on' => $on, 'by' => $by, 'at' => now()->toIso8601String()]);
    }

    /** @return array{on: bool, by: ?string, at: ?string} */
    public static function state(): array
    {
        $state = (array) (Setting::get(SettingsKey::STUDIO_LEGAL_QUESTION) ?? []);

        return ['on' => ($state['on'] ?? false) === true, 'by' => $state['by'] ?? null, 'at' => $state['at'] ?? null];
    }
}
