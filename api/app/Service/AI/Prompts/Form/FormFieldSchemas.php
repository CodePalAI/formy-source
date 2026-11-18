<?php

namespace App\Service\AI\Prompts\Form;

use App\Service\Forms\RepeaterSchema;
use Illuminate\Support\Str;

class FormFieldSchemas
{
    /**
     * Barcode symbologies the scanner supports.
     *
     * Mirrors `barcodeDecodersOptions` in
     * `client/components/open/forms/fields/components/FieldOptions.vue`, which
     * is what the field editor offers a human. The model gets the same list so
     * it cannot invent one: an unknown decoder is not rejected anywhere
     * downstream, it just yields a scanner that matches nothing.
     */
    public const BARCODE_DECODERS = [
        'qr_reader',
        'ean_reader',
        'ean_8_reader',
        'upc_reader',
        'upc_e_reader',
        'code_128_reader',
        'code_39_reader',
    ];

    /**
     * Base property schema that all field types extend
     */
    public const BASE_PROPERTY_SCHEMA = [
        'type' => 'object',
        'required' => ['ref', 'name', 'help', 'hidden', 'required', 'placeholder', 'width', 'disabled', 'prefill', 'help_position'],
        'additionalProperties' => false,
        'properties' => [
            'ref' => [
                'type' => 'string',
                'description' => 'A short, unique, lowercase snake_case identifier for this block in ASCII letters/digits/underscores only (ex: "full_name", "budget_range", "intro_text"). Never Hebrew. It is used to reference this block from conditional logic and computed formulas, and is discarded afterwards.'
            ],
            'name' => [
                'type' => 'string',
                'description' => 'The name/label of the field. Always use a name for the block - even for hidden fields & layout blocks (text fields, page breaks, dividers, etc).'
            ],
            'help' => [
                'type' => 'string',
                'description' => 'Rich-text help for the field, in Markdown or supported HTML (default: "" leave empty if not needed)'
            ],
            'hidden' => [
                'type' => 'boolean',
                'description' => 'Whether the field is hidden from the respondent (default: false). Use for values pre-filled from URL parameters, or for blocks that a logic rule reveals later.'
            ],
            'required' => [
                'type' => 'boolean',
                'description' => 'Whether the field is required (default: false)'
            ],
            'placeholder' => [
                'type' => 'string',
                'description' => 'Placeholder text for the field. Leave empty if not needed (default: "")'
            ],
            'width' => [
                'type' => 'string',
                'enum' => ['full', '1/2', '1/3', '2/3', '1/4', '3/4'],
                'description' => 'Width of the field in the form layout. "full" takes the entire width, "1/2" takes half width, "1/3" takes a third, etc. (default: "full")',
            ],
            'disabled' => [
                'type' => 'boolean',
                'description' => 'Whether the field is read-only for the respondent (default: false). Use together with prefill for values the respondent may see but not change.'
            ],
            'prefill' => [
                'type' => ['string', 'null'],
                'description' => 'Default value pre-filled into the field, the same for every respondent — never a value that belongs to one particular recipient. Use null when there is no sensible default. Only rich_text fields accept Markdown or supported HTML here; all other types use plain values. For select/multi_select use the exact option name; for checkbox use "true"/"false".'
            ],
            'help_position' => [
                'type' => ['string', 'null'],
                'enum' => ['below_input', 'above_input', null],
                'description' => 'Where the help text is displayed. Use null for the default (below_input).'
            ]
        ]
    ];

