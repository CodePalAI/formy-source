<?php

namespace App\Service\AI\Prompts\Form;

use App\Service\AI\FormChat\FormChatEditor;
use App\Service\AI\HebrewUserCopyGuard;

/**
 * The JSON schema the form-chat prompt answers with.
 *
 * Whole-form generation asks the model for a form; chat editing asks it for a
 * *diff*. That difference is not cosmetic. A form already in the editor may
 * carry submissions, and every answer ever recorded is keyed by its block's
 * uuid, so a turn that re-emitted the whole form would hand back new ids for
 * blocks nobody asked to touch and orphan the data behind them. Operations
 * name the blocks they act on and leave everything else alone by construction.
 *
 * Each operation still carries a full block payload rather than a patch,
 * because OpenAI structured outputs run in strict mode: every property of every
 * object must be listed in `required`, so "just the keys I want to change" is
 * not expressible. `FormChatEditor` closes that gap on our side by merging the
 * returned block over the existing one, which is also what keeps settings the
 * schema does not model — conditional `logic`, most of all — from being wiped
 * by an unrelated edit.
 */
class FormChatOperationSchemas
{
    public const ACTION_ADD = 'add';
    public const ACTION_UPDATE = 'update';
    public const ACTION_DELETE = 'delete';
    public const ACTION_MOVE = 'move';
    public const ACTION_CLEAR_LOGIC = 'clear_logic';

    /**
     * The field settings only the chat writes — see
     * `FormFieldSchemas::FIELD_SETTINGS` for why they are an operation of
     * their own rather than keys of every block payload.
     */
    public const ACTION_SET_FIELD_SETTINGS = 'set_field_settings';

    /**
     * Two suggestions, and often none.
     *
     * A third turns a reply into a menu, and the owner stops reading what the
     * assistant actually did in order to scan what it is offering next.
     */
    public const MAX_FOLLOW_UPS = 2;

    /**
     * Form-level actions, which are *proposed* rather than applied.
     *
     * They are listed apart from the block operations above because they differ
     * in kind: a block operation edits the list this answer is about, while one
     * of these changes the form around it and can remove blocks nobody named.
     * The editor never applies them; it hands them to the client, which is the
     * only place that knows what they would cost and can ask before paying it.
     */
    public const ACTION_SET_PRESENTATION_STYLE = 'set_presentation_style';

    /**
     * The form's signing round, as it should be after the change. Requested
     * like the mode switch, and for a heavier reason: it decides who receives
     * every future response, so the owner sees who and in what order before
     * anything is saved. See `FormChatSigningRound`.
     */
    public const ACTION_SET_SIGNING_ROUND = 'set_signing_round';

    /**
     * A connection made from an address the owner pasted — Make, a webhook,
     * Slack, Discord. Requested like the round: it sends every future
     * response somewhere outside Formy. See `FormChatConnections`.
     */
    public const ACTION_CONNECT_INTEGRATION = 'connect_integration';

    /**
     * Publishing, unpublishing, closing, and the form's password: whether the
     * public can reach it at all. See `FormChatLifecycle`.
     */
    public const ACTION_SET_FORM_LIFECYCLE = 'set_form_lifecycle';

    /** Running-number format and next counter, requested for owner confirmation. */
    public const ACTION_SET_NUMBERING = 'set_numbering';

    /**
     * The answer key that hands a whole attached form to the document reader.
     *
     * Offered only on a turn that carries files. Transcribing a long form is
     * not something one chat answer can do: the chat call is sized for an edit,
     * and a form of forty questions over twelve pages written out as operations
     * is exactly the answer that ran out of room after the first page. The key
     * names what to import and where, and the job has the reader do the rest.
     */
    public const DOCUMENT_IMPORT = 'document_import';

    /**
     * The answer key for personal prefilled links: who each is for, and which
     * value goes on which field. The executor builds the links themselves.
     */
    public const PREFILL_LINKS = 'prefill_links';

    /**
     * Recipients one message can prepare links for.
     *
     * Enough for "Dana, Yossi and Ronit" in one go, and few enough that a
     * message cannot quietly become a mailing list: more than this is what the
     * bulk send screen is for, where a list is reviewed before anything leaves.
     */
    public const MAX_PREFILL_LINKS = 5;

