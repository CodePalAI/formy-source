<?php

namespace App\Service\Forms;

/**
 * The single source of truth for repeatable field groups ("רשימת פריטים").
 *
 * A repeater lets a respondent add several entries of the same small shape in
 * one submission - three budget lines on one invoice, four participants on one
 * registration - without the owner duplicating fields or the respondent
 * filling the form more than once.
 *
 * Everything about the group's shape is decided here, in one closed contract,
 * because six unrelated surfaces have to agree on it: the property validator,
 * the answer validator, the Vue input, the AI generator, the row projection
 * that fans a submission out into spreadsheet rows, and the export writer. A
 * limit that lives in only five of them is a limit that does not exist.
 *
 * The child allowlist is closed on purpose and closed at the *option* level,
 * not merely the type level. Repeating a file upload, a signature or a payment
 * would multiply irreversible side effects per entry; repeating a generated id
 * would mint colliding ids inside one submission. Child visibility has its own
 * explicitly scoped, versioned adapter; legacy top-level actions are not valid
 * inside an item.
 */
class RepeaterSchema
{
    /**
     * Property type name. Matches `blocks_types.json` on both sides.
     */
    public const TYPE = 'repeater';
    public const CONTRACT_VERSION = 2;
    public const FREE_CHOICE_MAX_LENGTH = 1000;

    /**
     * Child field types an owner may place inside a group.
     *
     * `radio` is deliberately absent: it is `select` with a different
     * presentation and the editor already normalises it, so allowing both
     * names would create two spellings of one thing across the projection.
     */
    public const ALLOWED_CHILD_TYPES = [
        'text',
        'number',
        'select',
        'date',
        'email',
        'phone_number',
        'checkbox',
        'url',
        'computed',
    ];

    /**
     * Child keys that survive into a saved group definition.
     *
     * New API definitions reject unsupported keys instead of silently saving
     * a setting the runtime cannot honor. The AI boundary uses this list to
     * sanitize speculative generated settings before offering a draft.
     */
    public const ALLOWED_CHILD_KEYS = [
        'id',
        'name',
        'type',
        'required',
        'placeholder',
        'help',
        'help_position',
        'width',
        'prefill',
        'hidden',
        // type-specific, each already validated by the shared property rules
        'max_char_limit',
        'min_value',
        'max_value',
        'with_time',
        'date_format',
        'use_toggle_switch',
        'select',
        'allow_creation',
        'show_when',
        'multi_lines',
        'disable_past_dates',
        'disable_future_dates',
        'time_only',
        'time_format',
        'decimal_places',
        'use_simple_text_input',
        'show_char_limit',
        'option_display_mode',
        'option_image_size',
        'formula',
        'mode',
        'from_field',
        'to_field',
        'date_field',
        'date_part',
        'output_format',
        'duration_style',
        'hide_zero_units',
        'negative_behavior',
        'negative_text',
        'empty_text',
        'display_template',
        'display_style',
    ];

    /**
     * Child keys that must be refused loudly.
     *
     * These are not "not supported yet". Each one is a capability whose
     * semantics are undefined inside a repeated entry, and each has a failure
     * mode that only shows up in production data: duplicate generated ids,
     * per-entry uploads with no place to live, scoring that no summary reads,
     * unscoped legacy logic, remote suggestions keyed to a field id
     * that now appears N times.
     */
    public const REJECTED_CHILD_KEYS = [
        'generates_uuid',
        'generates_auto_increment_id',
        'auto_increment_prefix',
        'auto_increment_min_digits',
        'secret_input',
        'remember_on_device',
        'option_scores_enabled',
        'logic',
        'suggest_past_answers',
        'date_range',
        'allow_other',
        'other_label',
        'other_placeholder',
        'without_dropdown',
        'min_selection',
        'max_selection',
        'multiple',
        'repeater',
        'max_file_size',
        'allowed_file_types',
    ];

    /**
     * Default cap on entries per group, overridable per field by the owner.
     */
    public const DEFAULT_MAX_ENTRIES = 20;

    /**
     * Hard platform ceiling for `max_entries`. An owner may lower the cap;
     * nobody may raise it past this. Bounds one submission's fan-out into
     * spreadsheet rows and export rows.
     */
    public const ENTRIES_CEILING = 100;

    /**
     * Maximum child fields in one group. Ten columns per entry is already a
     * wide spreadsheet; beyond that the group is really a second form.
     */
    public const MAX_CHILD_FIELDS = 10;
    public const ENTRY_INDEX_KEY = '__formy_entry_index';

