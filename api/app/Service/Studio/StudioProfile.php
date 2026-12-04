<?php

namespace App\Service\Studio;

use App\Models\Workspace;
use InvalidArgumentException;

/**
 * What a library's own organisation puts in the studio: the example
 * requests on its request bar, the statutory phrases a change of its names
 * keeps, the names worth counting whenever they occur, its names in both of
 * its forms' languages (Hebrew and Arabic), and the emblem a logo change puts
 * in with its alt text. Kept in the workspace's settings
 * (`settings.studio`); a library with none gets the generic set, nothing
 * about any one organisation, and no emblem but its own template's.
 */
class StudioProfile
{
    public const KEY = 'studio';

    /** Emblems a profile may name: a file the studio ships, by its name. */
    public const LOGOS = ['builtin:btl_emblem' => 'studio/btl_emblem.png'];

    public const MAX_EXAMPLES = 4;

    public const MAX_PHRASES = 30;

    public const MAX_TERMS = 20;

    private const MAX_EQUIVALENTS = 20;

    public const MAX_LENGTH = 200;

    /** What a workspace's own admins may change; the emblem stays with Formy's staff. */
    public const EDITABLE = ['examples', 'protected_phrases', 'terms'];

    /**
     * Every key of a profile, in the order a change of them is named: what
     * an organisation's setup copies, and clears, as one profile - its names
     * in Hebrew and Arabic with the rest.
     */
    public const KEYS = [...self::EDITABLE, 'equivalents', 'logo', 'logo_alt_he'];

    /** Each list key's ceiling, as the editors show it. */
    public const LIMITS = [
        'examples' => self::MAX_EXAMPLES,
        'protected_phrases' => self::MAX_PHRASES,
        'terms' => self::MAX_TERMS,
    ];

    /**
     * The request bar's example requests: the workspace's own, else the
     * generic set any form library can ask.
     *
     * @return array{examples: list<string>, source: string}
     */
    public function examples(Workspace $workspace): array
    {
        $own = $this->get($workspace)['examples'] ?? null;

        return is_array($own) && $own !== []
            ? ['examples' => array_slice($own, 0, self::MAX_EXAMPLES), 'source' => 'workspace']
            : ['examples' => self::defaultExamples(), 'source' => 'default'];
    }

    /** @return list<string> */
    public static function defaultExamples(): array
    {
        return array_values(array_filter((array) trans('studio.profile.examples', [], 'he'), 'is_string'));
    }

    /**
     * The statutory phrases the workspace keeps out of any change of its
     * names; null when it has none of its own, and they are derived.
     *
     * @return list<string>|null
     */
    public function protectedPhrases(Workspace|int $workspace): ?array
    {
        $phrases = $this->get($workspace)['protected_phrases'] ?? null;

        return is_array($phrases) ? $phrases : null;
    }

    /**
     * The organisation's names as its forms print them in Hebrew and in
     * Arabic («המוסד לביטוח לאומי» / «مؤسسة التأمين الوطني»): a question or a
     * change of one is about the other too, whatever a model says.
     *
     * @return list<array{he: string, ar: string}>
     */
    public function equivalents(Workspace|int $workspace): array
    {
        return array_values(array_filter((array) ($this->get($workspace)['equivalents'] ?? []), static fn ($pair) => is_array($pair)
            && is_string($pair['he'] ?? null) && is_string($pair['ar'] ?? null)));
    }

    /** @return list<string> names counted whenever they occur, whatever a request says */
    public function terms(Workspace|int $workspace): array
    {
        return (array) ($this->get($workspace)['terms'] ?? []);
    }

    /**
     * The emblem the profile names, as a file the studio ships, with its
     * alt text; null when it names none.
     *
     * @return array{path: string, alt_he: string}|null
     */
    public function logo(Workspace|int $workspace): ?array
    {
        $profile = $this->get($workspace);
        $file = self::LOGOS[$profile['logo'] ?? ''] ?? null;

        return $file === null ? null : ['path' => resource_path($file), 'alt_he' => (string) ($profile['logo_alt_he'] ?? '')];
    }

    /**
     * The profile as its editors show it: each list as stored (null where
     * the default applies), the defaults behind them and the ceilings.
     *
     * @return array{profile: array{examples: list<string>|null, protected_phrases: list<string>|null, terms: list<string>, logo: string|null, logo_alt_he: string|null}, defaults: array{examples: list<string>}, limits: array<string, int>}
     */
    public function forEditor(Workspace|int $workspace): array
    {
        $profile = $this->get($workspace);
        $list = static fn ($value) => is_array($value) ? array_values(array_filter($value, 'is_string')) : null;
        $examples = $list($profile['examples'] ?? null);

        return [
            'profile' => [
                'examples' => $examples === [] ? null : $examples,
                'protected_phrases' => $list($profile['protected_phrases'] ?? null),
                'terms' => $list($profile['terms'] ?? null) ?? [],
                'logo' => isset(self::LOGOS[$profile['logo'] ?? '']) ? (string) $profile['logo'] : null,
                'logo_alt_he' => is_string($profile['logo_alt_he'] ?? null) ? $profile['logo_alt_he'] : null,
            ],
            'defaults' => ['examples' => self::defaultExamples()],
            'limits' => self::LIMITS + ['length' => self::MAX_LENGTH],
        ];
    }