    /** Fields one personal link may fill. */
    public const MAX_PREFILL_FIELDS = 20;

    /** Values one field may carry — only a multiple-choice field carries more than one. */
    public const MAX_PREFILL_VALUES = 20;

    /**
     * The answer key for rows of the form's batch fill list (מילוי מרוכז),
     * read out of a list the owner pasted or dictated. The executor resolves
     * them against the saved form; nothing is saved until the owner adds them.
     */
    public const BATCH_FILL_ROWS = 'batch_fill_rows';

    /**
     * Rows one message can prepare. A longer list belongs in the paste box on
     * the batch fill tab, which reads a thousand rows without a model call.
     */
    public const MAX_BATCH_FILL_ROWS = 200;

    /** Cells one row may carry: one per list column at most. */
    public const MAX_BATCH_FILL_CELLS = 30;

    /**
     * Build the response schema, limited to the block types the form's
     * presentation mode allows.
     *
     * @param array<int, string>|null $allowedFieldTypes
     * @param array<int, string>|null $allowedSettingsActions form-settings groups this
     *        install and account may change; null offers all of them
     * @param array<int, string>|null $allowedNotificationActions notification actions this
     *        turn may take; null offers all of them, an empty list none
     * @param bool $offerDocumentImport whether the turn carries files a whole form can be
     *        transcribed from
     */
    public static function build(
        ?array $allowedFieldTypes = null,
        ?array $allowedNewTypes = null,
        ?array $allowedSettingsActions = null,
        ?array $allowedNotificationActions = null,
        bool $offerDocumentImport = false,
    ): array {
        $blockPayload = ['anyOf' => FormFieldSchemas::propertyAnyOf($allowedFieldTypes)];
        $settings = FormSettingsSchemas::schema($allowedSettingsActions);
        $notifications = FormNotificationSchemas::schema($allowedNotificationActions);

        $schema = [
            'type' => 'object',
            // Every key in `properties` has to be listed here. OpenAI's strict
            // structured-output mode rejects the whole request otherwise — not
            // the field, the request — so one omission takes the entire chat
            // down rather than degrading it. `SchemasAreStrictModeValidTest`
            // holds this list and the properties below in step.
            'required' => ['intent', 'summary', 'answer', 'open_page', 'limitations', 'needs_conditional_logic', 'operations', 'form_title', 'settings_operations', 'notification_operations', 'form_operations', self::PREFILL_LINKS, self::BATCH_FILL_ROWS, 'follow_ups'],
            'additionalProperties' => false,
            'properties' => [
                'intent' => [
                    'type' => 'string',
                    'enum' => ['edit', 'answer', 'plan'],
                    'description' => 'edit for instructions to change the form, even when unsupported or already satisfied; answer for questions; plan only when the owner explicitly asks not to execute yet. answer and plan must carry no mutations.',
                ],
                'limitations' => [
                    'type' => 'array',
                    'maxItems' => 5,
                    'items' => ['type' => 'string'],
                    'description' => 'Hebrew explanations of requested parts that cannot be performed, including plan restrictions, unsupported validation, and missing context. Never claim these were implemented. Empty when there are none.',
                ],
                'answer' => [
                    'type' => ['string', 'null'],
                    'description' => 'Only for a mixed edit-and-question request: the informational answer in Hebrew, without claims that edits were applied or saved. This preserves the answer separately from the executor-owned change receipt. Null for edit-only turns; pure answer and plan turns use summary.',
                ],
                'summary' => [
                    'type' => 'string',
                    'description' => 'Hebrew. For an edit, briefly describe the proposed work, not a claim that it has been applied or saved: execution determines the actual receipt. Put explanations of unsupported or unimplemented parts in limitations. For an answer or plan this is the whole response, so write the answer itself in the present tense, never a past-tense report such as "הסברתי איך" that delivers the claim of an answer instead of the answer. No preamble or sign-off. Never mention refs, ids, JSON or field types by their English name. A form_operation is waiting for confirmation, not done.',
                ],
                'open_page' => [
                    'type' => ['string', 'null'],
                    'enum' => ['summary', null],
                    'description' => 'Set to "summary" only when answering how to see totals, sums, breakdowns or response statistics. Otherwise null.',
                ],
                'needs_conditional_logic' => [
                    'type' => 'boolean',
                    'description' => 'True only when the owner asked for a block to appear, hide or change based on an answer to another block ("show X only if Y", "ask about Z when they pick W"). Setting it runs a second pass that writes the rules, so leave it false for every other request — including ones that merely add or reword blocks.',
                ],
                'operations' => [
                    'type' => 'array',
                    'description' => 'The changes to apply, in order. Return an empty array only when the request genuinely needs no change to the form — a question about the form, a question about Formy, or an explicit instruction to describe the change first and wait. An open-ended instruction ("do something", "improve the form") is not one of those: choose the single most valuable change and return it here. This array is what actually edits the form, so a summary describing a change alongside an empty array is a false report — it is detected and the owner is told the form did not change.',
                    'items' => [
                        'anyOf' => [
                            self::addOperation(['anyOf' => FormFieldSchemas::propertyAnyOf($allowedNewTypes ?? $allowedFieldTypes)]),
                            self::updateOperation($blockPayload, $allowedFieldTypes),
                            self::deleteOperation(),
                            self::moveOperation(),
                            self::clearLogicOperation(),
                            self::fieldSettingsOperation(),
                        ],
                    ],
                ],
                'form_title' => [
                    'type' => ['string', 'null'],
                    'description' => 'The form\'s proposed new name, and only when the owner asked to rename it. Null for every other request, including ones that change a heading inside the form — a heading block is not the form\'s name. The executor validates it before the editor can apply it; generation does not save it. One line, at most ' . FormChatEditor::MAX_TITLE_LENGTH . ' characters: a longer one cannot be stored, so it is rejected and the owner is told their form was not renamed.',
                ],
                'settings_operations' => $settings,
                'notification_operations' => $notifications,
                'form_operations' => [
                    'type' => 'array',
                    'description' => 'Form-level changes to REQUEST rather than make. They are shown to the owner as a confirmation before anything happens, so never say in the summary that one is done — say it is waiting for their approval. Return an empty array unless the request plainly asks for one.',
                    'items' => [
                        'anyOf' => [
                            self::setPresentationStyleOperation(),
                            self::setSigningRoundOperation(),
                            self::connectIntegrationOperation(),
                            self::setFormLifecycleOperation(),
                            self::setNumberingOperation(),
                        ],
                    ],
                ],
                self::PREFILL_LINKS => self::prefillLinksSchema(),
                self::BATCH_FILL_ROWS => self::batchFillRowsSchema(),
                'follow_ups' => self::followUpsSchema(),
            ],
            'definitions' => FormFieldSchemas::definitionsFor($allowedFieldTypes),
        ];

        // An install with every settings group switched off would otherwise
        // declare a required property with no schema behind it, which strict
        // mode rejects outright — taking the whole chat down rather than the
        // one capability it was meant to withhold.
        foreach (['settings_operations' => $settings, 'notification_operations' => $notifications] as $key => $subSchema) {
            if ($subSchema !== null) {
                continue;
            }

            unset($schema['properties'][$key]);
            $schema['required'] = array_values(array_diff($schema['required'], [$key]));
        }

        if ($offerDocumentImport) {
            $schema['properties'][self::DOCUMENT_IMPORT] = self::documentImportSchema();
            $schema['required'][] = self::DOCUMENT_IMPORT;
            $schema['properties']['operations']['description'] .= ' When `document_import` is set, the file\'s questions arrive through it: this array then holds only the other changes the owner asked for, and is empty when there are none.';
        }

        return $schema;
    }

