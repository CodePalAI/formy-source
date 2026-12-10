<?php

namespace App\Service\AI\FormChat;

use App\Models\Forms\Form;

/**
 * Every form-level setting the chat assistant is allowed to change, and what a
 * legal value for it looks like.
 *
 * One table, read by three things that used to be written three times: the JSON
 * schema the model answers in, the validator that decides whether an answer may
 * be applied, and the prompt paragraph that tells the owner's assistant these
 * settings exist at all. Adding a setting is a line here; a setting added to
 * the schema without a rule, or given a rule the schema never offers, is the
 * class of bug this shape makes unspellable.
 *
 * What is deliberately absent matters as much as what is here:
 *
 *   - `visibility`. Publishing a form is the moment it becomes reachable by
 *     the public, and that is a decision the owner makes with a button they
 *     went looking for, not a side effect of a sentence.
 *   - Submission retention. Setting a window schedules the deletion of answers
 *     that already exist. Nothing else in this table destroys data, and one
 *     entry that did would make the whole table something to be afraid of.
 *   - `password`, `custom_code`, `custom_css`, analytics ids. Each is a value
 *     the model would have to invent, and inventing a password or a tracking
 *     id is worse than not offering the setting.
 *
 * Everything that is here is reversible from the transcript's own undo, which
 * is the line this table draws.
 */
final class FormSettingsCatalog
{
    public const ACTION_BRANDING = 'set_branding';
    public const ACTION_EXPERIENCE = 'set_experience';
    public const ACTION_SUCCESS_PAGE = 'set_success_page';
    public const ACTION_PRIVACY = 'set_privacy';
    public const ACTION_SEO = 'set_seo';
    public const ACTION_DOCUMENTS = 'set_documents';

    /**
     * Longest `submitted_text` the assistant may write, measured the way the
     * save path measures it — stripped of markup, so a heavily formatted page
     * is held to the same length as a plain one.
     */
    public const MAX_SUBMITTED_TEXT = 10_000;

    /**
     * Where a setting is stored, when it is not a column of its own.
     */
    public const CONTAINER_PDF = 'pdf_settings';
    public const CONTAINER_SEO = 'seo_meta';

