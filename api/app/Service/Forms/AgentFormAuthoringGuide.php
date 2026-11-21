<?php

namespace App\Service\Forms;

final class AgentFormAuthoringGuide
{
    private const RULES = [
        'context' => [
            'Infer the form purpose, audience, and tone from the request. Make conservative assumptions and produce a useful first draft instead of blocking on non-essential questions.',
            'Keep short forms short. Ask only for information that serves the stated purpose and do not duplicate questions.',
        ],
        'copy' => [
            'Write every respondent-facing string in natural modern Hebrew. Keep proper names, brand names, acronyms, URLs, and email examples in their native form where appropriate.',
            'Unless the form is intentionally trivial, begin with a concise nf-text heading and one supporting sentence that explains the form purpose.',
            'Use clear human-facing labels. Prefer short noun labels for identity fields and direct, unbiased questions for surveys; never expose raw identifiers or snake_case.',
            'Use placeholders only for a useful example or expected format. Never use a placeholder instead of a visible label or merely repeat the label.',
            'Use help text only for constraints, unfamiliar information, formatting guidance, or why the information is requested.',
        ],
        'fields' => [
            'Choose the most specific supported field type. Use text with multi_lines true for messages, comments, descriptions, and other long answers.',
            'For automatic receipt, order or ticket numbers, use a text field with generates_auto_increment_id and, when requested, auto_increment_prefix and auto_increment_min_digits. Existing issued numbers never change.',
            'Mark only essential fields as required. For choice fields, provide clear, non-overlapping options and use visible choices for small option sets when appropriate.',
            'A date field collects a day, not just a month. For a reporting month use a select with all 12 calendar months, unless the owner explicitly restricts the allowed months; month names given as examples are not a restriction. Add a year field when the reporting period needs one.',
            'Help, labels, placeholders and prefilled examples do not enforce validation or change a control. Never claim a constraint is enforced by changing its instructions. Native dates support past/future restrictions, not month-only or first-day-of-month validation.',
            'An explicit request for a dropdown takes precedence over small-option styling: set without_dropdown false and use_focused_selector false. Preserve an existing choice control style unless asked to change it.',
            'Choice edits must remain answerable: the minimum selection cannot exceed the available choices or the maximum. Preserve existing limits unless changing them is part of the request; explain a conflict instead of silently relaxing a requirement.',
            'Collect actual repeated data, not choices labelled "item 1", "item 2" or "vacation day 1". Use an available repeater with real child fields; when it is unavailable, clearly explain the limitation and use a multiline list of dates or details rather than pretending one date field collects several dates.',
        ],
        'layout' => [
            'In classic mode, pair at most two related short fields on a row, keep long answers full width, and organise sections under nf-text headings on one scrolling page. Add page breaks only when the author asks for steps or pages, or the form is very long with clearly separate sections.',
            'In focused mode, keep one concise question or explanation per step and follow the focused presentation constraints from the field catalog.',
            'Use clean neutral style defaults when no brand direction is supplied. Do not invent brand colors, logos, or decorative media.',
        ],
        'completion' => [
            'Use a contextual Hebrew submit label such as "שליחת פנייה", "בקשת הצעת מחיר", or "הרשמה לרשימת המתנה" instead of a generic submit label.',
            'Write a specific Hebrew completion message that confirms what happened and, when known, what comes next.',
        ],
        'integrity' => [
            'Keep language, terminology, tone, capitalization of native names, and option style consistent throughout the form.',
            'Do not invent legal consent, marketing opt-ins, sensitive questions, response times, eligibility claims, or business commitments.',
        ],
    ];

    /**
     * @return array{objective: string, rules: array<string, list<string>>}
     */
    public static function reference(): array
    {
        return [
            'objective' => 'Create a polished Hebrew respondent-facing form, not merely the smallest valid schema.',
            'rules' => self::RULES,
        ];
    }

    public static function completeFormPrompt(): string
    {
        return self::promptForGroups(array_keys(self::RULES));
    }

    public static function fieldsPrompt(): string
    {
        return self::promptForGroups(['context', 'copy', 'fields', 'layout', 'integrity']);
    }

    public static function fieldBehaviorPrompt(): string
    {
        return self::promptForGroups(['fields']);
    }

    /**
     * @param  list<string>  $groups
     */
    private static function promptForGroups(array $groups): string
    {
        $lines = collect($groups)
            ->flatMap(fn (string $group): array => self::RULES[$group])
            ->map(fn (string $rule): string => '- ' . $rule)
            ->implode("\n");

        return "Form authoring quality baseline:\n{$lines}";
    }
}
