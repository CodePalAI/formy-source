<?php

namespace App\Service\Email;

/**
 * Prints untrusted text into a Blade markdown mail.
 *
 * Laravel turns these mails into HTML with CommonMark, which passes raw HTML
 * through and builds links and images from `[text](url)` and `![](url)`.
 * Blade's `{{ }}` stops the first but not the second, and `{!! !!}` stops
 * neither, so a form title, a name or a respondent's answer could otherwise
 * put a hidden link or a tracking image into a Formy-branded email.
 */
final class MailMarkdown
{
    /**
     * For a value printed with `{!! !!}` where Markdown is parsed. Every ASCII
     * punctuation mark becomes a numeric character reference, which CommonMark
     * shows as the literal character and never reads as syntax. Laravel decodes
     * the references again for the plain-text part, so it reads as typed.
     */
    public static function text(?string $value): string
    {
        return preg_replace_callback(
            '/[!-\/:-@\[-`{-~]/',
            static fn (array $match): string => '&#'.ord($match[0]).';',
            (string) $value,
        ) ?? '';
    }

    /**
     * For HTML printed inside a raw-HTML block, such as a line that starts with
     * `<p>`. A blank line ends that block and hands everything after it to the
     * Markdown parser, so every line break becomes `&#10;`: the block passes it
     * through untouched and the mail client shows the same line break.
     */
    public static function htmlBlock(?string $html): string
    {
        return str_replace(["\r\n", "\r", "\n"], '&#10;', (string) $html);
    }
}
