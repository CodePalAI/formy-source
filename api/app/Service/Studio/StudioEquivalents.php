<?php

namespace App\Service\Studio;

use App\Enums\SettingsKey;
use App\Models\Setting;
use Illuminate\Support\Facades\Cache;
use InvalidArgumentException;
use RuntimeException;
use Throwable;

/**
 * A name's equivalent in the library's other language, as code knows it
 * without a model: from the workspace's profile (its own names in Hebrew and
 * Arabic, {@see StudioProfile::equivalents()}), then as the library confirmed
 * it before for the same phrase (kept 30 days, `remember_equivalents`).
 * Either is a proposal like a model's: grounded by counts where it is used.
 * The chat vets the Arabic it did not get from the profile before it is a
 * change's Arabic row or kept ({@see StudioChat::vetEquivalents()}), as the
 * switch says ({@see vetting()}): enforced, what it refuses is never kept,
 * a pair kept before that it refuses is forgotten, and one that holds the
 * Arabic the profile gives another name is never given out.
 */
final class StudioEquivalents
{
    /**
     * How the chat vets the Arabic it did not get from the profile: not at
     * all (`off`), said in the turn's trace with nothing refused (`trace`),
     * or refused (`enforce`).
     */
    public const VETTING = ['off', 'trace', 'enforce'];

    /**
     * Until switched: said, nothing refused - the plans and what is kept as
     * before, while the trace shows what enforcing would refuse, on the
     * library's own requests, before anything is.
     */
    private const VETTING_DEFAULT = 'trace';

    /** The switch as the turn being worked read it at its start ({@see pinned()}). */
    private static ?array $pinned = null;

    /**
     * The profile's other-language names for a phrase.
     *
     * @return list<array{language: string, phrase: string}>
     */
    public static function fromProfile(int $workspaceId, string $phrase): array
    {
        $phrase = self::key($phrase);
        $out = [];
        foreach (app(StudioProfile::class)->equivalents($workspaceId) as $pair) {
            if (self::key($pair['he']) === $phrase) {
                $out[] = ['language' => 'ar', 'phrase' => $pair['ar']];
            } elseif (self::key($pair['ar']) === $phrase) {
                $out[] = ['language' => 'he', 'phrase' => $pair['he']];
            }
        }

        return $out;
    }

    /**
     * What the library confirmed a phrase to be before (a find's), or what
     * was proposed for it (a new text's).
     *
     * @return list<array{language: string, phrase: string}>
     */
    public static function remembered(int $workspaceId, string $phrase, string $role): array
    {
        $key = self::rememberedKey($workspaceId, $phrase, $role);
        if (! config('studio.chat.remember_equivalents', true) || $key === null) {
            return [];
        }
        $kept = array_values(array_filter((array) Cache::get($key, []), 'is_array'));
        if ($kept === [] || self::vetting() !== 'enforce' || preg_match('/\p{Hebrew}/u', $phrase) !== 1) {
            return $kept;
        }
        // Enforced, never another name's Arabic, whoever reads it (a plan the
        // request path compiles, the bank-fields question, an edited query):
        // one the profile gives another name is forgotten.
        $lookup = app(StudioArabicLookup::class);
        $own = array_values(array_filter($kept, static fn (array $equivalent) => ($equivalent['language'] ?? null) !== 'ar' || ! is_string($equivalent['phrase'] ?? null)
            || $lookup->claimedInProfile($workspaceId, $phrase, $equivalent['phrase']) === null));
        if (count($own) < count($kept)) {
            self::keep($key, $own);
        }

        return $own;
    }

    /**
     * Forget one equivalent kept for a phrase: one the chat refused as
     * another name's, kept before it was enforced.
     */
    public static function forget(int $workspaceId, string $phrase, string $role, string $equivalent): void
    {
        $key = self::rememberedKey($workspaceId, $phrase, $role);
        if ($key === null) {
            return;
        }
        $kept = array_values(array_filter((array) Cache::get($key, []), 'is_array'));
        $left = array_values(array_filter($kept, static fn (array $one) => mb_strtolower(StudioTextAnalyzer::canonical((string) ($one['phrase'] ?? ''))) !== mb_strtolower(StudioTextAnalyzer::canonical($equivalent))));
        if (count($left) < count($kept)) {
            self::keep($key, $left);
        }
    }

    /** How the chat vets the Arabic it did not get from the profile ({@see VETTING}). */
    public static function vetting(): string
    {
        return (self::$pinned ?? self::read())['mode'];
    }

    /**
     * A turn's work with the vetting read once, at its start: switched while
     * it runs, the turn vets and keeps pairs as it began - never refusing
     * with one mode and keeping under another's key.
     *
     * @template T
     *
     * @param  callable(): T  $work
     * @return T
     */
    public static function pinned(callable $work): mixed
    {
        $outer = self::$pinned;
        self::$pinned ??= self::read();
        try {
            return $work();
        } finally {
            self::$pinned = $outer;
        }
    }

    /**
     * Switches how the chat vets them, saying who and when. Switched into
     * enforcing, what was kept before - while nothing was refused - is
     * forgotten: kept from then on under another key ({@see rememberedKey()}),
     * every reader's.
     */
    public static function vetTo(string $mode, ?string $by = null): void
    {
        if (! in_array($mode, self::VETTING, true)) {
            throw new InvalidArgumentException('Vetting is one of ' . implode(', ', self::VETTING) . '.');
        }
        $now = self::read();
        if ($now['enforced'] === null) {
            // Never a count written over one that cannot be read: pairs kept since would be read again.
            throw new RuntimeException('The vetting switch cannot be read; it was not switched.');
        }
        $enforced = $now['enforced'] + ($mode === 'enforce' && $now['mode'] !== 'enforce' ? 1 : 0);
        Setting::set(SettingsKey::STUDIO_VET_EQUIVALENTS, ['mode' => $mode, 'by' => $by, 'at' => now()->toIso8601String()] + ($enforced > 0 ? ['enforced' => $enforced] : []));
    }

