<?php

namespace App\Open;

/**
 * The email notification's recipient field is a contenteditable, and each fixed
 * address in it is stored as a chip: a non-editable span carrying the address in
 * an attribute plus a remove button.
 *
 *   <span recipient="true" recipient-address="a@b.com" recipient-valid="true"
 *         contenteditable="false" class="recipient-item">a@b.com<button …>×</button></span>
 *
 * Every reader of that field strips tags to get at the addresses, which would
 * glue the remove glyph onto the address and glue two adjacent chips into one
 * unparseable token. Expanding the chips back to spaced-out plain text first
 * keeps all of those readers correct and unchanged.
 *
 * The address is read from the attribute rather than the text, so nothing the
 * chip renders can ever end up in the recipient list. It is still only a claim
 * made by the client — exactly like the loose text next to it — and stays
 * subject to the same validation.
 *
 * The pattern insists on a real ` recipient="true"` attribute rather than the
 * looser "contains the word" match `MENTION_PATTERN` uses, because this runs
 * first: a mention for a field *named* "Recipient" would otherwise be read as a
 * chip and, having no address attribute, be deleted before the mention handler
 * ever saw it.
 */
class RecipientChips
{
    private const CHIP_PATTERN = '/<span\b[^>]*\srecipient="true"[^>]*>.*?<\/span>/is';
    private const ADDRESS_PATTERN = '/\brecipient-address="([^"]*)"/i';

    public static function expand(string $content): string
    {
        if (!str_contains($content, 'recipient-address')) {
            return $content;
        }

        return (string) preg_replace_callback(
            self::CHIP_PATTERN,
            static function (array $matches): string {
                if (!preg_match(self::ADDRESS_PATTERN, $matches[0], $address)) {
                    return ' ';
                }

                return ' ' . html_entity_decode($address[1], ENT_QUOTES | ENT_HTML5, 'UTF-8') . ' ';
            },
            $content
        );
    }
}
