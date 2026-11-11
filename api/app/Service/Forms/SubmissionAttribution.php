<?php

namespace App\Service\Forms;

/**
 * Native campaign attribution captured alongside a submission.
 *
 * The public form reads these parameters off its own URL (and, when embedded,
 * off the host page via the trusted SDK handshake) and posts them as
 * `tracking_parameters`. They are stored under `meta.attribution` — never in
 * `data` — so they can never collide with a form field id and are never
 * returned on a publicly accessed submission.
 *
 * The list is deliberately a closed allowlist rather than a `utm_*` prefix
 * match: an open prefix would let any visitor write arbitrary keys of
 * arbitrary size into the submission's meta, which is both a storage-growth
 * and a log-injection problem.
 */
class SubmissionAttribution
{
    public const MAX_VALUE_LENGTH = 2048;

    /**
     * Standard UTM parameters plus the click identifiers the major ad networks
     * append. Israeli SMB campaigns run mostly through Google, Meta and TikTok,
     * so those click ids matter as much as the UTM set for closing the loop
     * between ad spend and a signed form.
     */
    public const PARAMETERS = [
        'utm_source',
        'utm_medium',
        'utm_campaign',
        'utm_id',
        'utm_term',
        'utm_content',
        'utm_source_platform',
        'utm_creative_format',
        'utm_marketing_tactic',
        'gclid',
        'gbraid',
        'wbraid',
        'dclid',
        'fbclid',
        'ttclid',
        'msclkid',
    ];

    /**
     * Keep only supported, non-empty, bounded attribution values.
     *
     * Anything unrecognised, blank, non-string or over the length cap is
     * dropped silently rather than rejected: a malformed campaign URL must
     * never cost the respondent their submission.
     */
    public static function sanitize(mixed $parameters): array
    {
        if (!is_array($parameters)) {
            return [];
        }

        $attribution = [];

        foreach (self::PARAMETERS as $parameter) {
            $value = $parameters[$parameter] ?? null;

            if (!is_string($value) || trim($value) === '') {
                continue;
            }

            if (mb_strlen($value) > self::MAX_VALUE_LENGTH) {
                continue;
            }

            $attribution[$parameter] = $value;
        }

        return $attribution;
    }

    /**
     * Namespaced column id used by the submissions table and the export
     * `columns` map. The `meta.` prefix keeps attribution columns in their own
     * namespace so a form field literally named `utm_source` cannot shadow one.
     */
    public static function columnId(string $parameter): string
    {
        return 'meta.attribution.' . $parameter;
    }

    public static function parameterFromColumnId(string $columnId): ?string
    {
        $prefix = 'meta.attribution.';
        if (!str_starts_with($columnId, $prefix)) {
            return null;
        }

        $parameter = substr($columnId, strlen($prefix));

        return in_array($parameter, self::PARAMETERS, true) ? $parameter : null;
    }
}
