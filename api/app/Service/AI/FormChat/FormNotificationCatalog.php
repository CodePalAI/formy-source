<?php

namespace App\Service\AI\FormChat;

/**
 * The notification emails the chat assistant is allowed to set up, and what a
 * legal value for each of their settings looks like.
 *
 * Read by the JSON schema the model answers in, by the editor that decides
 * whether an answer may be applied, and by the prompt paragraph that tells the
 * assistant these emails exist — the same one-table shape the settings catalog
 * next door uses, and for the same reason.
 *
 * Two roles, because a form's email has exactly two audiences and they want
 * opposite things. The owner's copy is a work item: who wrote in, what they
 * said, reply to them. The respondent's copy is a receipt: you are on the list,
 * here is what happens next — and it must not echo their own answers back,
 * because that inbox is not necessarily theirs alone.
 *
 * What is deliberately absent:
 *
 *   - Deleting a notification. Everything else the assistant does to a form is
 *     reversible from the transcript's undo, and an integration is not — it
 *     lives in the database, not in the unsaved form the undo step restores.
 *     Pausing says the same thing, keeps the wording the owner wrote, and can
 *     be taken back by the next sentence.
 *   - Choosing a sender address. A domain the workspace has not verified does
 *     not deliver, and one it has is chosen once, in settings, not per form.
 *   - Every non-email channel. Slack, SMS, Telegram and webhooks each need a
 *     credential, a channel id or a URL that only the owner holds, and an
 *     assistant that cannot obtain one can only produce an integration that
 *     fails on the first submission.
 */
final class FormNotificationCatalog
{
    public const ACTION_OWNER = 'set_owner_notification';
    public const ACTION_RESPONDENT = 'set_respondent_confirmation';
    public const ACTION_PAUSE = 'pause_notifications';
    public const ACTION_RESUME = 'resume_notifications';

    /**
     * The two audiences, used as the `target` of a pause or resume and as the
     * internal name of each configured email.
     */
    public const ROLE_OWNER = 'owner';
    public const ROLE_RESPONDENT = 'respondent';
    public const ROLE_ALL = 'all';

    /**
     * The plan feature behind everything the free tier cannot have here.
     *
     * One feature covers both facts because they are the same fact:
     * `EmailIntegration` lets a workspace without it address exactly one
     * notification, to the owner's own registered address, with no field
     * mention in it. A confirmation to the respondent is addressed by
     * interpolating their answer, so it is a mention by construction — and a
     * second fixed recipient is a second address. Neither is available, and
     * saying so twice would let the two drift.
     */
    public const FEATURE_ADVANCED_RECIPIENTS = 'email_advanced_recipients';

    public const MAX_SUBJECT = 500;

    public const MAX_CONTENT = 10_000;

    /**
     * Most recipients any one notification may carry.
     *
     * Not a deliverability limit — it is a blast-radius limit. The provenance
     * rule below already means every address was typed by the owner, so a list
     * this long is a mistake rather than an attack, and a mistake is still
     * worth catching before it is sent on every submission.
     */
    public const MAX_RECIPIENTS = 10;

