<?php

namespace App\Service\Privacy;

use App\Models\Forms\Form;

/**
 * What a privacy preset means, in one place.
 *
 * The preset is a promise made to a respondent, and a promise is only worth
 * the enforcement behind it. The list below is therefore not advice that
 * callers may consult: it is applied by masking the form's own accessors, so
 * every existing consumer of `enable_ip_tracking`, `auto_save`,
 * `enable_partial_submissions` and `analytics` observes the protected value
 * without knowing this class exists. Adding a new consumer cannot forget to
 * ask, because there is nothing to ask.
 *
 * Masking, not overwriting, is the deliberate choice. The owner's original
 * settings stay on the row; the preset hides them while it is active. Turning
 * the preset off restores the previous configuration exactly, which is what
 * makes the decision safe to try. An owner who cannot reverse a privacy
 * setting without losing their configuration will not turn it on.
 *
 * What this preset does NOT do is equally load-bearing, because overclaiming
 * is the specific failure this whole workstream exists to correct:
 *
 *  - Formy can still read the answers. There is no field-level or end-to-end
 *    encryption, and this preset does not pretend otherwise.
 *  - Integrations whose purpose is to forward answers — Sheets, Drive,
 *    webhooks, Zapier and friends — still forward them. Neutralising a
 *    notification is possible because a notification is an announcement;
 *    neutralising a data pipe would leave the owner with a broken pipe rather
 *    than a private one. The UI states this before the owner chooses.
 *  - Answers already collected are not rewritten. They were collected under a
 *    different policy and are marked as such, rather than being retroactively
 *    described as protected.
 */
class FormPrivacyPolicy
{
    /** Ordinary collection. Today's behaviour; the absence of a preset. */
    public const PRESET_STANDARD = 'standard';

    /**
     * שאלון מוגן — no collection beyond the answers themselves, and no answer
     * content in outbound notifications.
     */
    public const PRESET_PROTECTED = 'protected';

    public const PRESETS = [
        self::PRESET_STANDARD,
        self::PRESET_PROTECTED,
    ];

    /**
     * Form attributes forced off while a protective preset is active, and the
     * value each is forced to.
     *
     * `analytics` is nulled rather than falsed because the client tests it as
     * `form.analytics?.provider && form.analytics?.tracking_id`; an empty
     * array would satisfy neither, but null is what "no analytics configured"
     * already looks like everywhere else.
     */
    public const MASKED_FORM_ATTRIBUTES = [
        'enable_ip_tracking' => false,
        'auto_save' => false,
        'enable_partial_submissions' => false,
        'save_for_later' => false,
        'analytics' => null,
    ];

    /**
     * Integration settings forced while a protective preset is active.
     *
     * These are read with `Arr::get($settings, $key, true)` in the handlers —
     * defaulting to *true*, so answer content travels outward unless somebody
     * turned it off. That default is reasonable for an ordinary form and wrong
     * for a protected one, which is why the preset pins them rather than
     * relying on the owner having found each checkbox.
     *
     * The announcement still sends. Only its contents change: the recipient
     * learns that a response arrived and follows an authenticated link to read
     * it, instead of receiving the answers in a mailbox or a chat channel that
     * the respondent never agreed to.
     */
    public const MASKED_INTEGRATION_SETTINGS = [
        'include_submission_data' => false,
        'include_hidden_fields_submission_data' => false,
        'attach_pdf' => false,
        'embed_uploaded_images' => false,
        'link_edit_submission' => false,
    ];

    public static function presetFor(?Form $form): string
    {
        // Reads the raw attribute array rather than getRawOriginal(): the
        // latter is empty on a model that has not been saved yet, which would
        // silently disable masking for a form built in memory — including
        // every test that constructs one.
        $preset = $form?->getAttributes()['privacy_preset'] ?? null;

        return self::normalizePreset($preset);
    }

    /**
     * Whether the preset on this form protects respondents.
     *
     * Resolves the preset from the raw attributes deliberately. Every masked
     * accessor calls this, so reading it through the accessor layer would
     * recurse.
     */
    public static function isProtected(?Form $form): bool
    {
        return self::presetFor($form) === self::PRESET_PROTECTED;
    }

    /**
     * Whether this form is allowed to retain the respondent's IP address.
     *
     * The one place that answers the question, because it is asked from two
     * subsystems that must never disagree: the submission row itself
     * (StoreFormSubmissionJob) and the audit trail (FormSubmissionAuditObserver).
     * They used to answer it separately — in fact the audit trail did not ask
     * at all, and stored the respondent's IP on every submission to every form
     * regardless of the owner's setting or the protected preset. The claim in
     * docs/security/respondent-data-privacy.md that IP is collected only when
     * the owner enables it was therefore false everywhere, including for the
     * protected preset that exists specifically to suppress it.
     *
     * Both gates are load-bearing and both are checked here:
     *  - `enable_ip_tracking` is the owner's choice, and it is already masked
     *    to false by the protected preset, so protected forms fall out of this
     *    without a third condition.
     *  - `hasFeature('ip_tracking')` is the plan gate, so a downgraded
     *    workspace stops collecting rather than continuing on a stale flag.
     */
    public static function storesRespondentIp(?Form $form): bool
    {
        if (!$form) {
            return false;
        }

        return (bool) $form->enable_ip_tracking && $form->hasFeature('ip_tracking');
    }