    /**
     * Personal prefilled links: one entry per recipient, each naming the
     * fields to fill by ref and the values to put in them.
     *
     * The answer carries intent, not a link. A model asked to write a URL has
     * to transcribe field identifiers and percent-encode Hebrew, and gets
     * either wrong often enough to matter — a link that opens on an empty form
     * or one the form will not submit. The executor resolves the refs against
     * the saved form and writes the link itself.
     */
    private static function prefillLinksSchema(): array
    {
        return [
            'type' => 'array',
            'maxItems' => self::MAX_PREFILL_LINKS,
            'description' => 'Personal prefilled links to prepare: one entry per recipient the owner named together with values for them ("a link for Dana with package 2 and price 13000"). The executor builds each link from the saved form and the owner copies and sends it themselves; never write a URL, and never say a link was sent. Empty on every other turn, including a question about how such links work.',
            'items' => [
                'type' => 'object',
                'title' => 'PrefillLink',
                'required' => ['recipient', 'fields'],
                'additionalProperties' => false,
                'properties' => [
                    'recipient' => [
                        'type' => 'string',
                        'description' => 'Who this link is for, as the owner named them, e.g. "דנה כהן". It labels the link for the owner only; it is not put into the form unless a field entry below puts it there.',
                    ],
                    'fields' => [
                        'type' => 'array',
                        'maxItems' => self::MAX_PREFILL_FIELDS,
                        'description' => 'Exactly the values the owner gave for this recipient, each on the field it belongs to. Leave out every field the owner gave no value for.',
                        'items' => [
                            'type' => 'object',
                            'required' => ['ref', 'values', 'lock'],
                            'additionalProperties' => false,
                            'properties' => [
                                'ref' => [
                                    'type' => 'string',
                                    'description' => 'Ref of the existing field this value fills, from the current form listing.',
                                ],
                                'values' => [
                                    'type' => 'array',
                                    'maxItems' => self::MAX_PREFILL_VALUES,
                                    'items' => ['type' => 'string'],
                                    'description' => 'The value, as a list: exactly one item, except a multiple-choice field (one item per chosen option) and a date range (start, then end). A choice is the option\'s exact label from the listing. A number is digits only (13000, not "13,000 ₪"). A date is YYYY-MM-DD, a date with a time YYYY-MM-DDTHH:MM, a time HH:MM, a checkbox true or false.',
                                ],
                                'lock' => [
                                    'type' => 'boolean',
                                    'description' => 'True only when the owner asked that the recipient must not be able to change this value. The executor then locks the field (disabled) for everyone who opens the form; do not add an update operation for it yourself. False otherwise.',
                                ],
                            ],
                        ],
                    ],
                ],
            ],
        ];
    }

