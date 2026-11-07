<?php

namespace App\Services\Messaging\Welcome;

use App\Models\Messaging\WhatsappWelcomeRule;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;

/**
 * The welcome's SMS fallback: the same tutorial, as a link to its page on the
 * site, for a number that is not on WhatsApp.
 *
 * Hebrew makes every part UCS-2: 70 characters for a single SMS, 67 for each
 * part of a longer one, and Micropay bills each part. The link alone, with
 * the campaign tags, is about 110 of those characters, so the message cannot
 * fit two parts. The full sentence fits MAX_PARTS for every rule a sensible
 * topic gives; a longer topic or name drops to a shorter fixed line.
 */
final class WelcomeSms
{
    public const UCS2_SINGLE = 70;

    public const UCS2_PART = 67;

    public const MAX_PARTS = 4;

    /**
     * A how-to clip as the site publishes it: /video/how-to/<slug>.<version>.mp4,
     * or its vertical cut for WhatsApp, /video/how-to/<slug>-portrait.<version>.mp4,
     * which has the same watch page.
     */
    private const VIDEO_PATH = '#\A/video/how-to/([a-z0-9]+(?:-[a-z0-9]+)*?)(?:-portrait)?\.[0-9a-f]{6,64}\.mp4\z#';

    /**
     * @param  array<string, mixed>  $context  ledger correlation only, never sent
     */
    public static function message(
        WhatsappWelcomeRule $rule,
        PhoneNumber $to,
        ?string $name,
        string $intent,
        array $context,
    ): OutboundMessage {
        return new OutboundMessage(
            to: $to,
            channel: OutboundMessage::CHANNEL_SMS,
            body: self::text(WelcomeRules::firstName($name), $rule->topic, self::link($rule->video_url, $intent)),
            context: $context,
            purpose: OutboundMessage::PURPOSE_ACCOUNT_WELCOME,
        );
    }

    public static function text(string $firstName, string $topic, string $link): string
    {
        $full = "שלום {$firstName}, ברוכים הבאים ל-Formy! צירפנו סרטון הדרכה קצר שמראה איך {$topic}: {$link}";
        if (self::parts($full) <= self::MAX_PARTS) {
            return $full;
        }

        $short = "שלום {$firstName}, ברוכים הבאים ל-Formy! סרטון הדרכה קצר: {$link}";
        if (self::parts($short) <= self::MAX_PARTS) {
            return $short;
        }

        // Only an unusually long video name gets here: point at all the
        // tutorials instead, keeping the campaign tags.
        $query = parse_url($link, PHP_URL_QUERY);

        return "שלום {$firstName}, ברוכים הבאים ל-Formy! סרטוני הדרכה קצרים: ".front_url('/videos').($query ? '?'.$query : '');
    }

    /**
     * The tutorial's own page, /videos/<slug>, when the rule's video is a
     * clip from the site's library; otherwise the library itself. Tagged
     * with the campaign the click came from.
     */
    public static function link(?string $video, string $intent): string
    {
        $slug = self::videoSlug($video);

        return front_url($slug === null ? '/videos' : '/videos/'.$slug)
            .'?utm_source=sms&utm_medium=welcome&utm_campaign='.rawurlencode($intent);
    }

    /** The library slug of a site clip, or null for anything else. */
    public static function videoSlug(?string $video): ?string
    {
        $video = trim((string) $video);
        if ($video === '' || str_starts_with($video, '//')) {
            return null;
        }

        $path = $video;
        if (! str_starts_with($video, '/')) {
            $site = parse_url(front_url('/'), PHP_URL_HOST);
            if (parse_url($video, PHP_URL_SCHEME) !== 'https' || ! is_string($site)
                || strcasecmp((string) parse_url($video, PHP_URL_HOST), $site) !== 0) {
                return null;
            }
            $path = (string) parse_url($video, PHP_URL_PATH);
        }

        return preg_match(self::VIDEO_PATH, $path, $matches) === 1 ? $matches[1] : null;
    }

    /** How many billed parts the text takes. */
    public static function parts(string $text): int
    {
        $units = self::characters($text);

        return $units <= self::UCS2_SINGLE ? 1 : (int) ceil($units / self::UCS2_PART);
    }

    /** Its length as UCS-2 counts it: UTF-16 code units, so an emoji is two. */
    public static function characters(string $text): int
    {
        return intdiv(strlen((string) mb_convert_encoding($text, 'UTF-16BE', 'UTF-8')), 2);
    }
}