    /**
     * action => [ schema key => descriptor ].
     *
     * Descriptor keys follow `FormSettingsCatalog`: kind, values, max,
     * nullable, feature, hint. Two kinds are local to this table:
     *
     *   block_ref  a `ref` from the block listing, which the editor resolves to
     *              a real block id and checks the type of
     *   recipients a list of fixed email addresses, each of which must be
     *              provable against the owner's own words
     */
    public static function spec(): array
    {
        return [
            self::ACTION_OWNER => [
                'subject' => [
                    'kind' => 'text',
                    'max' => self::MAX_SUBJECT,
                    'hint' => 'The subject line the owner sees in their inbox. Name the form and the thing that happened, e.g. "פנייה חדשה מטופס יצירת קשר". A subject that says only "טופס" is useless in a full inbox.',
                ],
                'email_content' => [
                    'kind' => 'rich',
                    'max' => self::MAX_CONTENT,
                    'hint' => 'The body, as Markdown or supported HTML. Short: the answers are attached below it automatically when include_submission_data is on, so do not restate them.',
                ],
                'recipients' => [
                    'kind' => 'recipients',
                    'max' => self::MAX_RECIPIENTS,
                    'feature' => self::FEATURE_ADVANCED_RECIPIENTS,
                    'hint' => 'Extra fixed addresses to notify besides the form owner. ONLY addresses the owner has written out in this conversation — never one you formed from a domain, a name or a company. Send an empty list to notify the owner alone.',
                ],
                'reply_to_field' => [
                    'kind' => 'block_ref',
                    'block_type' => 'email',
                    'nullable' => true,
                    'hint' => 'Ref of an email question in the form. Replying to the notification then writes to whoever filled the form in, instead of to nobody. Send an empty string to go back to the default.',
                ],
                'include_submission_data' => [
                    'kind' => 'bool',
                    'hint' => 'Prints every answer under the message. Almost always on for the owner\'s copy — it is what makes the email usable without opening the form.',
                ],
                'include_hidden_fields_submission_data' => [
                    'kind' => 'bool',
                    'hint' => 'Also prints fields the respondent never saw, such as prefilled or computed values.',
                ],
                'attach_pdf' => [
                    'kind' => 'bool',
                    'hint' => 'Attaches a PDF of the response. Needs the form\'s PDF generation to be on, which is a settings_operations change.',
                ],
                'link_edit_submission' => [
                    'kind' => 'bool',
                    'feature' => 'editable_submissions',
                    'hint' => 'Adds a link that opens the response for editing.',
                ],
            ],

            self::ACTION_RESPONDENT => [
                'email_field' => [
                    'kind' => 'block_ref',
                    'block_type' => 'email',
                    'required' => true,
                    'hint' => 'Ref of the email question this confirmation is addressed to. Required: without an email question in the form there is nowhere to send it, and the right answer is to say so rather than to pick another field.',
                ],
                'subject' => [
                    'kind' => 'text',
                    'max' => self::MAX_SUBJECT,
                    'hint' => 'The subject the respondent sees. Written to them, in their language, e.g. "קיבלנו את הפנייה שלך".',
                ],
                'email_content' => [
                    'kind' => 'rich',
                    'max' => self::MAX_CONTENT,
                    'hint' => 'The body, as Markdown or supported HTML. Confirm what they sent, say what happens next and by when, and name who to contact. This is the message that stops them writing again to ask whether it arrived.',
                ],
                'include_submission_data' => [
                    'kind' => 'bool',
                    'hint' => 'Prints their own answers back to them. Off by default and usually right off: a shared or work inbox makes that a disclosure, and they already know what they typed.',
                ],
                'attach_pdf' => [
                    'kind' => 'bool',
                    'hint' => 'Attaches a PDF of their response. Same consideration as above, and needs the form\'s PDF generation to be on.',
                ],
            ],

            self::ACTION_PAUSE => [
                'target' => [
                    'kind' => 'enum',
                    'values' => [self::ROLE_OWNER, self::ROLE_RESPONDENT, self::ROLE_ALL],
                    'required' => true,
                    'hint' => 'Which notification to stop sending: "owner" for the copy the form owner receives, "respondent" for the confirmation, "all" for both. The wording is kept, so resuming restores it exactly.',
                ],
            ],

            self::ACTION_RESUME => [
                'target' => [
                    'kind' => 'enum',
                    'values' => [self::ROLE_OWNER, self::ROLE_RESPONDENT, self::ROLE_ALL],
                    'required' => true,
                    'hint' => 'Which paused notification to start sending again.',
                ],
            ],
        ];
    }

    /** @return array<int, string> */
    public static function actions(): array
    {
        return array_keys(self::spec());
    }

    /**
     * The audience an action configures, or null for one that switches an
     * existing notification on or off rather than writing one.
     */
    public static function roleFor(string $action): ?string
    {
        return match ($action) {
            self::ACTION_OWNER => self::ROLE_OWNER,
            self::ACTION_RESPONDENT => self::ROLE_RESPONDENT,
            default => null,
        };
    }

    /**
     * The descriptor for one schema key under one action, or null when the
     * action does not own that key.
     */
    public static function descriptor(string $action, string $key): ?array
    {
        return self::spec()[$action][$key] ?? null;
    }

    /**
     * The plan feature keys this table gates settings on, so the entitlement
     * map carried in `generation_params` is guaranteed to contain them.
     *
     * @return array<int, string>
     */
    public static function featureKeys(): array
    {
        $features = [self::FEATURE_ADVANCED_RECIPIENTS];

        foreach (self::spec() as $keys) {
            foreach ($keys as $descriptor) {
                if (isset($descriptor['feature'])) {
                    $features[] = $descriptor['feature'];
                }
            }
        }

        return array_values(array_unique($features));
    }
}