    /**
     * Complete field type definitions for all available form field types
     */
    public const FIELD_TYPE_DEFINITIONS = [
        'baseProperty' => self::BASE_PROPERTY_SCHEMA,
        'option' => [
            'type' => 'object',
            'required' => ['name', 'id'],
            'additionalProperties' => false,
            'properties' => [
                'name' => ['type' => 'string'],
                'id' => ['type' => 'string']
            ]
        ],
        'selectOptions' => [
            'type' => 'object',
            'required' => ['options'],
            'additionalProperties' => false,
            'properties' => [
                'options' => [
                    'type' => 'array',
                    'items' => ['$ref' => '#/definitions/option'],
                    'description' => 'Options for select fields'
                ]
            ]
        ],
        'textProperty' => [
            'type' => 'object',
            'required' => ['type', 'core', 'multi_lines', 'generates_uuid', 'max_char_limit', 'hide_field_name', 'show_char_limit', 'secret_input', 'generates_auto_increment_id', 'auto_increment_prefix', 'auto_increment_min_digits'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['text']],
                'multi_lines' => [
                    'type' => 'boolean',
                    'description' => 'Whether the text field should have multiple lines (default: false)',
                ],
                'generates_uuid' => [
                    'type' => 'boolean',
                    'description' => 'Whether the field should generate a UUID (default: false). Use for a hidden reference/confirmation number.'
                ],
                'generates_auto_increment_id' => [
                    'type' => 'boolean',
                    'description' => 'Whether the field should generate a sequential number per submission (default: false). Use for a hidden ticket/order number. Never combine with generates_uuid on the same field.'
                ],
                'auto_increment_prefix' => [
                    'type' => ['string', 'null'],
                    'description' => 'Only with generates_auto_increment_id. Literal text before the running number; receipts like "2027-0001" use prefix "2027-". Null for no prefix.',
                ],
                'auto_increment_min_digits' => [
                    'type' => ['integer', 'null'],
                    'description' => 'Only with generates_auto_increment_id. Minimum zero-padded digit count; receipts like "2027-0001" use min digits 4. Null for no padding.',
                ],
                'max_char_limit' => [
                    'type' => ['integer', 'string'],
                    'description' => 'Maximum character limit for text fields (default: 500)'
                ],
                'hide_field_name' => [
                    'type' => 'boolean',
                    'description' => 'Whether to hide the field name (default: false)'
                ],
                'show_char_limit' => [
                    'type' => 'boolean',
                    'description' => 'Whether to show the character limit counter (default: false). Useful for long free-text answers.'
                ],
                'secret_input' => [
                    'type' => 'boolean',
                    'description' => 'Whether to mask the value like a password (default: false). Never combine with multi_lines.'
                ],
                'core' => ['$ref' => '#/definitions/baseProperty'],
            ]
        ],
        'richTextProperty' => [
            'type' => 'object',
            'required' => ['type', 'core', 'max_char_limit'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['rich_text']],
                'max_char_limit' => [
                    'type' => ['integer', 'string'],
                    'description' => 'Maximum character limit for rich text fields (default: 1000)'
                ],
                'core' => ['$ref' => '#/definitions/baseProperty'],
            ]
        ],
        'dateProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'with_time', 'time_only', 'date_range', 'prefill_today', 'disable_past_dates', 'disable_future_dates'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['date']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'with_time' => [
                    'type' => 'boolean',
                    'description' => 'Whether to include time selection with the date (default: false)',
                ],
                'time_only' => [
                    'type' => 'boolean',
                    'description' => 'Collect only a time, without a date (default: false). Never combine with with_time or date_range.'
                ],
                'date_range' => [
                    'type' => 'boolean',
                    'description' => 'Collect a start and end date instead of a single date (default: false). Use for stays, holidays, or project windows.'
                ],
                'prefill_today' => [
                    'type' => 'boolean',
                    'description' => 'Pre-fill the field with today\'s date (default: false).'
                ],
                'disable_past_dates' => [
                    'type' => 'boolean',
                    'description' => 'Block dates before today (default: false). Use for bookings, appointments and deliveries. Never combine with disable_future_dates.'
                ],
                'disable_future_dates' => [
                    'type' => 'boolean',
                    'description' => 'Block dates after today (default: false). Use for dates of birth or past events. Never combine with disable_past_dates.'
                ]
            ]
        ],
        'urlProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'max_char_limit'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['url']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'max_char_limit' => [
                    'type' => ['integer', 'string'],
                    'description' => 'Maximum character limit for URL fields (default: 500)'
                ]
            ]
        ],
        'phoneNumberProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'use_simple_text_input'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['phone_number']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'use_simple_text_input' => [
                    'type' => 'boolean',
                    'description' => 'Drop the country selector and accept a plain typed number (default: false). Prefer false so international numbers stay valid.'
                ],
            ]
        ],
        'emailProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'max_char_limit'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['email']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'max_char_limit' => [
                    'type' => ['integer', 'string'],
                    'description' => 'Maximum character limit for email fields (default: 320)'
                ]
            ]
        ],
        'checkboxProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'use_toggle_switch'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['checkbox']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'use_toggle_switch' => [
                    'type' => 'boolean',
                    'description' => 'Whether to display the checkbox as a toggle switch (default: false)',
                ]
            ]
        ],
        'selectProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'select', 'without_dropdown', 'use_focused_selector', 'allow_creation', 'allow_other', 'shuffle_options'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['select']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'select' => ['$ref' => '#/definitions/selectOptions'],
                'without_dropdown' => [
                    'type' => 'boolean',
                    'description' => 'True displays radio buttons; false displays a dropdown. Explicit dropdown requests always take precedence over the small-choice default. Preserve the current style on unrelated edits.',
                ],
                'use_focused_selector' => [
                    'type' => ['boolean', 'null'],
                    'description' => 'In focused mode, false disables the large choice buttons. Set false together with without_dropdown false for an explicitly requested dropdown. Null keeps the mode default.',
                ],
                'allow_creation' => [
                    'type' => 'boolean',
                    'description' => 'Let the respondent add an option that is not in the list, which then joins the dropdown for the rest of their session (default: false).'
                ],
                'allow_other' => [
                    'type' => 'boolean',
                    'description' => 'Add a final "other" row that opens a free-text box, and store what is typed as the answer (default: false). Use this rather than writing an "other" option by hand, which would only record the word "other". Mutually exclusive with allow_creation.'
                ],
                'shuffle_options' => [
                    'type' => 'boolean',
                    'description' => 'Randomise the option order per respondent (default: false). Only for unbiased research questions, never for ordered scales or ranked choices.'
                ]
            ]
        ],
        'multiSelectProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'multi_select', 'without_dropdown', 'use_focused_selector', 'allow_creation', 'allow_other', 'shuffle_options', 'min_selection', 'max_selection'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['multi_select']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'multi_select' => ['$ref' => '#/definitions/selectOptions'],
                'without_dropdown' => [
                    'type' => 'boolean',
                    'description' => 'Whether to display multi-select options as checkboxes instead of a dropdown. Recommended for small choices (<5 options) (default: false)',
                ],
                'use_focused_selector' => [
                    'type' => ['boolean', 'null'],
                    'description' => 'False with without_dropdown false forces a dropdown even in focused mode. Null keeps the mode default.',
                ],
                'allow_creation' => [
                    'type' => 'boolean',
                    'description' => 'Let the respondent add an option that is not in the list (default: false).'
                ],
                'allow_other' => [
                    'type' => 'boolean',
                    'description' => 'Add a final "other" row that opens a free-text box, and store what is typed alongside the ticked options (default: false). Use this rather than writing an "other" option by hand. Mutually exclusive with allow_creation.'
                ],
                'shuffle_options' => [
                    'type' => 'boolean',
                    'description' => 'Randomise the option order per respondent (default: false).'
                ],
                'min_selection' => [
                    'type' => ['integer', 'null'],
                    'description' => 'Minimum number of options the respondent must pick. Use null for no minimum.'
                ],
                'max_selection' => [
                    'type' => ['integer', 'null'],
                    'description' => 'Maximum number of options the respondent may pick. Use null for no maximum. Set it when the question says "choose up to N".'
                ]
            ]
        ],
        'matrixProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'rows', 'columns'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['matrix']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'rows' => [
                    'type' => 'array',
                    'items' => ['type' => 'string'],
                    'description' => 'Rows for matrix fields (ex: ["Row 1"])'
                ],
                'columns' => [
                    'type' => 'array',
                    'items' => ['type' => 'string'],
                    'description' => 'Columns for matrix fields (ex: ["1", "2", "3"])'
                ]
            ]
        ],
        /**
         * A repeatable group. Deliberately not a `$ref` to baseProperty for
         * its children: the child shape is a closed, much smaller contract
         * than a top-level field, and letting the model reach the full base
         * schema here is how it starts writing uploads, logic and generated
         * ids into a group that cannot hold them.
         *
         * Every key is listed in `required` because strict structured outputs
         * allow no optional ones; anything genuinely optional is nullable
         * instead, and the sanitizer drops the nulls.
         */
        'repeaterProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'repeater'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => [RepeaterSchema::TYPE]],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'repeater' => ['$ref' => '#/definitions/repeaterConfig'],
            ]
        ],
        'repeaterConfig' => [
            'type' => 'object',
            'required' => ['fields', 'min_entries', 'max_entries', 'add_label', 'entry_label'],
            'additionalProperties' => false,
            'properties' => [
                'fields' => [
                    'type' => 'array',
                    'items' => ['$ref' => '#/definitions/repeaterChild'],
                    'description' => 'The questions asked once per entry, at most ' . RepeaterSchema::MAX_CHILD_FIELDS . '. Keep it to the few that genuinely repeat; everything asked once stays a normal field outside the group.',
                ],
                'min_entries' => [
                    'type' => ['integer', 'null'],
                    'description' => 'Entries the respondent must fill before submitting. Use 1 when at least one is required, 0 when the whole group is optional.',
                ],
                'max_entries' => [
                    'type' => ['integer', 'null'],
                    'description' => 'Cap on entries. Null uses the default of ' . RepeaterSchema::DEFAULT_MAX_ENTRIES . '; never above ' . RepeaterSchema::ENTRIES_CEILING . '.',
                ],
                'add_label' => [
                    'type' => ['string', 'null'],
                    'description' => 'Text on the button that adds an entry, in the form language (ex: "הוספת סעיף תקציבי"). Null uses the default.',
                ],
                'entry_label' => [
                    'type' => ['string', 'null'],
                    'description' => 'Singular name of one entry, used to head each row (ex: "סעיף"). Null uses the default.',
                ],
            ]
        ],
        'repeaterChild' => [
            'type' => 'object',
            'required' => ['ref', 'name', 'type', 'required', 'placeholder', 'help', 'width', 'select', 'hidden', 'formula', 'allow_creation', 'show_when'],
            'additionalProperties' => false,
            'properties' => [
                'ref' => ['type' => ['string', 'null'], 'description' => 'Unique ASCII reference within this group, used by sibling calculated fields (ex: amount). Null when not referenced.'],
                'name' => ['type' => 'string', 'description' => 'Question label, in the form language.'],
                'type' => [
                    'type' => 'string',
                    'enum' => RepeaterSchema::ALLOWED_CHILD_TYPES,
                    'description' => 'Only these can repeat. Uploads, signatures, payments and generated ids are excluded because they cannot repeat safely.',
                ],
                'required' => ['type' => ['boolean', 'null']],
                'hidden' => ['type' => ['boolean', 'null'], 'description' => 'Hide a computed reporting value from respondents while saving it for reports. Normally false for editable children.'],
                'formula' => ['type' => ['string', 'null'], 'description' => 'For computed children only: the same arithmetic/date functions as a top-level calculation, reading sibling refs or scalar top-level refs. Use "-{amount}" for a negative per-item reporting amount. Never reference a whole group. Null for other types.'],
                'placeholder' => ['type' => ['string', 'null']],
                'help' => ['type' => ['string', 'null']],
                'width' => [
                    'type' => ['string', 'null'],
                    'enum' => ['full', '1/2', '1/3', '2/3', null],
                    'description' => 'Width within one entry. Several narrow children read as one row (ex: "1/2" and "1/2").',
                ],
                'select' => ['$ref' => '#/definitions/repeaterChildOptions'],
                'allow_creation' => ['type' => ['boolean', 'null'], 'description' => 'For select children only: allow a new scalar choice for this response, never a shared suggestion or a change to the option catalog. Null/false keeps a closed list.'],
                'show_when' => ['$ref' => '#/definitions/repeaterShowWhen'],
            ]
        ],
        'repeaterShowWhen' => [
            'type' => ['object', 'null'],
            'required' => ['version', 'conditions'],
            'additionalProperties' => false,
            'description' => 'Positive per-item visibility. Null means always active. Never combine with permanent hidden. A required child is required only while this condition matches. References may use same-item siblings or scalar top-level form fields, never another item/list.',
            'properties' => [
                'version' => ['type' => 'integer', 'enum' => [1]],
                'conditions' => ['$ref' => '#/definitions/repeaterConditionNode'],
            ],
        ],
        'repeaterConditionNode' => [
            'anyOf' => [
                [
                    'type' => 'object', 'required' => ['operatorIdentifier', 'children'], 'additionalProperties' => false,
                    'properties' => [
                        'operatorIdentifier' => ['type' => 'string', 'enum' => ['and', 'or']],
                        'children' => ['type' => 'array', 'items' => ['$ref' => '#/definitions/repeaterConditionNode']],
                    ],
                ],
                [
                    'type' => 'object', 'required' => ['identifier', 'value'], 'additionalProperties' => false,
                    'properties' => [
                        'identifier' => ['type' => 'string', 'description' => 'Reference of the source field.'],
                        'value' => [
                            'type' => 'object', 'required' => ['property_meta', 'operator', 'value'], 'additionalProperties' => false,
                            'properties' => [
                                'property_meta' => ['$ref' => '#/definitions/repeaterConditionReference'],
                                'operator' => ['type' => 'string', 'description' => 'An existing scalar condition comparator for the source type. Prefer equals, is_checked, is_not_empty, greater_than or before. No regex or submission-history queries.'],
                                'value' => [
                                    'anyOf' => [
                                        ['type' => ['string', 'number', 'boolean', 'null']],
                                        [
                                            'type' => 'object', 'required' => ['field_ref'], 'additionalProperties' => false,
                                            'properties' => ['field_ref' => ['$ref' => '#/definitions/repeaterConditionReference']],
                                        ],
                                    ],
                                ],
                            ],
                        ],
                    ],
                ],
            ],
        ],
        'repeaterConditionReference' => [
            'type' => 'object', 'required' => ['id', 'type', 'scope', 'repeater_id'], 'additionalProperties' => false,
            'properties' => [
                'id' => ['type' => 'string', 'description' => 'Source ref (or an existing field id), resolved only within the explicit scope.'],
                'type' => ['type' => 'string', 'enum' => ['text', 'number', 'select', 'date', 'email', 'phone_number', 'checkbox', 'url', 'computed', 'rating', 'scale', 'slider']],
                'scope' => ['type' => 'string', 'enum' => ['item', 'form']],
                'repeater_id' => ['type' => ['string', 'null'], 'description' => 'Owning group ref/id for item scope; null may mean this new group. Must be null for form scope.'],
            ],
        ],
        'repeaterChildOptions' => [
            'type' => ['object', 'null'],
            'required' => ['options'],
            'additionalProperties' => false,
            'description' => 'Options for a `select` child. Null for every other type.',
            'properties' => [
                'options' => [
                    'type' => 'array',
                    'items' => [
                        'type' => 'object',
                        'required' => ['name'],
                        'additionalProperties' => false,
                        'properties' => ['name' => ['type' => 'string']],
                    ],
                ],
            ]
        ],
        'numberProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'min_value', 'max_value'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['number']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'min_value' => [
                    'type' => ['number', 'null'],
                    'description' => 'Minimum accepted number, inclusive. Null removes the lower bound; use 0 for a non-negative amount.',
                ],
                'max_value' => [
                    'type' => ['number', 'null'],
                    'description' => 'Maximum accepted number, inclusive. Null removes the upper bound.',
                ],
            ]
        ],
        'computedProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'formula', 'display_style'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['computed']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'formula' => [
                    'type' => 'string',
                    'description' => 'Formula calculated live from other answers. Reference other blocks by their ref inside curly braces, ex: "{quantity} * {unit_price}" or "ROUND({subtotal} * 1.18, 2)". Supported operators: + - * / unary minus and parentheses. Supported functions, case-insensitive: ABS(x), CEIL(x), FLOOR(x), ROUND(x[, decimals 0-10]), MIN(a, b, ...), MAX(a, b, ...), MONTH(date), YEAR(date), DAY(date). Date parts use the entered calendar date, never an hours-only field. There are no other functions - no SUM, IF, CONCAT, LEN, UPPER, LOWER - and no comparisons or conditionals; add values with +. Reference numeric blocks in arithmetic; use date refs inside date-part functions.'
                ],
                'display_style' => [
                    'type' => 'string',
                    'enum' => ['input', 'text'],
                    'description' => 'How the result is shown: "input" renders a read-only field, "text" renders inline text (default: "input").'
                ]
            ]
        ],
        'ratingProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'rating_max_value'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['rating']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'rating_max_value' => [
                    'type' => 'integer',
                    'description' => 'Maximum rating for rating fields (default: 5)'
                ]
            ]
        ],
        'scaleProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'scale_min_value', 'scale_max_value', 'scale_step_value'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['scale']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'scale_min_value' => [
                    'type' => 'integer',
                    'description' => 'Minimum value for scale fields (default: 1)'
                ],
                'scale_max_value' => [
                    'type' => 'integer',
                    'description' => 'Maximum value for scale fields (default: 5). Use 0-10 for an NPS question.'
                ],
                'scale_step_value' => [
                    'type' => 'integer',
                    'description' => 'Step value for scale fields (default: 1)'
                ]
            ]
        ],
        'sliderProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'slider_min_value', 'slider_max_value', 'slider_step_value'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['slider']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'slider_min_value' => [
                    'type' => 'integer',
                    'description' => 'Minimum value for slider fields (default: 0)'
                ],
                'slider_max_value' => [
                    'type' => 'integer',
                    'description' => 'Maximum value for slider fields (default: 50)'
                ],
                'slider_step_value' => [
                    'type' => 'integer',
                    'description' => 'Step value for slider fields (default: 1)'
                ]
            ]
        ],
        'filesProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'multiple', 'allowed_file_types', 'max_file_size', 'camera_upload'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['files']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'multiple' => [
                    'type' => 'boolean',
                    'description' => 'Allow more than one file (default: false).'
                ],
                'allowed_file_types' => [
                    'type' => ['string', 'null'],
                    'description' => 'Comma-separated list of accepted extensions without dots or spaces, ex: "pdf,jpg,png". Use null to accept any file type.'
                ],
                'max_file_size' => [
                    'type' => ['integer', 'null'],
                    'description' => 'Maximum size per file in megabytes. Use null for the workspace default. Never exceed 25.'
                ],
                'camera_upload' => [
                    'type' => 'boolean',
                    'description' => 'Offer taking a photo with the device camera (default: false). Use for receipts, IDs and damage reports.'
                ]
            ]
        ],
        'signatureProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'signature_stamp'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['signature']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                // The one setting of "חתימה וחותמת": the signer places their own
                // company stamp in this field and signs over it. Gated on
                // `file_upload` (`GeneratedFormCapabilities::FIELD_FLAG_FEATURES`).
                'signature_stamp' => [
                    'type' => 'string',
                    'enum' => ['off', 'optional', 'required'],
                    'description' => 'Whether the signer places their company stamp in this field and signs over it ("חתימה וחותמת"). "required" when the request asks for a stamp, a company stamp or "חתימה וחותמת"; "optional" when a stamp is welcome but not needed; otherwise "off" (default). The signer adds their own stamp, so never add an upload or image block for it.'
                ],
            ]
        ],
        'barcodeProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'decoders'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['barcode']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'decoders' => [
                    'type' => 'array',
                    // Constrained to the list the field editor offers
                    // (FieldOptions.vue `barcodeDecodersOptions`). It was a free
                    // string, so an invented symbology produced a scanner that
                    // silently matched nothing, and "QR reader" -- a block the
                    // picker lists in its own right -- depended on the model
                    // guessing `qr_reader` because nothing named it.
                    'items' => ['type' => 'string', 'enum' => self::BARCODE_DECODERS],
                    'description' => 'Symbologies the scanner accepts. Use ["qr_reader"] for a QR-code reader, which the picker lists as its own block type. Default for a general barcode field: ["qr_reader", "ean_reader", "ean_8_reader"].'
                ]
            ]
        ],
        'nfTextProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'content', 'align'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['nf-text']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'content' => [
                    'type' => 'string',
                    'description' => 'Rich-text content in Markdown or supported HTML. Supports headings, bold, italic, underline, strikethrough, links, lists, paragraphs, and tables. Markdown tables must include a header separator row and consistent columns. Existing HTML and field-mention spans must be preserved.'
                ],
                'align' => ['$ref' => '#/definitions/blockAlign']
            ]
        ],
        'nfPageBreakProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'next_btn_text', 'previous_btn_text'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['nf-page-break']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'next_btn_text' => [
                    'type' => 'string',
                    'description' => 'Text for the next button in page breaks (default: "Next")'
                ],
                'previous_btn_text' => [
                    'type' => 'string',
                    'description' => 'Text for the previous button in page breaks (default: "Previous")'
                ]
            ]
        ],
        'nfDividerProperty' => [
            'type' => 'object',
            'required' => ['core', 'type'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['nf-divider']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
            ]
        ],
        'nfImageProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'image_block', 'align'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['nf-image']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'image_block' => [
                    'type' => ['string', 'null'],
                    'description' => 'Public URL of the image to display. Use null unless the form description supplied a real URL - never invent one.'
                ],
                'align' => ['$ref' => '#/definitions/blockAlign']
            ]
        ],
        'nfVideoProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'video_block', 'align'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['nf-video']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'video_block' => [
                    'type' => ['string', 'null'],
                    'description' => 'Public YouTube or Vimeo URL to embed. Use null unless the form description supplied a real URL - never invent one.'
                ],
                'align' => ['$ref' => '#/definitions/blockAlign']
            ]
        ],
        'nfAudioProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'audio_block'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['nf-audio']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'audio_block' => [
                    'type' => ['string', 'null'],
                    'description' => 'Public URL of the audio file to play. Use null unless the form description supplied a real URL - never invent one.'
                ],
            ]
        ],
        'nfCodeProperty' => [
            'type' => 'object',
            'required' => ['core', 'type', 'content'],
            'additionalProperties' => false,
            'properties' => [
                'type' => ['type' => 'string', 'enum' => ['nf-code']],
                'core' => ['$ref' => '#/definitions/baseProperty'],
                'content' => [
                    'type' => 'string',
                    'description' => 'Raw HTML embed rendered as-is on the form.'
                ]
            ]
        ],
        'blockAlign' => [
            'type' => ['string', 'null'],
            'enum' => ['left', 'center', 'right', 'justify', null],
            'description' => 'Text alignment for the block. Use null to inherit the form direction (right for Hebrew).'
        ]
    ];

    /**
     * Field settings the chat editor can change that whole-form generation
     * does not author, keyed by definition.
     *
     * They are refinements of a field that already exists — remember a value
     * on the respondent's device, mask what is typed into a pattern, show times
     * on a 12-hour clock, limit which countries a phone number may come from —
     * and an owner asks for them about a form they are looking at.
     *
     * They are asked for with their own operation (`set_field_settings` in
     * `FormChatOperationSchemas`), not as keys of the block payload. Strict mode
     * makes every key required, so keys added to the payload are keys every add
     * and update of those types has to answer — and measured on "add a required
     * phone field", a phone payload carrying them sent the model into
     * deliberation it never came back from in more than half the turns, where
     * the same payload without them never did. Kept to one operation, they cost
     * nothing on the turns that are not about them.
     *
     * `allowed_countries` is not stored: it is the short way to say "only
     * Israeli numbers", which stored as `unavailable_countries` is the other 245
     * codes. The chat editor turns it into the stored list.
     */
    /** Country codes one answer may list for a phone field. */
    public const MAX_COUNTRY_CODES = 20;

    public const FIELD_SETTINGS = [
        'remember_on_device' => [
            'types' => ['text', 'email', 'phone_number', 'select'],
            'schema' => [
                'type' => ['boolean', 'null'],
                'description' => 'True lets each respondent save their own answer in their browser, so it is filled in (or, on a single-choice field, preselected) the next time they open this form — 90 days, at most 255 characters. Only for a visible, editable single-line text, email, phone or single-choice field; never for sensitive values. False stops it. Null leaves it.',
            ],
        ],
        'input_mask' => [
            'types' => ['text'],
            'schema' => [
                'type' => ['string', 'null'],
                'description' => 'A pattern the answer must match, typed into a masked box: 9 is a digit, a a letter, * a letter or digit, ? makes the rest optional; spaces, dashes, dots and parentheses are kept as typed. Israeli mobile "999-999-9999", landline "99-999-9999", ID number "999999999", postal code "9999999". Only on a single-line text field without hidden input. "" removes the mask. Null leaves it.',
            ],
        ],
        'time_format' => [
            'types' => ['date'],
            'schema' => [
                'type' => ['string', 'null'],
                'enum' => ['24', '12', null],
                'description' => 'How a date field that collects a time shows it: "24" is 13:00, "12" is 01:00 with אחה״צ. Null leaves it.',
            ],
        ],
        // Both bounded. "Israeli numbers only" is one code here and 245
        // stored, and a model left to write the stored form runs out of room
        // listing the world.
        'allowed_countries' => [
            'types' => ['phone_number'],
            'schema' => [
                'type' => ['array', 'null'],
                'maxItems' => self::MAX_COUNTRY_CODES,
                'items' => ['type' => 'string'],
                'description' => 'The only countries a phone field\'s country selector offers, as ISO 3166 codes: ["IL"] for "Israeli numbers only". [] offers every country again. Null leaves it.',
            ],
        ],
        'unavailable_countries' => [
            'types' => ['phone_number'],
            'schema' => [
                'type' => ['array', 'null'],
                'maxItems' => self::MAX_COUNTRY_CODES,
                'items' => ['type' => 'string'],
                'description' => 'Countries removed from a phone field\'s selector, as ISO 3166 codes, when the owner names a few to exclude ("not Iran"): the complete new list. Never used for "only" one country — that is allowed_countries. [] removes every exclusion. Null leaves it.',
            ],
        ],
    ];

    /**
     * The list of `$ref` keys the properties array accepts, in the order the
     * generator should consider them. Kept next to the definitions so the two
     * generation prompts can never advertise a type the schema rejects.
     */
    public const PROPERTY_REFS = [
        'textProperty',
        'richTextProperty',
        'dateProperty',
        'urlProperty',
        'phoneNumberProperty',
        'emailProperty',
        'checkboxProperty',
        'selectProperty',
        'multiSelectProperty',
        'matrixProperty',
        'repeaterProperty',
        'numberProperty',
        'computedProperty',
        'ratingProperty',
        'scaleProperty',
        'sliderProperty',
        'filesProperty',
        'signatureProperty',
        'barcodeProperty',
        'nfTextProperty',
        'nfPageBreakProperty',
        'nfDividerProperty',
        'nfImageProperty',
        'nfVideoProperty',
        'nfAudioProperty',
        'nfCodeProperty',
    ];

    /**
     * Build the `anyOf` list the `properties` array accepts, limited to the
     * field types the current presentation mode allows.
     */
    public static function propertyAnyOf(?array $allowedTypes = null): array
    {
        $refs = self::PROPERTY_REFS;

        if ($allowedTypes !== null) {
            $allowed = array_flip($allowedTypes);
            $refs = array_filter(
                $refs,
                fn (string $ref): bool => isset($allowed[self::typeForRef($ref)])
            );
        }

        return array_values(array_map(
            fn (string $ref): array => ['$ref' => '#/definitions/' . $ref],
            $refs
        ));
    }

    /**
     * The definitions actually reachable from the allowed field types.
     *
     * Emitting every definition regardless of what the `anyOf` list keeps was
     * harmless while no type was ever withheld. It stops being harmless the
     * moment one is: an unreferenced definition still describes the block, and
     * a model handed a full description of a paid block it is forbidden to use
     * writes it anyway. Pruning also stops the author paying tokens for
     * definitions their form can never contain.
     */
    public static function definitionsFor(?array $allowedTypes = null): array
    {
        if ($allowedTypes === null) {
            return self::FIELD_TYPE_DEFINITIONS;
        }

        $roots = array_map(
            fn (array $entry): string => substr((string) $entry['$ref'], strlen('#/definitions/')),
            self::propertyAnyOf($allowedTypes)
        );

        $keep = [];
        $queue = $roots;

        while ($queue !== []) {
            $name = array_shift($queue);

            if (isset($keep[$name]) || ! isset(self::FIELD_TYPE_DEFINITIONS[$name])) {
                continue;
            }

            $keep[$name] = true;

            foreach (self::referencedDefinitions(self::FIELD_TYPE_DEFINITIONS[$name]) as $child) {
                $queue[] = $child;
            }
        }

        return array_intersect_key(self::FIELD_TYPE_DEFINITIONS, $keep);
    }

    /**
     * The chat-only settings a block of `$type` can take.
     *
     * @return list<string>
     */
    public static function chatKeysFor(string $type): array
    {
        return array_keys(array_filter(
            self::FIELD_SETTINGS,
            static fn (array $setting): bool => in_array($type, $setting['types'], true),
        ));
    }

    /**
     * Every `#/definitions/...` name a node reaches, at any depth.
     *
     * @return list<string>
     */
    private static function referencedDefinitions(array $node): array
    {
        $found = [];

        foreach ($node as $key => $value) {
            if ($key === '$ref' && is_string($value) && str_starts_with($value, '#/definitions/')) {
                $found[] = substr($value, strlen('#/definitions/'));
            } elseif (is_array($value)) {
                $found = array_merge($found, self::referencedDefinitions($value));
            }
        }

        return $found;
    }

    /**
     * Resolve the block `type` value a definition emits, straight from the
     * definition's own enum so the two can never drift.
     */
    public static function typeForRef(string $ref): ?string
    {
        return self::FIELD_TYPE_DEFINITIONS[$ref]['properties']['type']['enum'][0] ?? null;
    }

    /**
     * One-line guidance per block type, shared by every generation prompt so a
     * capability documented in one prompt is never missing from the other.
     */
    private const TYPE_DESCRIPTIONS = [
        'text' => 'text: Text input (multi_lines for long answers, max_char_limit + show_char_limit to cap length, secret_input to mask sensitive values, generates_uuid / generates_auto_increment_id for reference numbers; auto_increment_prefix and auto_increment_min_digits format running numbers such as 2027-0001)',
        'rich_text' => 'rich_text: Rich text input with formatting toolbar',
        'date' => 'date: Date picker (with_time to include time, time_only for a time of day, date_range for a start/end range, prefill_today, disable_past_dates for future bookings, disable_future_dates for birth dates)',
        'url' => 'url: URL input with validation',
        'phone_number' => 'phone_number: Phone input with country selector (use_simple_text_input for a plain local-format field)',
        'email' => 'email: Email input with validation',
        'checkbox' => 'checkbox: Single yes/no checkbox (use_toggle_switch renders it as a toggle)',
        'select' => 'select: Single choice (without_dropdown for radio buttons, recommended under 5 options; allow_other adds an "other" row with a free-text box; allow_creation lets respondents add their own; shuffle_options randomises order)',
        'multi_select' => 'multi_select: Multiple choice (without_dropdown for checkboxes; min_selection / max_selection to require "choose N to M"; allow_other; allow_creation; shuffle_options)',
        'matrix' => 'matrix: Grid of rows scored against shared columns, ideal for rating several items on one scale',
        'repeater' => 'repeater: Repeatable group of questions the respondent adds as many times as they need — line items on one invoice, participants on one registration — so they fill the form once instead of once per item. Put the few questions that repeat in `repeater.fields`; everything asked once stays a normal field outside it. Children may only be text, number, select, date, email, phone_number, checkbox, url or computed: no uploads, signatures, payments or generated ids, because those cannot repeat safely. Computed children read sibling refs and scalar top-level refs; hidden computed children still save for reporting and cannot be required. Select children may enable allow_creation for response-local custom choices, never shared suggestions. Optional show_when uses version 1 and the existing condition tree with explicit item/form references; an inactive answer is not saved, and required applies only when active. No cross-item references, whole-list comparisons, option conditions or legacy child logic actions. Reach for it when the request says "several", "add another", "per item" or "a line for each".',
        'number' => 'number: Numeric input (min_value / max_value to bound the answer, is_rating for a numeric rating)',
        'computed' => 'computed: Read-only value calculated from other blocks. Put a formula in `formula` referencing other blocks by ref, e.g. "{quantity} * {unit_price}", "ROUND({subtotal} * 1.18, 2)" or "MONTH({invoice_date})". Supports + - * / unary minus and parentheses, and the functions ABS, CEIL, FLOOR, ROUND, MIN, MAX, MONTH, YEAR, DAY. There is no SUM, IF or CONCAT — add values with +. Use it for totals, subtotals, VAT, score sums and calendar date parts.',
        'rating' => 'rating: Star rating (rating_max_value sets the number of stars)',
        'scale' => 'scale: Numeric scale between two bounds (scale_min_value / scale_max_value / scale_step_value; 0-10 gives an NPS scale)',
        'slider' => 'slider: Draggable slider (slider_min_value / slider_max_value / slider_step_value)',
        'files' => 'files: File upload (multiple for several files, allowed_file_types as a comma-separated extension list, max_file_size in MB, camera_upload to allow taking a photo)',
        'signature' => 'signature: Signature pad for approvals and agreements (signature_stamp "required" or "optional" when the signer signs over their company stamp, "חתימה וחותמת")',
        'barcode' => 'barcode: Barcode / QR scanner. `decoders` selects the symbologies; a QR reader is this type with decoders ["qr_reader"].',
        'nf-text' => 'nf-text: Rich text content block, not an input (align controls alignment)',
        'nf-page-break' => 'nf-page-break: Page break splitting the form into steps (next_btn_text / previous_btn_text). Only when the author asks for steps/pages or the form is very long',
        'nf-divider' => 'nf-divider: Visual divider, not an input',
        'nf-image' => 'nf-image: Image block. You cannot upload an image, so only add it when the description supplies a URL.',
        'nf-video' => 'nf-video: Video embed (video_block holds a YouTube or Vimeo URL). Only use a URL supplied in the description.',
        'nf-audio' => 'nf-audio: Audio embed (audio_block holds the audio URL). Only use a URL supplied in the description.',
        'nf-code' => 'nf-code: Raw HTML embed block (content holds the markup)',
    ];

    /**
     * Render the mode-aware "available field types" list injected into prompts.
     */
    public static function describeTypes(array $types): string
    {
        return implode("\n", array_map(
            fn (string $type): string => '- ' . (self::TYPE_DESCRIPTIONS[$type] ?? $type),
            $types
        ));
    }

    public static function processFields(array $properties): array
    {
        $processedProperties = [];
        foreach ($properties as $property) {
            $newProperty = $property;
            // Add a unique ID to each property
            $newProperty['id'] = Str::uuid()->toString();

            // Flatten core properties if they exist
            if (isset($property['core']) && is_array($property['core'])) {
                foreach ($property['core'] as $coreKey => $coreValue) {
                    $newProperty[$coreKey] = $coreValue;
                }
                // Remove the core property after flattening
                unset($newProperty['core']);
            }
            $processedProperties[] = $newProperty;
        }

        return $processedProperties;
    }
}
