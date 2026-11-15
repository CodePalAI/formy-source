<?php

namespace App\Service\Studio;

use Illuminate\Support\Facades\Lang;

/**
 * Hebrew as Israelis write it: a phrase is quoted in straight double quotes
 * ("פקס"), not « » or „ “. Inside a quoted phrase, a double quote between two
 * letters is gershayim (דו״ח, ת״ז) and any other one becomes a single quote,
 * so the outer pair stays the only pair.
 */
final class StudioHebrew
{
    /** @var array<string, list<string>> placeholders each line quotes, by locale and key */
    private static array $quotedPlaceholders = [];

    /** "פקס" */
    public static function quote(string $phrase): string
    {
        return '"' . self::inner($phrase) . '"';
    }

    /** A phrase as it may sit inside quotes: דו״ח, and 'X' for a quote of its own. */
    public static function inner(string $phrase): string
    {
        $phrase = (string) preg_replace('/(?<=\p{Hebrew})"(?=\p{Hebrew})/u', '״', $phrase);

        return str_replace('"', "'", $phrase);
    }

    /**
     * The model's Hebrew with its quotation marks as Israelis type them:
     * «X», „X“ and “X” become "X". Only a pair is changed; a lone mark stays.
     */
    public static function straightQuotes(string $text): string
    {
        foreach (['/«([^«»\n]{1,300})»/u', '/„([^„“”\n]{1,300})[“”]/u', '/“([^“”\n]{1,300})”/u'] as $pair) {
            $text = (string) preg_replace_callback($pair, static fn (array $match) => self::quote($match[1]), $text);
        }

        return $text;
    }

    /**
     * A studio line with every placeholder it quotes made fit to sit inside
     * the quotes. `$count` picks the plural form.
     *
     * @param  array<string, mixed>  $replace
     */
    public static function trans(string $key, array $replace = [], ?int $count = null, ?string $locale = 'he'): string
    {
        foreach (self::quotedPlaceholders($key, $locale) as $name) {
            if (isset($replace[$name]) && is_string($replace[$name])) {
                $replace[$name] = self::inner($replace[$name]);
            }
        }

        return $count === null ? (string) trans($key, $replace, $locale) : trans_choice($key, $count, $replace, $locale);
    }

    /** @return list<string> */
    private static function quotedPlaceholders(string $key, ?string $locale): array
    {
        $cacheKey = ($locale ?? app()->getLocale()) . '|' . $key;
        if (! isset(self::$quotedPlaceholders[$cacheKey])) {
            $line = Lang::get($key, [], $locale);
            $names = [];
            if (is_string($line) && preg_match_all('/"([^"]*)"/u', $line, $quoted) > 0) {
                foreach ($quoted[1] as $inside) {
                    preg_match_all('/:([A-Za-z_]+)/', $inside, $placeholders);
                    $names = array_merge($names, $placeholders[1]);
                }
            }
            self::$quotedPlaceholders[$cacheKey] = array_values(array_unique($names));
        }

        return self::$quotedPlaceholders[$cacheKey];
    }
}