    /**
     * The masked value for an attribute, or the original when the preset does
     * not touch it.
     */
    public static function maskAttribute(?Form $form, string $attribute, mixed $value): mixed
    {
        if (!self::isProtected($form) || !array_key_exists($attribute, self::MASKED_FORM_ATTRIBUTES)) {
            return $value;
        }

        return self::MASKED_FORM_ATTRIBUTES[$attribute];
    }

    /**
     * Apply the notification-content pins to a resolved integration settings
     * object.
     *
     * Accepts and returns the shape the handlers already hold — an object from
     * the `data` cast, or null — so the choke point in
     * AbstractIntegrationHandler stays a one-line change and no handler needs
     * to learn about privacy.
     */
    public static function maskIntegrationData(?Form $form, mixed $data): mixed
    {
        if (!self::isProtected($form) || $data === null) {
            return $data;
        }

        $masked = is_object($data) ? clone $data : (object) (array) $data;

        foreach (self::MASKED_INTEGRATION_SETTINGS as $key => $value) {
            $masked->{$key} = $value;
        }

        return $masked;
    }

    /**
     * Whether the form is configured well enough for the preset to be honest.
     *
     * A protected questionnaire with no retention decision keeps answers
     * forever by default, which is precisely the outcome the preset is
     * supposed to prevent an owner from reaching by accident. Either a bounded
     * window or a named, justified decision to keep them satisfies this; a
     * silence does not.
     *
     * @return array<int, string> Machine-readable reasons, empty when settled.
     */
    public static function retentionIssues(Form $form): array
    {
        if (!self::isProtected($form)) {
            return [];
        }

        $hasWindow = (int) ($form->submission_retention_value ?? 0) > 0
            && in_array($form->submission_retention_unit, Form::SUBMISSION_RETENTION_UNITS, true);

        if ($hasWindow) {
            return [];
        }

        $issues = [];

        if (blank($form->privacy_retention_justification)) {
            $issues[] = 'retention_justification_required';
        }

        if (blank($form->privacy_retention_owner)) {
            $issues[] = 'retention_owner_required';
        }

        return $issues;
    }

    /**
     * Drop masked keys from an incoming form update.
     *
     * The editor loads a form, the owner changes one unrelated thing, and the
     * client PUTs the *whole* object back. While a protective preset is
     * active, what it loaded for these keys was the mask, not the stored
     * value — so writing them back would quietly overwrite the owner's real
     * configuration with the preset's `false`. Nothing would look wrong at the
     * time; the damage would only surface later, when they turned protection
     * off and their analytics ID, partial submissions and IP setting did not
     * come back. That silent, delayed loss is exactly what the "you can always
     * turn it off" promise is made of, so it has to be defended at the write.
     *
     * Keyed off the *stored* preset, deliberately. A request that switches
     * protection ON was composed from an unmasked read, so its values are the
     * owner's genuine intent and are kept. A request arriving while protection
     * is already on is not trustworthy for these keys, whether or not the same
     * request also turns protection off.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public static function stripMaskedKeysFromUpdate(?Form $form, array $data): array
    {
        if (!self::isProtected($form)) {
            return $data;
        }

        foreach (array_keys(self::MASKED_FORM_ATTRIBUTES) as $attribute) {
            unset($data[$attribute]);
        }

        return $data;
    }

    /**
     * Stamp when protection was switched on, server-side.
     *
     * `privacy_activated_at` is deliberately absent from `Form::$fillable`, so
     * a client cannot assert it — which is exactly why this sets the attribute
     * on the model rather than adding a key to the update payload. A payload
     * key would be dropped by mass assignment and the stamp would silently
     * never be written. The subsequent `update()` persists it because `save()`
     * writes every dirty attribute, not only the filled ones.
     *
     * It answers one question — "from when has this form been protected?" —
     * which a reader needs in order to interpret a mixed submission history,
     * where records collected before activation carry metadata that later ones
     * do not. A client-supplied timestamp could date that boundary wrongly and
     * would make the history read as more private than it was.
     *
     * Cleared on deactivation so a later reactivation does not inherit a stale
     * boundary from a previous protected period, which would otherwise claim
     * protection over everything collected in the gap.
     *
     * @param  array<string, mixed>  $data  The incoming update payload.
     */
    public static function stampActivation(Form $form, array $data): void
    {
        if (!array_key_exists('privacy_preset', $data)) {
            return;
        }

        $incoming = self::normalizePreset($data['privacy_preset']);

        if ($incoming === self::presetFor($form)) {
            return;
        }

        $form->privacy_activated_at = $incoming === self::PRESET_PROTECTED ? now() : null;
    }

    /**
     * An unknown or empty preset is ordinary collection, never a silent
     * protection. Failing towards the *permissive* answer is the right way
     * round here only because the alternative is worse: a typo that quietly
     * turned protection on would suppress collection the owner is relying on,
     * and they would have no setting to point at to explain it. Validation is
     * what rejects the typo; this is what keeps an already-stored oddity from
     * being interpreted as a promise.
     */
    public static function normalizePreset(mixed $value): string
    {
        return in_array($value, self::PRESETS, true) ? $value : self::PRESET_STANDARD;
    }
}