    /**
     * Rows for the batch fill list: one per person or unit, each value on the
     * ref of the field it fills. Like a prefilled link, the answer carries
     * intent only; the executor reads every value the way the list stores it.
     */
    private static function batchFillRowsSchema(): array
    {
        return [
            'type' => ['object', 'null'],
            'description' => 'Rows for this form\'s batch fill list ("מילוי מרוכז"), set when the owner pastes or dictates a list of people or units with their values ("דירה 1 משה כהן 350, דירה 2 רות לוי 400"). One row per person or unit. Nothing is saved: the owner reviews the rows on a card and adds them to the list themselves. Never create responses and never send anything. Null on every other turn, including a question about how batch fill works.',
            'required' => ['rows'],
            'additionalProperties' => false,
            'properties' => [
                'rows' => [
                    'type' => 'array',
                    'maxItems' => self::MAX_BATCH_FILL_ROWS,
                    'items' => [
                        'type' => 'object',
                        'title' => 'BatchFillRow',
                        'required' => ['cells'],
                        'additionalProperties' => false,
                        'properties' => [
                            'cells' => [
                                'type' => 'array',
                                'maxItems' => self::MAX_BATCH_FILL_CELLS,
                                'description' => 'Exactly the values the owner gave for this row, each on the field it belongs to. Leave out every field the owner gave no value for, and every value that is the same for all rows.',
                                'items' => [
                                    'type' => 'object',
                                    'required' => ['ref', 'value'],
                                    'additionalProperties' => false,
                                    'properties' => [
                                        'ref' => [
                                            'type' => 'string',
                                            'description' => 'Ref of the existing field this value fills, from the current form listing.',
                                        ],
                                        'value' => [
                                            'type' => 'string',
                                            'description' => 'The value as the owner wrote it. A number in digits, a date YYYY-MM-DD, a choice as the option\'s exact label.',
                                        ],
                                    ],
                                ],
                            ],
                        ],
                    ],
                ],
            ],
        ];
    }