    /**
     * Total repeated cells one submission may carry across *all* its groups
     * (entries x child fields, summed). The per-group caps alone still allow
     * a pathological form; this is the budget the projection is built to.
     */
    public const MAX_CELLS_PER_SUBMISSION = 1000;

    /**
     * Cumulative UTF-8 byte budget for one submission's grouped answers.
     * Entry and cell counts bound the shape; this bounds the size, so a group
     * of ten long-text children cannot turn one submission into a megabyte of
     * JSON that every downstream consumer then has to carry.
     */
    public const MAX_BYTES_PER_SUBMISSION = 1048576;

    public static function flag(mixed $value): bool
    {
        return in_array($value, [true, 1, '1'], true);
    }

    public static function usesScopedContract(array $property): bool
    {
        return (int) ($property['repeater']['version'] ?? 1) >= self::CONTRACT_VERSION
            || collect(self::childFields($property))->contains(fn ($child) =>
                isset($child['show_when']) || self::flag($child['allow_creation'] ?? false));
    }

    /**
     * Deployment switch. Off means the block is not offered anywhere.
     */
    public static function deploymentEnabled(): bool
    {
        return (bool) config('formy.repeatable_groups.enabled', true);
    }

    /**
     * Plan / account feature key that gates authoring.
     */
    public const FEATURE = 'repeatable_groups';

    /**
     * Normalise the group's configuration off a raw property array, applying
     * the platform bounds. Returns a shape every consumer can rely on without
     * re-deriving defaults, so the input, the projection and the export can
     * never disagree about how many entries are allowed.
     *
     * @return array{fields: array<int, array<string, mixed>>, min_entries: int, max_entries: int, add_label: ?string, entry_label: ?string, total_field: ?string, total_must_equal: ?string, total_label: ?string}
     */
    public static function config(array $property): array
    {
        $fields = $property['repeater']['fields'] ?? [];
        if (!is_array($fields)) {
            $fields = [];
        }
        $fields = array_values(array_filter($fields, 'is_array'));

        $max = $property['max_entries'] ?? self::DEFAULT_MAX_ENTRIES;
        $max = is_numeric($max) ? (int) $max : self::DEFAULT_MAX_ENTRIES;
        $max = max(1, min($max, self::ENTRIES_CEILING));

        $min = $property['min_entries'] ?? 1;
        $min = is_numeric($min) ? (int) $min : 1;
        $min = max(0, min($min, $max));

        return [
            'fields' => $fields,
            'min_entries' => $min,
            'max_entries' => $max,
            'add_label' => self::stringOrNull($property['add_label'] ?? null),
            'entry_label' => self::stringOrNull($property['entry_label'] ?? null),
            'total_field' => self::stringOrNull($property['total_field'] ?? null),
            'total_must_equal' => self::stringOrNull($property['total_must_equal'] ?? null),
            'total_label' => self::stringOrNull($property['total_label'] ?? null),
        ];
    }

    /**
     * Child fields of a group, in author order.
     *
     * @return array<int, array<string, mixed>>
     */
    public static function childFields(array $property): array
    {
        return self::config($property)['fields'];
    }

    /** Authoring advice, not a replacement for live required/minimum validation. */
    public static function definitionAvailability(array $property): array
    {
        $inputs = array_filter(self::childFields($property), fn ($field) => ($field['type'] ?? null) !== 'computed' && !self::flag($field['hidden'] ?? false));
        $actions = is_array($property['logic']['actions'] ?? null) ? $property['logic']['actions'] : [];
        $requiresInput = (self::flag($property['required'] ?? false) || in_array('require-answer', $actions, true))
            && (!self::flag($property['hidden'] ?? false) || in_array('show-block', $actions, true))
            && ($property['pdf_display_mode'] ?? null) !== 'pdf_only';
        $hasInput = $inputs !== [];
        $hasUnconditionalInput = array_filter($inputs, fn ($field) => !isset($field['show_when'])) !== [];
        $warning = null;
        if ($requiresInput && !$hasInput) {
            $warning = 'ברשימה שחייבים למלא צריך להיות לפחות שדה קלט אחד שיכול להיות גלוי. הוסיפו שאלה, בטלו הסתרה קבועה של שאלה קיימת, או בטלו את חובת המילוי של הרשימה.';
        } elseif ($requiresInput && !$hasUnconditionalInput) {
            $warning = 'כל שאלות הקלט ברשימה מוצגות לפי תנאי. ודאו שיש שאלה זמינה בכל מצב שבו הרשימה חובה, או הגדירו מתי הרשימה מוצגת או נדרשת. אפשר גם לבטל את חובת המילוי של הרשימה.';
        }
        return ['requires_input' => $requiresInput, 'has_input' => $hasInput, 'has_unconditional_input' => $hasUnconditionalInput, 'warning' => $warning];
    }

