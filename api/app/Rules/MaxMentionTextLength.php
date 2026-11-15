<?php

namespace App\Rules;

use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

/**
 * Caps a mention-composed field by what its author actually wrote.
 *
 * A mention is stored as an HTML span carrying the field's id, its name, a
 * fallback and sometimes a date part — around 220 characters for a word or two
 * on screen. Counting the stored string therefore measures our serialisation
 * rather than the author's input: a folder path reading
 * `חשבונית.שנה / אופן התשלום` is 39 characters to the person who typed it and
 * 640 to `max:500`, so they are told they have exceeded a limit they are
 * nowhere near, on a field they cannot shorten without deleting a field they
 * need.
 *
 * So the limit is applied to the text, and a separate, generous byte ceiling
 * keeps the stored value bounded for the database.
 */
final class MaxMentionTextLength implements ValidationRule
{
    public function __construct(
        private readonly int $maxCharacters,
        private readonly int $maxStoredBytes = 8000,
    ) {
    }

    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (! is_string($value) || $value === '') {
            return;
        }

        // `:attribute` is left in the string deliberately. Laravel substitutes
        // it later using the request's attribute map, which is where the
        // human label lives; resolving it here hands the author the raw key
        // `data.folder_path` instead.
        if (strlen($value) > $this->maxStoredBytes) {
            // Reached only by a value whose visible text is *under* the limit,
            // so quoting a character count would tell the author their short
            // path is too long.
            $fail('validation.mention_field_too_complex')->translate();

            return;
        }

        if (mb_strlen(self::visibleText($value)) > $this->maxCharacters) {
            $fail('validation.max.string')->translate(['max' => $this->maxCharacters]);
        }
    }

    /**
     * What the author sees: mention chips reduced to their labels, markup gone.
     */
    public static function visibleText(string $value): string
    {
        $text = strip_tags($value);

        return html_entity_decode($text, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    }
}