    private static function documentImportSchema(): array
    {
        return [
            'type' => ['object', 'null'],
            'description' => 'Set when the owner wants an attached form brought into this form whole: every question on every page, in order. A dedicated reader then transcribes the entire file, however many pages it has, and its questions are added after `after_ref`. Do not also write those questions as operations. Null on every other turn, including one that takes only some questions, one section or a list of options from a file.',
            'required' => ['attachments', 'after_ref'],
            'additionalProperties' => false,
            'properties' => [
                'attachments' => [
                    'type' => 'array',
                    'items' => ['type' => 'integer'],
                    'description' => 'The index of each attached file to transcribe, as shown in <attachments>, in the order its questions should appear. Leave out files that are not forms, such as a logo or a price list.',
                ],
                'after_ref' => [
                    'type' => ['string', 'null'],
                    'description' => 'Ref of the existing block the transcribed questions go after. Null places them at the end of the form.',
                ],
            ],
        ];
    }

    /**
     * The owner's import request, cleaned: which files, in which order, placed after which block.
     *
     * Null when the answer asked for no import or asked for one that names no
     * file this turn carries. An empty list of files means all of them — a
     * model that set the key without naming any meant "this", not "nothing".
     *
     * @return array{attachments: list<int>, after_ref: ?string}|null
     */
    public static function documentImport(mixed $raw, int $attachmentCount): ?array
    {
        if (! is_array($raw) || $attachmentCount < 1) {
            return null;
        }

        $indexes = [];
        foreach (is_array($raw['attachments'] ?? null) ? $raw['attachments'] : [] as $index) {
            if (is_int($index) && $index >= 1 && $index <= $attachmentCount && ! in_array($index, $indexes, true)) {
                $indexes[] = $index;
            }
        }

        if ($indexes === [] && ($raw['attachments'] ?? []) !== []) {
            return null;
        }

        $afterRef = is_string($raw['after_ref'] ?? null) && trim($raw['after_ref']) !== ''
            ? trim($raw['after_ref'])
            : null;

        return [
            'attachments' => $indexes === [] ? range(1, $attachmentCount) : $indexes,
            'after_ref' => $afterRef,
        ];
    }

    /**
     * At most two, and usually none.
     *
     * A chip is not a question the turn is waiting on — the work is already
     * done and the summary already stands on its own. It is the next message
     * the owner was likely to write, offered so they do not have to compose it.
     *
     * That distinction is what keeps this compatible with the prompt's standing
     * "act, do not ask" rule. The rule exists because every message costs the
     * owner one of a small monthly allowance, so a turn that only asks has
     * spent their money and changed nothing. A chip attached to a turn that
     * *did* the work costs nothing to display, and clicking one only fills the
     * message box — the owner still presses send, so the charge stays where
     * they can see it coming.
     */
    private static function followUpsSchema(): array
    {
        return [
            'type' => 'array',
            'maxItems' => self::MAX_FOLLOW_UPS,
            'description' => 'Up to ' . self::MAX_FOLLOW_UPS . ' likely next requests, offered as one-click suggestions. Return an empty array unless something genuinely follows from what you just did — an empty array is the common and correct answer. The one exception is a turn that answered "what else could I do?" or "any ideas?": there the suggestions are the answer the owner asked for, so return two.',
            'items' => [
                'type' => 'object',
                'required' => ['label', 'prompt'],
                'additionalProperties' => false,
                'properties' => [
                    'label' => [
                        'type' => 'string',
                        'description' => 'Two to five Hebrew words naming the suggestion as the owner would think of it, e.g. "לשנות גם את סעיף 4" or "להפוך גם את הטלפון לחובה".',
                    ],
                    'prompt' => [
                        'type' => 'string',
                        'description' => 'The complete Hebrew instruction this suggestion stands for, written as the owner would write it. It is placed in their message box for them to send or edit, so it must read as a request from them and stand on its own without this conversation.',
                    ],
                ],
            ],
        ];
    }

