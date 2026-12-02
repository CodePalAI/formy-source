<?php

namespace App\Service\Acquisition;

use App\Service\OAuth\AuthIntention;

/**
 * First-party record of the marketing CTA that led to a signup.
 *
 * Marketing CTAs link to `/register?ref=<name>`. The client sends that value as
 * `signup_ref` with every signup request (credentials, invite, AppSumo, OAuth
 * redirect and Google One Tap), and this class turns it into the indexed
 * `users.signup_ref` column plus a `signup_ref` entry in `acquisition_data`.
 *
 * Like first-touch acquisition, nothing here sets or reads a cookie: the value
 * travels in the signup request itself and is only ever shown in the admin
 * backoffice, so it needs no consent beyond what first-touch capture already
 * relies on.
 *
 * Stored column values:
 * - a canonical ref: lower snake_case, at most MAX_LENGTH bytes, whose first
 *   segment is a known marketing family (FAMILIES);
 * - `other_recorded`: a ref was sent but falls outside that allowlist. The
 *   sanitised raw value stays in `acquisition_data` for diagnosis, but no
 *   report groups by arbitrary input, the same way
 *   ActivationAcquisitionDimensions::SOURCES withholds unknown UTM sources;
 * - `none`: the client sent the key, but the signup page carried no ref;
 * - NULL: the signup predates capture, or the client did not send the key.
 *   Reports show it as `unknown`.
 */
class SignupRefAttribution
{
    public const VERSION = 1;

    public const MAX_LENGTH = 96;

    public const RAW_MAX_LENGTH = 128;

    public const NONE = 'none';

    public const OTHER = 'other_recorded';

    /** Reported for NULL; never stored. */
    public const UNKNOWN = 'unknown';

    public const PATTERN = '/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/D';

    /**
     * First segment of every ref the marketing site emits. Adding a family is a
     * deliberate change: refs outside it are recorded as `other_recorded`.
     *
     * `partner_<code>` and `referral_<code>` credit a person rather than name a
     * CTA: a professional who refers clients, or a customer who invites
     * another. The client carries them across the marketing pages and sends
     * them in place of a CTA ref (client/lib/auth/credited-ref.js).
     *
     * `badge` is the "נוצר עם Formy" credit on public forms, by placement
     * (`badge_footer`, `badge_focused`, `badge_thank_you`, `badge_landing`).
     *
     * `integrations` is the /integrations directory's calls to action
     * (`integrations_hero_primary`, `integrations_final_primary`).
     *
     * `help` is the help center's calls to action: `help` on the /help hub and
     * `help_<article slug>` on each article (`help_add_calculated_field`).
     *
     * `changelog` is the changelog's calls to action: `changelog_index` on
     * /changelog and `changelog_<yyyy>_<mm>` on each monthly digest.
     *
     * `guides` is the workflow guides' calls to action: `guides` on the
     * /guides hub and `guides_<guide slug>` on each guide
     * (`guides_employee_onboarding`). `guide` is a separate, older family used
     * by integration setup guides (`guide_monday_integration`).
     *
     * `developers` is the developer docs' calls to action: `developers` on the
     * /developers hub and `developers_<page slug>` on each page
     * (`developers_signing_requests`).
     *
     * `customers` is the customer stories' calls to action:
     * `customers_<story slug>` on each /customers/<slug> story.
     */
    public const FAMILIES = [
        'about', 'ai', 'badge', 'blog', 'changelog', 'compare', 'customers', 'developers', 'features', 'forms', 'guide', 'guides', 'help', 'home', 'integrations', 'israeli',
        'landing', 'open', 'pricing', 'solution', 'solutions', 'survey',
        'templates', 'tools', 'usecase', 'welcome',
        'partner', 'referral',
    ];