    /**
     * The switch as `studio:vet-equivalents --status` says it; `enforced`
     * null when it cannot be read.
     *
     * @return array{mode: string, by: ?string, at: ?string, enforced: ?int}
     */
    public static function vettingState(): array
    {
        try {
            $state = (array) (Setting::get(SettingsKey::STUDIO_VET_EQUIVALENTS) ?? []);
        } catch (Throwable) {
            $state = [];
        }
        $read = self::read();

        return ['mode' => $read['mode'], 'by' => $state['by'] ?? null, 'at' => $state['at'] ?? null, 'enforced' => $read['enforced']];
    }

    /**
     * Where a phrase's equivalents are kept: under each switch into
     * enforcing its own key, so nothing kept before it is read again; before
     * any, as it always was. Null when the switch cannot be read: nothing is
     * read or kept then, rather than what may be another name's.
     */
    public static function rememberedKey(int $workspaceId, string $phrase, string $role): ?string
    {
        $enforced = (self::$pinned ?? self::read())['enforced'];
        if ($enforced === null) {
            return null;
        }

        return 'studio:equivalents:' . ($enforced > 0 ? 'v' . $enforced . ':' : '') . $workspaceId . ':' . $role . ':' . md5(mb_strtolower(StudioTextAnalyzer::canonical($phrase)));
    }

    /**
     * The switch as it is: its mode, and how many times it was switched into
     * enforcing - null when it cannot be read.
     *
     * @return array{mode: string, enforced: ?int}
     */
    private static function read(): array
    {
        try {
            $state = (array) (Setting::get(SettingsKey::STUDIO_VET_EQUIVALENTS) ?? []);
        } catch (Throwable) {
            return ['mode' => self::VETTING_DEFAULT, 'enforced' => null];
        }

        return [
            'mode' => in_array($state['mode'] ?? null, self::VETTING, true) ? $state['mode'] : self::VETTING_DEFAULT,
            'enforced' => max(0, (int) ($state['enforced'] ?? 0)),
        ];
    }

    /**
     * Keep what a phrase was confirmed to be in the library's other
     * language (a find's), or proposed to be (a new text's), with what was
     * kept for it before, for `remember_equivalents_days`.
     *
     * @param  list<array{language: string, phrase: string}>  $equivalents
     */
    public static function remember(int $workspaceId, string $phrase, string $role, array $equivalents): void
    {
        $equivalents = array_map(static fn (array $equivalent) => ['language' => $equivalent['language'], 'phrase' => $equivalent['phrase']], $equivalents);
        $key = self::rememberedKey($workspaceId, $phrase, $role);
        if (! config('studio.chat.remember_equivalents', true) || $equivalents === [] || $key === null) {
            return;
        }
        self::keep($key, StudioDsl::equivalents([...$equivalents, ...(array) Cache::get($key, [])], $phrase));
    }

    /** @param  list<array<string, mixed>>  $equivalents */
    private static function keep(string $key, array $equivalents): void
    {
        if ($equivalents === []) {
            Cache::forget($key);

            return;
        }
        Cache::put($key, array_map(static fn (array $equivalent) => ['language' => $equivalent['language'], 'phrase' => $equivalent['phrase']], $equivalents), now()->addDays((int) config('studio.chat.remember_equivalents_days', 30)));
    }

    /**
     * The Arabic of each Hebrew change in a plan a model wrote (the R1
     * request path, {@see StudioPlanCompiler}): each find's and each new
     * text's, from the profile first, else as remembered.
     *
     * @param  array<string, mixed>  $plan
     * @return list<array{of: string, language: string, phrase: string, role: string}>
     */
    public static function forPlan(int $workspaceId, array $plan): array
    {
        $said = [];
        foreach ((array) ($plan['rules'] ?? []) as $rule) {
            $pairs = match ($rule['type'] ?? null) {
                'rename_entity' => ($rule['language'] ?? 'he') === 'he' ? [['find' => $rule['find'], 'replace' => $rule['replace']]] : [],
                'replace_text' => (array) ($rule['pairs'] ?? []),
                default => [],
            };
            foreach ($pairs as $pair) {
                $said[] = ['find', (string) ($pair['find'] ?? '')];
                $said[] = ['new_text', (string) ($pair['replace'] ?? '')];
            }
        }

        $out = [];
        foreach ($said as [$role, $phrase]) {
            if (trim($phrase) === '') {
                continue;
            }
            $found = self::fromProfile($workspaceId, $phrase);
            foreach ($found !== [] ? $found : self::remembered($workspaceId, $phrase, $role) as $equivalent) {
                if (($equivalent['language'] ?? null) === 'ar') {
                    $out[] = ['of' => StudioTextAnalyzer::canonical($phrase), 'language' => 'ar', 'phrase' => (string) $equivalent['phrase'], 'role' => $role];
                }
            }
        }

        return $out;
    }

    /** A name as two of them are compared: its letters as matched, case aside. */
    private static function key(string $phrase): string
    {
        $phrase = StudioTextAnalyzer::canonical($phrase);

        return mb_strtolower(StudioArabic::isArabic($phrase) ? StudioArabic::fold($phrase) : $phrase);
    }
}