    /**
     * Bring the turn's suggestions within bounds, and drop what cannot be shown.
     *
     * Nothing here throws. The edit has already been computed and charged for,
     * and losing it over a malformed suggestion would trade the thing the owner
     * asked for against an accessory to it.
     *
     * @return list<array{label: string, prompt: string}>
     */
    public static function sanitize(mixed $raw): array
    {
        if (! is_array($raw)) {
            return [];
        }

        $clean = [];

        foreach ($raw as $candidate) {
            if (count($clean) >= self::MAX_FOLLOW_UPS) {
                break;
            }

            if (! is_array($candidate)) {
                continue;
            }

            $label = trim((string) ($candidate['label'] ?? ''));
            $prompt = trim((string) ($candidate['prompt'] ?? ''));

            if ($label === '' || $prompt === '') {
                continue;
            }

            // A suggestion the owner cannot read is worse than no suggestion,
            // and unlike a button label there is no Hebrew default behind it.
            if (HebrewUserCopyGuard::isUntranslatedEnglish($label) || HebrewUserCopyGuard::isUntranslatedEnglish($prompt)) {
                continue;
            }

            $clean[] = ['label' => $label, 'prompt' => $prompt];
        }

        return $clean;
    }

    private static function addOperation(array $blockPayload): array
    {
        return [
            'type' => 'object',
            'title' => 'AddBlock',
            'required' => ['action', 'after_ref', 'block'],
            'additionalProperties' => false,
            'properties' => [
                'action' => ['type' => 'string', 'enum' => [self::ACTION_ADD]],
                'after_ref' => [
                    'type' => ['string', 'null'],
                    'description' => 'Ref of the existing block this new block is placed after. Use null to append it at the end of the form. To place it first, use the ref of no block and instead move it afterwards.',
                ],
                'block' => $blockPayload,
            ],
        ];
    }

    private static function updateOperation(array $blockPayload, ?array $allowedFieldTypes): array
    {
        $keys = [];
        foreach (FormFieldSchemas::PROPERTY_REFS as $definition) {
            $type = FormFieldSchemas::typeForRef($definition);
            if ($type !== null && ($allowedFieldTypes === null || in_array($type, $allowedFieldTypes, true))) {
                $keys = array_merge($keys, FormChatEditPrompt::settingKeysFor($type));
            }
        }

        return [
            'type' => 'object',
            'title' => 'UpdateBlock',
            'required' => ['action', 'ref', 'changed_keys', 'block'],
            'additionalProperties' => false,
            'properties' => [
                'action' => ['type' => 'string', 'enum' => [self::ACTION_UPDATE]],
                'ref' => [
                    'type' => 'string',
                    'description' => 'Ref of the existing block to change. It must be one of the refs listed in the current form.',
                ],
                'changed_keys' => [
                    'type' => 'array',
                    'items' => ['type' => 'string', 'enum' => array_values(array_unique($keys))],
                    'description' => 'Only the top-level block settings the owner asked to change, e.g. ["required"] or ["select","without_dropdown"]. Other settings are preserved by the executor, regardless of the full payload. Include "type" for a type conversion. Use one update per existing block.',
                ],
                'block' => array_merge($blockPayload, [
                    'description' => 'Full structured payload; only changed_keys are applied. Unchanged settings are preserved by the executor. For a type conversion, also declare the new type-specific settings that must be configured. Use the unchanged marker for long content you are not editing.',
                ]),
            ],
        ];
    }

    private static function deleteOperation(): array
    {
        return [
            'type' => 'object',
            'title' => 'DeleteBlock',
            'required' => ['action', 'ref'],
            'additionalProperties' => false,
            'properties' => [
                'action' => ['type' => 'string', 'enum' => [self::ACTION_DELETE]],
                'ref' => [
                    'type' => 'string',
                    'description' => 'Ref of the existing block to remove from the form.',
                ],
            ],
        ];
    }

    private static function moveOperation(): array
    {
        return [
            'type' => 'object',
            'title' => 'MoveBlock',
            'required' => ['action', 'ref', 'after_ref'],
            'additionalProperties' => false,
            'properties' => [
                'action' => ['type' => 'string', 'enum' => [self::ACTION_MOVE]],
                'ref' => [
                    'type' => 'string',
                    'description' => 'Ref of the block to reposition.',
                ],
                'after_ref' => [
                    'type' => ['string', 'null'],
                    'description' => 'Ref of the block it should follow. Use null to move it to the very top of the form.',
                ],
            ],
        ];
    }

    private static function clearLogicOperation(): array
    {
        return [
            'type' => 'object',
            'title' => 'ClearBlockLogic',
            'required' => ['action', 'ref'],
            'additionalProperties' => false,
            'properties' => [
                'action' => ['type' => 'string', 'enum' => [self::ACTION_CLEAR_LOGIC]],
                'ref' => [
                    'type' => 'string',
                    'description' => 'Existing block whose conditional rules the owner explicitly asked to remove. This clears rules only; update hidden/required/disabled separately if their static values should change.',
                ],
            ],
        ];
    }