    public static function archivedChildIds(array $property): array
    {
        $active = array_column(self::childFields($property), 'id');
        $removed = $property['repeater']['removed_fields'] ?? [];
        if (!is_array($removed)) {
            return [];
        }
        return array_values(array_diff(array_filter(array_column(array_filter($removed, 'is_array'), 'id'), 'is_string'), $active));
    }

    /**
     * Archived values are historical records, not editable respondent inputs.
     * Match saved rows explicitly, rather than copying by their new position.
     */
    public static function restoreArchivedEntries(array $property, array $entries, array $originalEntries = []): array
    {
        $archivedKeys = array_flip(self::archivedChildIds($property));
        $used = [];
        foreach ($entries as $index => $entry) {
            if (!is_array($entry)) {
                continue;
            }
            $sourceIndex = $entry[self::ENTRY_INDEX_KEY] ?? null;
            unset($entry[self::ENTRY_INDEX_KEY]);
            $submittedArchive = array_intersect_key($entry, $archivedKeys);
            $entry = array_diff_key($entry, $archivedKeys);
            $original = null;

            if (is_int($sourceIndex) && !isset($used[$sourceIndex]) && is_array($originalEntries[$sourceIndex] ?? null)) {
                $original = $originalEntries[$sourceIndex];
            } elseif ($sourceIndex === null && $submittedArchive !== []) {
                // Older clients did not send row identities. Preserve only an
                // exact archived record that already belongs to this response.
                foreach ($originalEntries as $oldIndex => $oldEntry) {
                    if (!isset($used[$oldIndex]) && is_array($oldEntry)
                        && array_intersect_key($oldEntry, $archivedKeys) == $submittedArchive) {
                        $sourceIndex = $oldIndex;
                        $original = $oldEntry;
                        break;
                    }
                }
            }
            if ($original !== null) {
                $used[$sourceIndex] = true;
                $entry = array_replace($entry, array_intersect_key($original, $archivedKeys));
            }
            $entries[$index] = $entry;
        }
        return $entries;
    }

    /** Row identity and current or archived derived/hidden values do not make an answer. */
    public static function entryIsEmpty(array $entry, array $property): bool
    {
        $ignored = [self::ENTRY_INDEX_KEY => true];
        $activeById = array_column(self::childFields($property), null, 'id');
        foreach (RepeaterArchivist::allFields($property) as $child) {
            if (($child['type'] ?? null) === 'computed' || !empty($child['hidden'])) {
                $ignored[$child['id'] ?? ''] = true;
            }
        }
        foreach ($entry as $id => $value) {
            if (isset($ignored[$id]) || $value === null) {
                continue;
            }
            if ($value === false && (!isset($activeById[$id]) || ($activeById[$id]['type'] ?? null) === 'checkbox')) {
                continue;
            }
            if ($value === [] && !isset($activeById[$id])) {
                continue;
            }
            if (is_string($value) && trim($value) === '') {
                continue;
            }
            return false;
        }
        return true;
    }

    /**
     * Is this property a repeatable group?
     */
    public static function isRepeater(mixed $property): bool
    {
        return is_array($property) && ($property['type'] ?? null) === self::TYPE;
    }

    /**
     * Every repeater property in a form's definition, in author order.
     *
     * @param  iterable<mixed>  $properties
     * @return array<int, array<string, mixed>>
     */
    public static function repeatersIn(iterable $properties): array
    {
        $found = [];
        foreach ($properties as $property) {
            if (self::isRepeater($property)) {
                $found[] = $property;
            }
        }

        return $found;
    }

    /**
     * How many plan-countable fields a property contributes.
     *
     * A group counts as itself plus each configured child, so an owner cannot
     * sidestep a tier's field cap by nesting ten questions inside one block.
     * Entries a respondent adds at fill time never count - the price is for
     * what the owner designed, not for how much a respondent typed.
     */
    public static function planFieldCount(array $property): int
    {
        if (!self::isRepeater($property)) {
            return 1;
        }

        return 1 + count(self::childFields($property));
    }

    private static function stringOrNull(mixed $value): ?string
    {
        if (!is_string($value)) {
            return null;
        }
        $value = trim($value);

        return $value === '' ? null : $value;
    }
}
