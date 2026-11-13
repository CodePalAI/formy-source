<?php

namespace App\Service\CashCow;

/**
 * Reads the JavaScript-object-literal text CashCow emits as if it were JSON.
 *
 * The decrypted signed_request looks like
 * `{app:8,account_token:"XX-…==",device:"desktop",date:"635434038010761498", perms:"info,orders"}`:
 * keys are bare identifiers, so `json_decode` refuses it. This walks the text
 * once, quoting bare keys and normalising single-quoted strings, without ever
 * touching the inside of a string — `perms:"info,orders"` contains a comma
 * followed by a word, which a regex-based fix would happily corrupt.
 *
 * Strict JSON passes straight through, so CashCow fixing its serializer one day
 * changes nothing here.
 */
final class CashCowObjectLiteral
{
    private const MAX_DEPTH = 16;

    /** @return array<string,mixed>|null */
    public static function parse(string $text): ?array
    {
        $text = trim($text);

        if ($text === '' || $text[0] !== '{') {
            return null;
        }

        $strict = json_decode($text, true, self::MAX_DEPTH);

        if (is_array($strict)) {
            return $strict;
        }

        $normalized = self::normalize($text);

        if ($normalized === null) {
            return null;
        }

        $decoded = json_decode($normalized, true, self::MAX_DEPTH);

        return is_array($decoded) ? $decoded : null;
    }

    private static function normalize(string $text): ?string
    {
        $out = '';
        $length = strlen($text);
        $i = 0;

        while ($i < $length) {
            $char = $text[$i];

            if ($char === '"' || $char === "'") {
                $string = self::readString($text, $i);

                if ($string === null) {
                    return null;
                }

                [$encoded, $i] = $string;
                $out .= $encoded;

                continue;
            }

            if (ctype_alpha($char) || $char === '_' || $char === '$') {
                $end = $i;

                while ($end < $length && (ctype_alnum($text[$end]) || $text[$end] === '_' || $text[$end] === '$')) {
                    $end++;
                }

                $word = substr($text, $i, $end - $i);
                $next = $end;

                while ($next < $length && ctype_space($text[$next])) {
                    $next++;
                }

                $out .= ($next < $length && $text[$next] === ':') ? '"'.$word.'"' : $word;
                $i = $end;

                continue;
            }

            $out .= $char;
            $i++;
        }

        // A trailing comma is legal in a literal and fatal in JSON.
        return (string) preg_replace('/,\s*([}\]])/', '$1', $out);
    }

    /**
     * Re-emits one quoted string as a JSON string literal.
     *
     * @return array{0:string,1:int}|null the JSON-encoded string and the index after its closing quote
     */
    private static function readString(string $text, int $start): ?array
    {
        $quote = $text[$start];
        $length = strlen($text);
        $buffer = '';
        $i = $start + 1;

        while ($i < $length) {
            $char = $text[$i];

            if ($char === '\\' && $i + 1 < $length) {
                $next = $text[$i + 1];
                // `\'` is valid inside a single-quoted literal and invalid in JSON.
                $buffer .= ($next === "'") ? "'" : $char.$next;
                $i += 2;

                continue;
            }

            if ($char === $quote) {
                return ['"'.$buffer.'"', $i + 1];
            }

            // A double quote is plain text inside a single-quoted literal.
            $buffer .= ($quote === "'" && $char === '"') ? '\\"' : $char;
            $i++;
        }

        return null;
    }
}