    /**
     * Change the settings only the chat writes on one existing field: each
     * value null unless the owner asked for that setting.
     */
    private static function fieldSettingsOperation(): array
    {
        $properties = [
            'action' => ['type' => 'string', 'enum' => [self::ACTION_SET_FIELD_SETTINGS]],
            'ref' => [
                'type' => 'string',
                'description' => 'Ref of the existing field these settings belong to.',
            ],
        ];
        foreach (FormFieldSchemas::FIELD_SETTINGS as $key => $setting) {
            $properties[$key] = $setting['schema'];
        }

        return [
            'type' => 'object',
            'title' => 'SetFieldSettings',
            'description' => 'Settings of one existing field that its block payload does not carry: remembering a value on the respondent\'s device, an input mask, a time format, the countries a phone field offers. Every value is null except the ones the owner asked to change. To change the field\'s other settings in the same turn — turning hidden input off for a mask — add an update for the same ref as well.',
            'required' => array_keys($properties),
            'additionalProperties' => false,
            'properties' => $properties,
        ];
    }

    /**
     * Ask for the form's signing round as it should be after the change: every
     * step, in order, the kept ones by their listing key.
     *
     * Small on purpose. Reminders, an email code and a phone channel are not
     * here: a kept step keeps them, and a new step starts the way the builder
     * starts one.
     */
    private static function setSigningRoundOperation(): array
    {
        $nullableString = static fn (string $description): array => ['type' => ['string', 'null'], 'description' => $description];

        return [
            'type' => 'object',
            'title' => 'SetSigningRound',
            'required' => ['action', 'enabled', 'steps'],
            'additionalProperties' => false,
            'properties' => [
                'action' => ['type' => 'string', 'enum' => [self::ACTION_SET_SIGNING_ROUND]],
                'enabled' => [
                    'type' => 'boolean',
                    'description' => 'Whether the round runs after the change. false switches it off and keeps its steps.',
                ],
                'steps' => [
                    'type' => 'array',
                    'maxItems' => 30,
                    'description' => 'The whole round after the change, in order: every step that should exist, kept ones included. A current step left out is removed.',
                    'items' => [
                        'type' => 'object',
                        'required' => ['keep', 'action', 'me', 'email', 'email_field', 'name', 'label', 'stamp'],
                        'additionalProperties' => false,
                        'properties' => [
                            'keep' => $nullableString('Listing key (s1, s2…) of the current step this is; it keeps its settings. Null for a new step.'),
                            'action' => [
                                'type' => 'string',
                                'enum' => ['sign', 'approve', 'acknowledge', 'cc'],
                                'description' => 'sign = חתימה, approve = אישור, acknowledge = אישור קריאה, cc = עותק בלבד.',
                            ],
                            'me' => ['type' => 'boolean', 'description' => 'true when the step is the owner themselves.'],
                            'email' => $nullableString('An address exactly as the owner wrote it in this conversation. Null when `me` or `email_field` names the person, or a kept step keeps its own.'),
                            'email_field' => $nullableString('Ref of a saved email question whose answer is the address. Null otherwise.'),
                            'name' => $nullableString('The person\'s name as the owner wrote it, or null.'),
                            'label' => $nullableString('A short Hebrew title for the step, such as "מנהל ישיר", or null.'),
                            'stamp' => [
                                'type' => ['string', 'null'],
                                'enum' => ['off', 'optional', 'required', null],
                                'description' => 'Sign steps only: "required" or "optional" when the owner wants this signer to add a company stamp under their signature ("חתימה וחותמת"), "off" to stop asking for one. Null keeps what a kept step has; a new step starts without.',
                            ],
                        ],
                    ],
                ],
            ],
        ];
    }