    /** @return array<string, mixed> the profile as stored now, whatever a model in hand last read */
    public function get(Workspace|int $workspace): array
    {
        $fresh = Workspace::query()->find($workspace instanceof Workspace ? $workspace->id : $workspace, ['id', 'settings']);
        $profile = $fresh?->settings[self::KEY] ?? null;

        return is_array($profile) ? $profile : [];
    }

    /**
     * Set the keys given; a key given as null is removed (back to the
     * generic default).
     *
     * @param  array{examples?: list<string>|null, protected_phrases?: list<string>|null, terms?: list<string>|null, equivalents?: list<array{he: string, ar: string}>|null, logo?: string|null, logo_alt_he?: string|null}  $changes
     * @return array<string, mixed> the profile as stored
     *
     * @throws InvalidArgumentException
     */
    public function put(Workspace $workspace, array $changes): array
    {
        $limits = self::LIMITS;
        $profile = $this->get($workspace);

        foreach ($changes as $key => $values) {
            if (! isset($limits[$key]) && ! in_array($key, ['logo', 'logo_alt_he', 'equivalents'], true)) {
                throw new InvalidArgumentException("unknown profile key {$key}");
            }
            if ($values === null) {
                unset($profile[$key]);

                continue;
            }
            if ($key === 'equivalents') {
                $profile[$key] = self::pairs((array) $values);

                continue;
            }
            if ($key === 'logo') {
                if (! is_string($values) || ! isset(self::LOGOS[$values])) {
                    throw new InvalidArgumentException('logo is one of: ' . implode(', ', array_keys(self::LOGOS)));
                }
                $profile[$key] = $values;

                continue;
            }
            if ($key === 'logo_alt_he') {
                $profile[$key] = self::strings([(string) $values], 1, $key)[0] ?? throw new InvalidArgumentException('logo_alt_he is a text');

                continue;
            }
            $profile[$key] = self::strings((array) $values, $limits[$key], $key);
        }

        $workspace->refresh();
        $settings = (array) ($workspace->settings ?? []);
        if ($profile === []) {
            unset($settings[self::KEY]);
        } else {
            $settings[self::KEY] = $profile;
        }
        $workspace->forceFill(['settings' => $settings])->save();

        return $profile;
    }

    /**
     * Each `{he, ar}`: a Hebrew name and the Arabic its forms print for it.
     *
     * @return list<array{he: string, ar: string}>
     *
     * @throws InvalidArgumentException
     */
    private static function pairs(array $values): array
    {
        $out = [];
        foreach ($values as $pair) {
            [$he] = self::strings([is_array($pair) ? ($pair['he'] ?? null) : null], 1, 'equivalents.he') + [null];
            [$ar] = self::strings([is_array($pair) ? ($pair['ar'] ?? null) : null], 1, 'equivalents.ar') + [null];
            if ($he === null || $ar === null || StudioArabic::isArabic($he) || ! StudioArabic::isArabic($ar)) {
                throw new InvalidArgumentException('equivalents: each entry is {"he": a Hebrew name, "ar": its Arabic}');
            }
            $out[$he . "\0" . $ar] = ['he' => $he, 'ar' => $ar];
        }
        if (count($out) > self::MAX_EQUIVALENTS) {
            throw new InvalidArgumentException('equivalents: at most ' . self::MAX_EQUIVALENTS . ' entries');
        }

        return array_values($out);
    }

    /**
     * @return list<string>
     *
     * @throws InvalidArgumentException
     */
    private static function strings(array $values, int $max, string $key): array
    {
        $out = [];
        foreach ($values as $value) {
            $text = is_string($value) ? trim((string) preg_replace('/\s+/u', ' ', $value)) : '';
            if ($text === '') {
                continue;
            }
            if (mb_strlen($text) > self::MAX_LENGTH) {
                throw new InvalidArgumentException("{$key}: each entry is at most " . self::MAX_LENGTH . ' characters');
            }
            $out[] = $text;
        }
        $out = array_values(array_unique($out));
        if (count($out) > $max) {
            throw new InvalidArgumentException("{$key}: at most {$max} entries");
        }

        return $out;
    }
}