    /**
     * The canonical ref for allowlisted input, or null.
     *
     * Canonical form is lowercase with `-` folded to `_`, so the hyphenated
     * slugs some CTAs embed (`compare_google-forms`) group with their
     * snake_case spelling.
     */
    public static function canonical(mixed $value): ?string
    {
        if (!is_string($value)) {
            return null;
        }
        $value = str_replace('-', '_', strtolower(trim($value)));
        if ($value === '' || strlen($value) > self::MAX_LENGTH || preg_match(self::PATTERN, $value) !== 1) {
            return null;
        }

        return in_array(explode('_', $value, 2)[0], self::FAMILIES, true) ? $value : null;
    }

    /**
     * Bound a stored column value to the labels a report may show.
     */
    public static function reported(mixed $stored): string
    {
        if ($stored === null || $stored === '') {
            return self::UNKNOWN;
        }
        if ($stored === self::NONE || $stored === self::OTHER) {
            return $stored;
        }

        return self::canonical($stored) === $stored ? $stored : self::OTHER;
    }

    /**
     * Whether a prefix filter can match canonical refs. The prefix may stop
     * anywhere, including on a trailing underscore (`home_`).
     */
    public static function canonicalPrefix(mixed $value): ?string
    {
        if (!is_string($value)) {
            return null;
        }
        $value = str_replace('-', '_', strtolower(trim($value)));

        return $value !== '' && strlen($value) <= self::MAX_LENGTH && preg_match('/^[a-z][a-z0-9_]*$/D', $value) === 1
            ? $value : null;
    }

    /**
     * Classify one signup's ref.
     *
     * @param bool $sent whether the request carried a `signup_ref` key at all
     * @param mixed $value the request's `signup_ref`
     * @param mixed $intention the auth intention (`/register?template=..&ref=..`)
     *                         used by template-intent signups; its ref is
     *                         already restricted to the template allowlist
     * @return array{signup_ref: ?string, data: array<string, mixed>}
     */
    public static function capture(bool $sent, mixed $value, mixed $intention = null): array
    {
        $present = $value !== null && $value !== [] && !(is_string($value) && trim($value) === '');
        if ($present) {
            $canonical = self::canonical($value);

            return self::result(
                $canonical ?? self::OTHER,
                $canonical === null ? 'withheld' : 'recorded',
                'request',
                self::raw($value),
            );
        }

        $intentionRef = AuthIntention::parse($intention)['query']['ref'] ?? null;
        $canonical = self::canonical($intentionRef);
        if ($canonical !== null) {
            return self::result($canonical, 'recorded', 'template_intention', $intentionRef);
        }

        return $sent
            ? self::result(self::NONE, 'none', 'request', null)
            : self::result(null, 'not_sent', null, null);
    }

    /**
     * Merge a capture into AcquisitionAttributionService::normalize() output.
     *
     * @param array<string, mixed> $columns
     * @param array{signup_ref: ?string, data: array<string, mixed>}|null $capture
     * @return array<string, mixed>
     */
    public static function apply(array $columns, ?array $capture): array
    {
        $capture ??= self::capture(false, null);
        $data = is_array($columns['acquisition_data'] ?? null) ? $columns['acquisition_data'] : [];

        return [
            ...$columns,
            'signup_ref' => $capture['signup_ref'] ?? null,
            'acquisition_data' => [...$data, 'signup_ref' => $capture['data'] ?? null],
        ];
    }

    private static function raw(mixed $value): ?string
    {
        if (is_int($value) || is_float($value)) {
            $value = (string) $value;
        }
        if (!is_string($value) || strlen($value) > 4096 || !mb_check_encoding($value, 'UTF-8')) {
            return null;
        }
        $value = trim((string) preg_replace('/[\p{Cc}\p{Cf}\p{Cs}]/u', '', $value));

        return $value === '' ? null : mb_substr($value, 0, self::RAW_MAX_LENGTH);
    }

    /**
     * @return array{signup_ref: ?string, data: array<string, mixed>}
     */
    private static function result(?string $ref, string $status, ?string $basis, ?string $raw): array
    {
        return [
            'signup_ref' => $ref,
            'data' => [
                'version' => self::VERSION,
                'status' => $status,
                'basis' => $basis,
                'value' => $ref,
                'raw' => $raw,
            ],
        ];
    }
}