    /**
     * Ask to connect the form to an address the owner pasted.
     */
    private static function connectIntegrationOperation(): array
    {
        return [
            'type' => 'object',
            'title' => 'ConnectIntegration',
            'required' => ['action', 'service', 'url'],
            'additionalProperties' => false,
            'properties' => [
                'action' => ['type' => 'string', 'enum' => [self::ACTION_CONNECT_INTEGRATION]],
                'service' => [
                    'type' => 'string',
                    'enum' => array_keys(\App\Service\AI\FormChat\FormChatConnections::SERVICES),
                    'description' => 'Where the address leads, as the owner named it; "webhook" for any other address that should receive each response.',
                ],
                'url' => [
                    'type' => 'string',
                    'description' => 'The address exactly as the owner pasted it in this conversation, never completed, corrected or composed.',
                ],
            ],
        ];
    }

    /**
     * Ask to publish, unpublish or close the form, close it on a date, or set
     * or remove its password. Each value null or false unless asked for.
     */
    private static function setFormLifecycleOperation(): array
    {
        $nullable = static fn (string $description): array => ['type' => ['string', 'null'], 'description' => $description];

        return [
            'type' => 'object',
            'title' => 'SetFormLifecycle',
            'required' => ['action', 'visibility', 'closes_at', 'remove_closing_date', 'closed_text', 'password', 'remove_password'],
            'additionalProperties' => false,
            'properties' => [
                'action' => ['type' => 'string', 'enum' => [self::ACTION_SET_FORM_LIFECYCLE]],
                'visibility' => [
                    'type' => ['string', 'null'],
                    'enum' => ['public', 'draft', 'closed', null],
                    'description' => '"public" publishes it, "draft" takes it offline, "closed" stops new responses now. Null to leave it.',
                ],
                'closes_at' => $nullable('When it stops taking responses, in Israel time: "YYYY-MM-DDTHH:MM", or "YYYY-MM-DD" for the end of that day. Null to leave it.'),
                'remove_closing_date' => ['type' => 'boolean', 'description' => 'true to take away a closing date.'],
                'closed_text' => $nullable('A short Hebrew message shown once it is closed, only if the owner asked for one.'),
                'password' => $nullable('The password exactly as the owner typed it in this conversation. Null unless they gave one.'),
                'remove_password' => ['type' => 'boolean', 'description' => 'true to take the password away.'],
            ],
        ];
    }

    private static function setNumberingOperation(): array
    {
        return [
            'type' => 'object',
            'title' => 'SetNumbering',
            'required' => ['action', 'next', 'fields'],
            'additionalProperties' => false,
            'properties' => [
                'action' => ['type' => 'string', 'enum' => [self::ACTION_SET_NUMBERING]],
                'next' => [
                    'type' => ['integer', 'null'],
                    'description' => 'The next response number to issue, or null to keep the current next number.',
                ],
                'fields' => [
                    'type' => 'array',
                    'description' => 'Auto-number text fields whose format changes. Empty when only the next number changes.',
                    'items' => [
                        'type' => 'object',
                        'required' => ['ref', 'prefix', 'min_digits'],
                        'additionalProperties' => false,
                        'properties' => [
                            'ref' => ['type' => 'string', 'description' => 'The ref of an existing auto-number text field.'],
                            'prefix' => ['type' => ['string', 'null'], 'description' => 'New prefix, e.g. "2028-", or null for none.'],
                            'min_digits' => ['type' => ['integer', 'null'], 'description' => 'Minimum digits, 1-10, e.g. 4 for 0001, or null for none.'],
                        ],
                    ],
                ],
            ],
        ];
    }

    /**
     * Ask to switch the form between its two filling experiences.
     *
     * A request, not a change: the two modes do not accept the same block types,
     * so switching can remove blocks — and with them every answer already given
     * to those blocks. The owner is shown exactly what would go before deciding.
     */
    private static function setPresentationStyleOperation(): array
    {
        return [
            'type' => 'object',
            'title' => 'SetPresentationStyle',
            'required' => ['action', 'style'],
            'additionalProperties' => false,
            'properties' => [
                'action' => ['type' => 'string', 'enum' => [self::ACTION_SET_PRESENTATION_STYLE]],
                'style' => [
                    'type' => 'string',
                    'enum' => [PresentationRules::MODE_CLASSIC, PresentationRules::MODE_FOCUSED],
                    'description' => 'The filling experience to switch to: "classic" shows several questions on a page, "focused" shows one question at a time. Only request the mode the form is not already in.',
                ],
            ],
        ];
    }
}
