<?php

namespace App\Service\AI\FormChat;

final class FormChatResult
{
    public const CONTRACT_VERSION = 1;

    public const STATUSES = ['changed', 'partial', 'pending_confirmation', 'blocked', 'answer', 'plan', 'no_change', 'link_ready', 'rows_ready'];

    public const REASON_CODES = [
        'locked', 'unknown_action', 'unknown_ref', 'invalid_anchor', 'invalid_block', 'invalid_operation',
        'conflicting_operations', 'unsupported_type', 'invalid_setting', 'capability_unavailable',
        'setting_not_applied', 'invalid_formula', 'field_limit', 'protected_value',
        'conditional_logic_failed', 'conditional_logic_not_applied', 'invalid_logic',
        'intent_conflict', 'rename_too_long', 'invalid_form', 'unsupported_nested_edit', 'invalid_selection_limits',
        // Personal prefilled links (`FormChatPrefillLinks`).
        'link_form_not_saved', 'link_field_not_saved', 'link_unknown_field', 'link_no_values',
        'link_conflicting_values', 'link_too_long', 'link_too_many_recipients', 'link_unsupported_field',
        'link_invalid_value', 'link_invalid_option', 'link_ambiguous_option', 'link_card_number',
        'lock_conflicts_logic', 'recipient_value_not_default',
        // The chat-only field settings (`FormChatFieldSettings`).
        'remember_not_eligible', 'invalid_input_mask', 'field_setting_not_applicable',
        // A signing round the owner confirms (`FormChatSigningRound`).
        'signing_form_not_saved', 'signing_step_limit', 'signing_too_many_steps', 'signing_unknown_step',
        'signing_no_recipient', 'signing_invalid_email', 'unvouched_recipient', 'signing_unknown_field',
        'signing_field_not_saved', 'signing_field_not_email', 'signing_needs_actionable',
        'signing_document_unsupported', 'signing_round_parallel', 'signing_round_unchanged',
        // A connection from a pasted address (`FormChatConnections`).
        'integration_form_not_saved', 'integration_unvouched_url', 'integration_invalid_url',
        'integration_wrong_service', 'integration_exists',
        // Publishing, closing and the password (`FormChatLifecycle`).
        'lifecycle_unvouched_password', 'lifecycle_invalid_date', 'lifecycle_date_past', 'lifecycle_unchanged',
        // Running numbers (`FormChatNumbering`).
        'numbering_unknown_field', 'numbering_invalid_value', 'numbering_unchanged', 'numbering_requires_confirmation',
    ];

    public static function auditMetadata(mixed $value): ?array
    {
        if (is_string($value)) {
            $value = json_decode($value, true);
        }
        if (! is_array($value) || ($value['contract_version'] ?? null) !== self::CONTRACT_VERSION
            || ! in_array($value['status'] ?? null, self::STATUSES, true)) {
            return null;
        }

        $counts = [];
        foreach (['applied', 'no_change', 'rejected'] as $key) {
            $counts[$key] = is_int($value['counts'][$key] ?? null) ? max(0, min(1000, $value['counts'][$key])) : 0;
        }

        return [
            'contract_version' => self::CONTRACT_VERSION,
            'status' => $value['status'],
            'counts' => $counts,
            'reason_codes' => array_values(array_intersect(
                self::REASON_CODES,
                array_filter(is_array($value['reason_codes'] ?? null) ? $value['reason_codes'] : [], 'is_string'),
            )),
            'persistence' => 'not_observed',
        ];
    }

    public static function same(mixed $left, mixed $right): bool
    {
        return self::canonical($left) === self::canonical($right);
    }

    public static function changedKeys(array $before, array $after): array
    {
        return array_values(array_filter(
            array_unique(array_merge(array_keys($before), array_keys($after))),
            static fn (string $key): bool => ! self::same($before[$key] ?? null, $after[$key] ?? null),
        ));
    }

    /**
     * @param  bool  $delivered  the turn produced something for the owner to take away — a
     *         personal link — without that being a change to the form
     */
    public static function execution(array $outcomes, bool $changed, bool $pending, string $intent, array $limitations = [], bool $delivered = false, bool $rowsReady = false): array
    {
        $counts = ['applied' => 0, 'no_change' => 0, 'rejected' => 0];
        $reasons = [];
        foreach ($outcomes as $outcome) {
            $counts[$outcome['status']]++;
            if (isset($outcome['reason'])) {
                $reasons[] = $outcome['reason'];
            }
        }

        $incomplete = $counts['rejected'] > 0 || $limitations !== [];
        $status = match (true) {
            ! $changed && ! $pending && ! $delivered && ! $rowsReady && $counts['rejected'] === 0 && in_array($intent, ['answer', 'plan'], true) => $intent,
            ($changed || $pending || $delivered || $rowsReady) && $incomplete => 'partial',
            $changed => 'changed',
            $pending => 'pending_confirmation',
            $delivered => 'link_ready',
            $rowsReady => 'rows_ready',
            $incomplete => 'blocked',
            $intent === 'answer' => 'answer',
            $intent === 'plan' => 'plan',
            default => 'no_change',
        };

        return [
            'contract_version' => self::CONTRACT_VERSION,
            'status' => $status,
            'counts' => $counts,
            'reason_codes' => array_values(array_unique($reasons)),
            // A generation job cannot observe browser application or a form save.
            'persistence' => 'not_observed',
        ];
    }

    /**
     * @param  array<string, string>  $replace  parameters for the outcome line, e.g. the recipients a link turn prepared
     */
    public static function summary(array $execution, string $answer, string $intent, array $replace = []): string
    {
        if (in_array($execution['status'], ['answer', 'plan'], true)
            && in_array($intent, ['answer', 'plan'], true)) {
            return $answer;
        }

        return trans('messages.ai_form_chat.outcome_' . $execution['status'], $replace);
    }

    public static function failedExecution(array $execution): bool
    {
        return $execution['counts']['applied'] === 0 && array_intersect($execution['reason_codes'], [
            'unknown_action', 'unknown_ref', 'invalid_anchor', 'invalid_block', 'invalid_operation',
            'conflicting_operations', 'invalid_setting', 'setting_not_applied', 'invalid_formula',
            'conditional_logic_failed', 'conditional_logic_not_applied', 'invalid_logic',
            'intent_conflict', 'invalid_form', 'protected_value', 'invalid_selection_limits',
            'remember_not_eligible', 'invalid_input_mask', 'field_setting_not_applicable',
            'numbering_requires_confirmation',
        ]) !== [];
    }

    private static function canonical(mixed $value): mixed
    {
        if (! is_array($value)) {
            return $value;
        }
        if (! array_is_list($value)) {
            $value = array_filter($value, static fn (mixed $item): bool => $item !== null);
            ksort($value);
        }

        return array_map(self::canonical(...), $value);
    }
}
