<?php

namespace App\Integrations\Google\Drive;

use App\Models\Forms\Form;
use App\Open\MentionParser;
use App\Service\Forms\FormSubmissionFormatter;
use Carbon\Carbon;
use DOMDocument;
use DOMElement;
use DOMXPath;

/**
 * Turns "{מוסד}/{שנה}" into the folder names a submission's files belong in.
 *
 * The template is written with the same mention picker that fills an email
 * subject, so an author composes it by choosing fields rather than by learning
 * a syntax — and `MentionParser` is what renders it, so a field renamed or
 * deleted behaves here exactly as it does everywhere else mentions are used.
 *
 * Everything after that is defensive, because the result becomes a folder name
 * in someone's Drive and every part of it came from a respondent:
 *
 * - a segment that renders empty would silently move a whole branch of files
 *   into the wrong folder, so it is named rather than dropped;
 * - `/` inside an answer would invent a folder level the author never wrote;
 * - a name Drive cannot hold, or one long enough to be a nuisance, is trimmed
 *   to something it can.
 */
class FolderPath
{
    /**
     * Drive itself allows more, but a folder name is read by a person and
     * typed into a path by an operating system.
     */
    private const MAX_SEGMENT_LENGTH = 100;

    /**
     * Deep enough for the real cases — institution, year, class — and shallow
     * enough that a runaway template cannot make a hundred round trips.
     */
    private const MAX_DEPTH = 5;

    /**
     * Stands in for an answer that arrived empty. Named rather than blank so an
     * owner can see the gap and go looking for it, instead of finding files in
     * a folder called nothing.
     */
    public const EMPTY_SEGMENT = 'ללא ערך';

    /**
     * Written by the mention picker when an author shortens a date.
     */
    private const DATE_PART_ATTRIBUTE = 'mention-date-part';

    /**
     * Zero-padded so that every folder for a year sorts, and reads, the same
     * width.
     */
    private const DATE_PART_FORMATS = [
        'year' => 'Y',
        'month' => 'm',
    ];

    /**
     * @param  array<string, mixed> $submissionData
     * @return list<string>         folder names, outermost first
     */
    public static function resolve(?string $template, Form $form, array $submissionData): array
    {
        if ($template === null || trim($template) === '') {
            return [];
        }

        // The same rows every other mention consumer is given, so a date, a
        // multi-select or a computed total renders in a folder name exactly as
        // it does in an email subject.
        $fields = (new FormSubmissionFormatter($form, $submissionData))
            ->outputStringsOnly()
            ->showHiddenFields()
            ->getFieldsWithValue();

        // Split before rendering, not after. Afterwards, "the author left a
        // level blank" and "the answer for this level was empty" are the same
        // empty string — and they need opposite treatment: one is a typo in the
        // template to ignore, the other is a real level whose files must not
        // silently move up into the folder belonging to somebody else.
        return collect(self::split($template))
            ->reject(fn (string $segment) => trim(strip_tags($segment)) === '' && !str_contains($segment, 'mention'))
            ->map(function (string $segment) use ($fields, $form, $submissionData) {
                $segment = self::applyDateParts($segment, $form, $submissionData);

                $rendered = (new MentionParser($segment, $fields))->parseAsText();

                return self::clean($rendered);
            })
            ->take(self::MAX_DEPTH)
            ->values()
            ->all();
    }

    /**
     * Split the template on the separators the author wrote.
     *
     * Not `explode('/')`: a mention is an HTML span, and every closing tag
     * carries a slash of its own. Splitting the raw string tears
     * `</span>` in half and turns one folder into two, the second named after
     * a fragment of markup.
     *
     * @return list<string>
     */
    private static function split(string $template): array
    {
        // Alternating text and tags, so a separator is only ever looked for in
        // the parts the author typed.
        $parts = preg_split('/(<[^>]*>)/', $template, -1, PREG_SPLIT_DELIM_CAPTURE) ?: [];

        $segments = [''];

        foreach ($parts as $part) {
            if ($part === '') {
                continue;
            }

            if ($part[0] === '<') {
                $segments[count($segments) - 1] .= $part;

                continue;
            }

            $pieces = explode('/', $part);
            $segments[count($segments) - 1] .= array_shift($pieces);

            foreach ($pieces as $piece) {
                $segments[] = $piece;
            }
        }

        return $segments;
    }

