<?php

namespace App\Service\Forms;

/**
 * A prefill link, written exactly as the share tab writes one.
 *
 * The share tab's "מילוי מראש ב-URL" builds its link in the browser with
 * `URLSearchParams` (`FormUrlPrefill.vue`): one parameter per field in form
 * order, a multiple-choice answer repeated under `<id>[]`, and the
 * `application/x-www-form-urlencoded` serialisation — a space is `+`, and
 * everything but ASCII letters, digits and `*-._` is percent-encoded.
 *
 * A link prepared anywhere else has to come out character for character the
 * same. Two spellings of one link are two things an owner can paste into a
 * spreadsheet and fail to recognise as the same client's, and a mismatch in
 * how `+` or `[]` is written is precisely the difference the public form reads
 * a value by.
 */
final class PrefillUrl
{
    /**
     * @param  string  $shareUrl  the form's public address, custom domain and slug included
     * @param  list<array{0: string, 1: string}>  $pairs  parameter name and value, in order
     */
    public static function build(string $shareUrl, array $pairs): string
    {
        $query = implode('&', array_map(
            static fn (array $pair): string => self::encode($pair[0]) . '=' . self::encode($pair[1]),
            $pairs,
        ));

        return $query === '' ? $shareUrl : $shareUrl . '?' . $query;
    }

    /**
     * The `application/x-www-form-urlencoded` byte serialiser.
     *
     * `urlencode()` differs from it in exactly one character: it encodes `*`,
     * which the WHATWG serialiser — and therefore `URLSearchParams` — leaves
     * as it is.
     */
    public static function encode(string $value): string
    {
        return str_replace('%2A', '*', urlencode($value));
    }
}
