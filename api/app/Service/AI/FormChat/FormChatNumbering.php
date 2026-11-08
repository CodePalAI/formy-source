<?php

namespace App\Service\AI\FormChat;

use App\Models\Forms\Form;
use App\Service\AI\Prompts\Form\FormChatOperationSchemas;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;
use App\Service\Forms\AutoNumber\AutoNumberFormat;
use App\Service\Forms\AutoNumber\FormAutoNumbering;

final class FormChatNumbering
{
    public const ACTION = FormChatOperationSchemas::ACTION_SET_NUMBERING;

    public const UNKNOWN_FIELD = 'numbering_unknown_field';
    public const INVALID_VALUE = 'numbering_invalid_value';
    public const UNCHANGED = 'numbering_unchanged';

    public const REASONS = [self::UNKNOWN_FIELD, self::INVALID_VALUE, self::UNCHANGED];

    /**
     * @param array<string, string> $idByRef
     * @return array{proposals: list<array<string, mixed>>, outcomes: list<array<string, mixed>>}
     */
    public static function propose(mixed $formOperations, array $params, array $properties, array $idByRef, ?Form $savedForm): array
    {
        $result = ['proposals' => [], 'outcomes' => []];
        if (! is_array($formOperations)) {
            return $result;
        }

        $first = null;
        foreach (array_values($formOperations) as $index => $operation) {
            if (! is_array($operation) || ($operation['action'] ?? null) !== self::ACTION) {
                continue;
            }
            if ($first !== null) {
                $result['outcomes'][] = self::outcome($index, 'rejected', 'conflicting_operations');

                continue;
            }
            $first = $index;
            $built = self::build($operation, $params, $properties, $idByRef, $savedForm);
            if (isset($built['reason'])) {
                $result['outcomes'][] = self::outcome($index, $built['status'] ?? 'rejected', $built['reason'], $built['value'] ?? null);

                continue;
            }
            $result['proposals'][] = $built['proposal'];
        }

        return $result;
    }

    /** @return array{proposal: array<string, mixed>}|array{reason: string, status?: string, value?: ?string} */
    private static function build(array $operation, array $params, array $properties, array $idByRef, ?Form $savedForm): array
    {
        if (! GeneratedFormCapabilities::fromParams($params)->allowsFeature('generated_ids')) {
            return ['reason' => 'capability_unavailable'];
        }

        $next = $operation['next'] ?? null;
        if ($next !== null && ! AutoNumberFormat::isValidNumber($next)) {
            return ['reason' => self::INVALID_VALUE, 'value' => is_scalar($next) ? (string) $next : null];
        }

        $byId = array_column($properties, null, 'id');
        $fields = [];
        $overrides = [];
        foreach (is_array($operation['fields'] ?? null) ? $operation['fields'] : [] as $field) {
            if (! is_array($field)) {
                return ['reason' => self::INVALID_VALUE];
            }
            $ref = FormChatEditor::normalizeRef($field['ref'] ?? null);
            $id = $ref !== null ? ($idByRef[$ref] ?? null) : null;
            $block = is_string($id) ? ($byId[$id] ?? null) : null;
            if (! is_array($block) || ($block['type'] ?? null) !== 'text' || ($block['generates_auto_increment_id'] ?? false) !== true) {
                return ['reason' => self::UNKNOWN_FIELD, 'value' => is_string($field['ref'] ?? null) ? $field['ref'] : null];
            }
            if (! AutoNumberFormat::isValidPrefix($field['prefix'] ?? null)
                || ! AutoNumberFormat::isValidMinDigits($field['min_digits'] ?? null)) {
                return ['reason' => self::INVALID_VALUE];
            }
            $prefix = AutoNumberFormat::normalizePrefix($field['prefix'] ?? null);
            $digits = AutoNumberFormat::normalizeMinDigits($field['min_digits'] ?? null);
            $fields[] = [
                'ref' => $ref,
                'id' => $id,
                'name' => $block['name'] ?? '',
                'prefix' => $prefix,
                'min_digits' => $digits,
                'next_value' => AutoNumberFormat::format($prefix, $digits, $next ?? 1),
            ];
            $overrides[$id] = ['prefix' => $prefix, 'min_digits' => $digits];
        }

        if ($fields === [] && $next === null) {
            return ['reason' => self::UNCHANGED, 'status' => 'no_change'];
        }

        $proposal = [
            'action' => self::ACTION,
            'next' => $next,
            'fields' => $fields,
            'saved' => $savedForm !== null,
            'preview' => null,
        ];

        if ($savedForm !== null) {
            try {
                $preview = app(FormAutoNumbering::class)->preview($savedForm, $next, $overrides);
            } catch (\Throwable) {
                return ['reason' => self::UNKNOWN_FIELD];
            }
            $valuesById = array_column($preview['fields'] ?? [], 'value', 'id');
            foreach ($proposal['fields'] as &$field) {
                $field['next_value'] = $valuesById[$field['id']] ?? $field['next_value'];
            }
            unset($field);
            $proposal['preview'] = $preview;
        }

        return ['proposal' => $proposal];
    }

    private static function outcome(int $index, string $status, ?string $reason = null, ?string $value = null): array
    {
        return array_filter([
            'operation_index' => $index,
            'action' => self::ACTION,
            'status' => $status,
            'reason' => $reason,
            'value' => $value,
            'changed_keys' => [],
        ], static fn ($value): bool => $value !== null);
    }
}