    /**
     * Render the date mentions an author asked to shorten, before the rest of
     * the template is rendered normally.
     *
     * A date renders as a full day everywhere else in the product, which is
     * right for an email subject and wrong for a folder: routing invoices by
     * their date built a folder per day, so a year of filing became 250-odd
     * folders and the feature did not do the thing anyone wanted it for.
     *
     * Year and month are kept as separate parts rather than offering one
     * "07.2026" format, because an author who wants that can write
     * `{month}.{year}` in a single segment, and an author who wants a tree
     * writes `{year}/{month}` — which is the one that sorts chronologically in
     * Drive's own listing. Two primitives, both compositions.
     *
     * Only mentions that carry the attribute are touched; everything else is
     * left for `MentionParser` exactly as before.
     */
    private static function applyDateParts(string $segment, Form $form, array $submissionData): string
    {
        if (! str_contains($segment, self::DATE_PART_ATTRIBUTE)) {
            return $segment;
        }

        // An "hours only" field is still `type: date`, but it stores a bare
        // `H:i`. Carbon parses that by grafting *today* onto it, so a year or
        // month taken from one would file every submission under whichever
        // month the queue happened to run in. It has no date to offer, so it is
        // left to the normal path.
        $dateFields = collect($form->properties)
            ->filter(fn ($property) => ($property['type'] ?? null) === 'date' && empty($property['time_only']))
            ->keyBy('id');

        $doc = new DOMDocument();
        $internalErrors = libxml_use_internal_errors(true);
        $doc->loadHTML(
            '<?xml encoding="UTF-8"><root>' . $segment . '</root>',
            LIBXML_HTML_NOIMPLIED | LIBXML_HTML_NODEFDTD
        );
        libxml_use_internal_errors($internalErrors);

        $xpath = new DOMXPath($doc);
        $mentions = $xpath->query('//span[@' . self::DATE_PART_ATTRIBUTE . ']');

        foreach ($mentions as $mention) {
            if (! $mention instanceof DOMElement) {
                continue;
            }

            $part = $mention->getAttribute(self::DATE_PART_ATTRIBUTE);
            $fieldId = $mention->getAttribute('mention-field-id');

            if (! isset(self::DATE_PART_FORMATS[$part]) || ! $dateFields->has($fieldId)) {
                continue;
            }

            $formatted = self::formatDatePart($submissionData[$fieldId] ?? null, $part);

            // An answer we cannot read is left to the normal path, which knows
            // how to fall back and how to name a gap.
            if ($formatted === null) {
                continue;
            }

            $mention->parentNode?->replaceChild($doc->createTextNode($formatted), $mention);
        }

        $result = $doc->saveHTML($doc->getElementsByTagName('root')->item(0));

        return preg_replace('/<\/?root>/', '', $result ?? '') ?? $segment;
    }

    /**
     * One date, as the year or the month the author asked for.
     */
    private static function formatDatePart(mixed $value, string $part): ?string
    {
        // A date range answers with a list; the first date is the one the
        // filing is about, and it is what the range renders from elsewhere.
        if (is_array($value)) {
            $value = $value[0] ?? null;
        }

        if (! is_string($value) || trim($value) === '') {
            return null;
        }

        try {
            return Carbon::parse($value)->format(self::DATE_PART_FORMATS[$part]);
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * One folder name, safe to create.
     *
     * Public because the root folder is named by the author rather than by a
     * respondent, and an author is perfectly capable of typing a slash. One
     * policy for every folder this integration makes.
     */
    public static function clean(string $segment): string
    {
        // Mentions render as HTML, and an unresolved one leaves its markup
        // behind. A tag in a folder name is never what anyone meant.
        $name = strip_tags($segment);
        $name = html_entity_decode($name, ENT_QUOTES | ENT_HTML5, 'UTF-8');

        // Control characters, path separators and the characters Windows
        // refuses in a name — a Drive folder is routinely synced to a disk.
        $name = preg_replace('/[\x00-\x1F\x7F\\\\\/:*?"<>|]+/u', ' ', $name) ?? '';

        // A leading dot hides the folder on every unix-like system, and
        // trailing dots and spaces are silently stripped by Windows, which
        // turns two different answers into one folder.
        $name = trim(preg_replace('/\s+/u', ' ', $name) ?? '');
        $name = trim($name, ". \t\n\r\0\x0B");

        if ($name === '') {
            return self::EMPTY_SEGMENT;
        }

        $name = mb_substr($name, 0, self::MAX_SEGMENT_LENGTH);

        // Cutting to length can put back the very trailing dot or space the
        // trim above removed, and Windows strips those on sync — which is how
        // two different answers quietly become one folder.
        $name = rtrim($name, ". \t\n\r\0\x0B");

        return $name !== '' ? $name : self::EMPTY_SEGMENT;
    }
}