    /**
     * action => [ schema key => descriptor ].
     *
     * A descriptor carries:
     *   kind      bool | enum | text | rich | int | color | url
     *   values    the legal set, for `enum`
     *   max/min   bounds, for `text`, `rich`, `url` and `int`
     *   nullable  whether clearing the setting is meaningful
     *   feature   the `config/plans.php` feature that gates it, if any
     *   container the JSON column it lives inside, if it is not its own column
     *   target    the stored key, when it differs from the schema key
     *   hint      one line, rendered into the schema so the model reads the
     *             rule rather than guessing it from the name
     */
    public static function spec(): array
    {
        return [
            self::ACTION_BRANDING => [
                'color' => [
                    'kind' => 'color',
                    'hint' => 'The form\'s accent colour as a hex value, e.g. "#CCA876". Used for buttons, focus rings and the progress bar.',
                ],
                'theme' => [
                    'kind' => 'enum',
                    'values' => Form::THEMES,
                    'hint' => '"default" is the standard card look, "simple" flattens it, "notion" is document-like, "minimal" removes most chrome, "transparent" lets a background image through.',
                ],
                // In-app assistant only: not an MCP variant, because the column
                // also holds null and legacy free-text families that this enum
                // cannot describe on the MCP read projection.
                'font_family' => [
                    'kind' => 'enum',
                    'values' => Form::FONT_FAMILIES,
                    'hint' => 'The form\'s font, used on the form and in its PDF; every option has full Hebrew. "Rubik" is the default (rounded, friendly), "Heebo" clean and modern, "Assistant" light and airy, "Noto Sans Hebrew" plain and very legible, "IBM Plex Sans Hebrew" crisp and corporate, "Miriam Libre" the classic Israeli office sans, "Fredoka" soft and rounded with character. Serifs: "Frank Ruhl Libre" classic and formal, "David Libre" the familiar face of official Israeli documents, "Noto Serif Hebrew" a calm modern serif. For "a serif font" pick one of the three serifs. Setting null puts the form back on the workspace brand\'s font (or Rubik).',
                ],
                'border_radius' => [
                    'kind' => 'enum',
                    'values' => Form::BORDER_RADIUS,
                    'hint' => 'Corner rounding: "none" for sharp corners, "small" for a slight radius, "full" for pill-shaped controls.',
                ],
                'size' => [
                    'kind' => 'enum',
                    'values' => Form::SIZES,
                    'hint' => 'Control and text size: "sm", "md" or "lg".',
                ],
                'text_size' => [
                    'kind' => 'enum',
                    'values' => Form::TEXT_SIZES,
                    'hint' => 'How large all text in the form reads, without changing the layout: "sm" small, "md" the default, "lg" large, "xl" extra large. Use this when the author asks for bigger or smaller letters.',
                ],
                'width' => [
                    'kind' => 'enum',
                    'values' => Form::WIDTHS,
                    'hint' => '"centered" holds the form in a column, "full" spreads it across the page.',
                ],
                'dark_mode' => [
                    'kind' => 'enum',
                    'values' => Form::DARK_MODE_VALUES,
                    'hint' => '"auto" follows the respondent\'s device, "light" and "dark" force one.',
                ],
                'transparent_background' => [
                    'kind' => 'bool',
                    'hint' => 'Drops the form\'s own background so a cover image shows through behind it.',
                ],
                'uppercase_labels' => [
                    'kind' => 'bool',
                    'hint' => 'Renders field labels in capitals. Has no visible effect on Hebrew text, so only set it when the form carries Latin labels.',
                ],
                'no_branding' => [
                    'kind' => 'bool',
                    'feature' => 'remove_branding',
                    'hint' => 'Hides the "נוצר עם Formy" credit at the foot of the form.',
                ],
            ],

            self::ACTION_EXPERIENCE => [
                'require_signer_identity_verification' => [
                    'kind' => 'bool',
                    'hint' => 'Optional email OTP for submitted signatures. Off by default. Change only when the author explicitly asks to enable or disable email-code verification, never because a signature, contract or legal/business form was requested. Null preserves the saved choice. Verifies mailbox access, not legal identity.',
                ],
                'show_progress_bar' => [
                    'kind' => 'bool',
                    'hint' => 'Shows how far through the form the respondent is.',
                ],
                'auto_focus' => [
                    'kind' => 'bool',
                    'hint' => 'Puts the cursor in the first field as the form opens.',
                ],
                'auto_save' => [
                    'kind' => 'bool',
                    'hint' => 'Keeps a respondent\'s half-finished answers in their own browser so they can come back to them. Off means a closed tab starts over.',
                ],
                'confetti_on_submission' => [
                    'kind' => 'bool',
                    'hint' => 'Celebrates a completed submission. Wrong for anything serious — a claim, a legal intake, a complaint.',
                ],
                'use_captcha' => [
                    'kind' => 'bool',
                    'hint' => 'Adds a spam challenge before the form can be sent.',
                ],
                'submit_button_text' => [
                    'kind' => 'text',
                    'max' => 50,
                    'nullable' => true,
                    'hint' => 'The wording on the send button, e.g. "שליחת הפנייה". Null restores the default.',
                ],
                're_fillable' => [
                    'kind' => 'bool',
                    'hint' => 'Offers the respondent a link to fill the form in again after sending it.',
                ],
                're_fill_button_text' => [
                    'kind' => 'text',
                    'max' => 50,
                    'nullable' => true,
                    'hint' => 'The wording on that link. Only meaningful while re_fillable is on.',
                ],
                'max_submissions_count' => [
                    'kind' => 'int',
                    'min' => 1,
                    'max' => 1_000_000,
                    'nullable' => true,
                    'hint' => 'Closes the form once this many responses have arrived. Null removes the cap.',
                ],
            ],

            self::ACTION_SUCCESS_PAGE => [
                'success_template' => [
                    'kind' => 'enum',
                    'values' => Form::SUCCESS_TEMPLATES,
                    'hint' => 'The thank-you page\'s look: "classic" is text alone, "success" adds a check mark, "celebration" adds confetti, "minimal" is a restrained check for serious forms.',
                ],
                'submitted_text' => [
                    'kind' => 'rich',
                    'max' => self::MAX_SUBMITTED_TEXT,
                    'hint' => 'The thank-you message, as Markdown or supported HTML. Say what happens next and by when, not merely "תודה".',
                ],
                'success_cta_text' => [
                    'kind' => 'text',
                    'max' => 120,
                    'nullable' => true,
                    'hint' => 'Label for an optional button under the thank-you message. Needs success_cta_url to do anything.',
                ],
                'success_cta_url' => [
                    'kind' => 'url',
                    'max' => 2_000,
                    'nullable' => true,
                    'owner_words' => true,
                    'hint' => 'Where that button goes. Only ever an address the owner gave you.',
                ],
                'redirect_url' => [
                    'kind' => 'url',
                    'max' => 2_000,
                    'nullable' => true,
                    'owner_words' => true,
                    'feature' => 'redirect_url',
                    'hint' => 'Sends the respondent straight to this address instead of showing a thank-you page. Only ever an address the owner gave you.',
                ],
            ],

            self::ACTION_PRIVACY => [
                'can_be_indexed' => [
                    'kind' => 'bool',
                    'hint' => 'Lets search engines list the form. Off is right for anything sent to a named list rather than published.',
                ],
                'enable_partial_submissions' => [
                    'kind' => 'bool',
                    'feature' => 'partial_submissions',
                    'hint' => 'Records answers as they are typed, so an abandoned form still leaves what was filled in. Collects data from people who chose not to send it, which is the reason to be deliberate about it.',
                ],
                'save_for_later' => [
                    'kind' => 'bool',
                    'feature' => 'partial_submissions',
                    'hint' => 'Offers "save and continue later" on long or multi-step forms: a respondent who asks for it gets an emailed link that reopens their answers on any device for 30 days. On by default; nothing is stored until a respondent asks. Signatures are never kept in a draft.',
                ],
                'enable_ip_tracking' => [
                    'kind' => 'bool',
                    'feature' => 'ip_tracking',
                    'hint' => 'Stores each respondent\'s IP address alongside their answers.',
                ],
                'editable_submissions' => [
                    'kind' => 'bool',
                    'feature' => 'editable_submissions',
                    'hint' => 'Lets a respondent reopen and change what they already sent.',
                ],
            ],

            self::ACTION_SEO => [
                'page_title' => [
                    'kind' => 'text',
                    'max' => 120,
                    'nullable' => true,
                    'container' => self::CONTAINER_SEO,
                    'feature' => 'seo_meta',
                    'hint' => 'The title shown when the form\'s link is pasted into WhatsApp, email or a search result.',
                ],
                'page_description' => [
                    'kind' => 'text',
                    'max' => 320,
                    'nullable' => true,
                    'container' => self::CONTAINER_SEO,
                    'feature' => 'seo_meta',
                    'hint' => 'The line under that title. One sentence saying what the form is for.',
                ],
            ],

            self::ACTION_DOCUMENTS => [
                'pdf_enabled' => [
                    'kind' => 'bool',
                    'container' => self::CONTAINER_PDF,
                    'target' => 'enabled',
                    'hint' => 'Produces a PDF of every response. The other settings here do nothing without it.',
                ],
                'attach_to_owner_email' => [
                    'kind' => 'bool',
                    'container' => self::CONTAINER_PDF,
                    'hint' => 'Attaches that PDF to the notification email the form owner receives.',
                ],
                'attach_to_respondent_email' => [
                    'kind' => 'bool',
                    'container' => self::CONTAINER_PDF,
                    'hint' => 'Attaches it to the confirmation the respondent receives, when one is configured.',
                ],
                'show_on_thank_you' => [
                    'kind' => 'bool',
                    'container' => self::CONTAINER_PDF,
                    'hint' => 'Offers the PDF for download on the thank-you page.',
                ],
                'include_hidden_fields' => [
                    'kind' => 'bool',
                    'container' => self::CONTAINER_PDF,
                    'hint' => 'Prints fields the respondent never saw, such as prefilled or computed values.',
                ],
                'accent_from_brand' => [
                    'kind' => 'bool',
                    'container' => self::CONTAINER_PDF,
                    'hint' => 'Prints the PDF in the form\'s accent colour rather than near-black.',
                ],
                'paper_from_background' => [
                    'kind' => 'bool',
                    'container' => self::CONTAINER_PDF,
                    'hint' => 'Prints the PDF\'s pages on a light tint of the form\'s page background. Does nothing without a page background, or when the form has a letterhead.',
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
     * The descriptor for one schema key under one action, or null when the
     * action does not own that key.
     */
    public static function descriptor(string $action, string $key): ?array
    {
        return self::spec()[$action][$key] ?? null;
    }

    /**
     * The form attribute a schema key writes to, and the column it sits in.
     *
     * @return array{0: ?string, 1: string} [container, stored key]
     */
    public static function target(string $key, array $descriptor): array
    {
        return [$descriptor['container'] ?? null, $descriptor['target'] ?? $key];
    }

    /**
     * The plan feature keys this table gates settings on, so the entitlement
     * map carried in `generation_params` is guaranteed to contain them.
     *
     * @return array<int, string>
     */
    public static function featureKeys(): array
    {
        $features = [];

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
