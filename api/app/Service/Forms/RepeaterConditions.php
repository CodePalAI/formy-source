<?php

namespace App\Service\Forms;

use App\Service\Forms\Computed\ComputedFieldResolver;

/**
 * A scoped adapter for the existing condition tree, not a second condition engine.
 * Bare formula ids retain their legacy sibling-first resolution.
 */
class RepeaterConditions
{
    public const VERSION = 1;
    public const MAX_BYTES = 65536;
    private const SCALAR_TYPES = ['text', 'number', 'select', 'date', 'email', 'phone_number', 'checkbox', 'url', 'computed', 'rating', 'scale', 'slider'];
    private const NUMERIC_TYPES = ['number', 'computed', 'rating', 'scale', 'slider'];
    private const TEXT_TYPES = ['text', 'select', 'email', 'phone_number', 'url'];

    public static function isSource(array $field): bool
    {
        return is_string($field['id'] ?? null) && $field['id'] !== '' && in_array($field['type'] ?? null, self::SCALAR_TYPES, true)
            && !RepeaterSchema::flag($field['date_range'] ?? false)
            && !RepeaterSchema::flag($field['multiple'] ?? false)
            && !RepeaterSchema::flag($field['file_upload'] ?? false);
    }

    public static function referenceKey(array $reference): ?string
    {
        if (!is_string($reference['id'] ?? null) || $reference['id'] === '') {
            return null;
        }
        return match ($reference['scope'] ?? null) {
            'form' => 'form:' . rawurlencode($reference['id']),
            'item' => is_string($reference['repeater_id'] ?? null) && $reference['repeater_id'] !== ''
                ? 'item:' . rawurlencode($reference['repeater_id']) . ':' . rawurlencode($reference['id'])
                : null,
            default => null,
        };
    }

    /** Public authoring/move seam: paths are relative to the repeater property. */
    public static function validateDefinition(array $group, array $properties): array
    {
        return self::plan($group, $properties)['errors'];
    }

    public static function operators(array $field): array
    {
        $type = ($field['type'] ?? null) === 'computed' ? 'number' : ($field['type'] ?? '');
        $comparators = FormLogicConditionChecker::conditionMapping()[$type]['comparators'] ?? [];
        return array_keys(array_filter(
            $comparators,
            fn ($definition, $operator) =>
            empty($definition['custom_validation_only']) && ($definition['format']['type'] ?? null) !== 'regex'
            && (!RepeaterSchema::flag($field['time_only'] ?? false)
                || in_array($operator, ['equals', 'before', 'after', 'on_or_before', 'on_or_after', 'is_empty', 'is_not_empty'], true)),
            ARRAY_FILTER_USE_BOTH
        ));
    }

    private static function resolveReference(mixed $reference, array $group, array $properties): ?array
    {
        if (!is_array($reference) || !is_string($reference['id'] ?? null)
            || array_diff(array_keys($reference), ['id', 'type', 'scope', 'repeater_id', 'result_type']) !== []) {
            return null;
        }
        $fields = match (true) {
            ($reference['scope'] ?? null) === 'item' && ($reference['repeater_id'] ?? null) === ($group['id'] ?? null) => RepeaterSchema::childFields($group),
            ($reference['scope'] ?? null) === 'form' && ($reference['repeater_id'] ?? null) === null => $properties,
            default => [],
        };
        foreach ($fields as $field) {
            if (is_array($field) && ($field['id'] ?? null) === $reference['id']) {
                return self::isSource($field) && ($field['type'] ?? null) === ($reference['type'] ?? null)
                    && !self::usesSubmissionGeneratedValue($field, $group, $properties, $reference['scope'])
                    && (!array_key_exists('result_type', $reference) || ($field['type'] === 'computed' && $reference['result_type'] === 'number')) ? $field : null;
            }
        }
        return null;
    }

    private static function needsValue(array $field, string $operator): bool
    {
        $type = $field['type'] === 'computed' ? 'number' : $field['type'];
        $definition = FormLogicConditionChecker::conditionMapping()[$type]['comparators'][$operator] ?? [];
        return $definition !== [] && !in_array($definition['format']['type'] ?? null, ['empty', 'enum'], true);
    }

    private static function expectedCategory(array $field, string $operator): string
    {
        if (str_starts_with($operator, 'content_length_') || str_contains($operator, '_x_days')
            || in_array($field['type'], self::NUMERIC_TYPES, true)) {
            return 'number';
        }
        return in_array($field['type'], self::TEXT_TYPES, true) ? 'text' : $field['type'];
    }

    private static function compatibleReference(array $source, array $target, string $operator): bool
    {
        return match (self::expectedCategory($source, $operator)) {
            'number' => in_array($target['type'], self::NUMERIC_TYPES, true),
            'text' => in_array($target['type'], self::TEXT_TYPES, true),
            'date' => $target['type'] === 'date'
                && RepeaterSchema::flag($source['time_only'] ?? false) === RepeaterSchema::flag($target['time_only'] ?? false),
            default => $source['type'] === $target['type'],
        };
    }

    private static function validLiteral(array $field, string $operator, mixed $value): bool
    {
        if (is_array($value) || is_object($value)
            || (is_string($value) && (mb_strlen($value) > 1000 || str_contains($value, 'mention-field-id')))) {
            return false;
        }
        if (!self::needsValue($field, $operator)) {
            return true;
        }
        if (!is_scalar($value) || (is_string($value) && (mb_strlen($value) > 1000 || str_contains($value, 'mention-field-id')))) {
            return false;
        }
        if (self::expectedCategory($field, $operator) === 'number') {
            return is_numeric($value) && is_finite((float) $value);
        }
        return $field['type'] === 'select' || is_string($value);
    }

    private static function formulaReferences(array $field): array
    {
        $formula = is_string($field['formula'] ?? null) ? $field['formula'] : '';
        preg_match_all('/\{([a-zA-Z0-9_-]+)\}|mention-field-id="([^"]+)"/', $formula, $matches, PREG_SET_ORDER);
        $refs = array_map(fn ($match) => $match[1] !== '' ? $match[1] : $match[2], $matches);
        if (trim($formula) === '' && ($field['mode'] ?? null) === 'time_difference') {
            $refs = array_merge($refs, array_filter([$field['from_field'] ?? null, $field['to_field'] ?? null], 'is_string'));
        }
        return array_values(array_unique($refs));
    }

    private static function usesSubmissionGeneratedValue(?array $field, array $group, array $properties, string $scope, array $seen = [], array &$memo = []): bool
    {
        if (($field['type'] ?? null) === 'text') {
            return RepeaterSchema::flag($field['generates_uuid'] ?? false)
                || RepeaterSchema::flag($field['generates_auto_increment_id'] ?? false);
        }
        if (($field['type'] ?? null) !== 'computed') {
            return false;
        }
        $key = $scope . ':' . $field['id'];
        if (array_key_exists($key, $memo)) {
            return $memo[$key];
        }
        if (in_array($key, $seen, true) || count($seen) > ComputedFieldResolver::MAX_DEPENDENCY_DEPTH) {
            return false;
        }
        $siblings = $scope === 'item' ? array_column(RepeaterSchema::childFields($group), null, 'id') : [];
        $root = array_column($properties, null, 'id');
        foreach (self::formulaReferences($field) as $id) {
            if (self::usesSubmissionGeneratedValue(
                $siblings[$id] ?? $root[$id] ?? null,
                $group,
                $properties,
                isset($siblings[$id]) ? 'item' : 'form',
                [...$seen, $key],
                $memo,
            )) {
                return $memo[$key] = true;
            }
        }
        return $memo[$key] = false;
    }

    /**
     * Resolve a bounded graph containing both show-when and calculation edges.
     * Root formula nodes are separate even when a child has the same id.
     */
    public static function plan(array $group, array $properties): array
    {
        $children = array_filter(RepeaterSchema::childFields($group), fn ($field) => is_string($field['id'] ?? null) && $field['id'] !== '');
        $childById = array_column($children, null, 'id');
        $topById = array_column(array_filter($properties, fn ($field) => is_array($field) && self::isSource($field)), null, 'id');
        $nodes = $errors = $invalid = [];
        $childKey = fn ($id) => self::referenceKey(['id' => $id, 'scope' => 'item', 'repeater_id' => $group['id'] ?? '']);
        $rootKey = fn ($id) => self::referenceKey(['id' => $id, 'scope' => 'form']);
        $addError = function (array $field, int $index, string $reason, string $path = 'show_when') use (&$errors, &$invalid, $childKey): void {
            $invalid[$childKey($field['id'] ?? '')] = true;
            $name = is_string($field['name'] ?? null) && trim($field['name']) !== '' ? $field['name'] : 'שדה בפריט';
            $errors["repeater.fields.{$index}.{$path}"] = "בשדה \"{$name}\": {$reason}";
        };
        $addRoot = function (string $id, int $depth = 0) use (&$addRoot, &$nodes, &$invalid, $rootKey, $topById): string {
            $key = $rootKey($id);
            if (array_key_exists($key, $nodes)) {
                return $key;
            }
            $field = $topById[$id] ?? null;
            $nodes[$key] = [];
            if ($field === null || $depth > ComputedFieldResolver::MAX_DEPENDENCY_DEPTH) {
                $invalid[$key] = true;
            } elseif (($field['type'] ?? null) === 'computed') {
                $nodes[$key] = array_map(fn ($ref) => $addRoot($ref, $depth + 1), self::formulaReferences($field));
            }
            return $key;
        };

        foreach ($children as $index => $field) {
            if (!is_string($field['id'] ?? null) || $field['id'] === '') {
                continue;
            }
            $edges = [];
            if (($field['type'] ?? null) === 'computed') {
                foreach (self::formulaReferences($field) as $id) {
                    if (isset($childById[$id])) {
                        $edges[] = $childKey($id);
                    } elseif (isset($topById[$id])) {
                        $edges[] = $addRoot($id);
                    } else {
                        $addError($field, $index, 'הנוסחה מפנה לשדה שאינו זמין. בחרו שדה קיים מהפריט הנוכחי או שדה בעל ערך יחיד מהטופס, או הסירו את ההפניה.', 'formula');
                    }
                }
            }
            $showWhen = $field['show_when'] ?? null;
            if ($showWhen !== null) {
                if (!is_array($showWhen) || ($showWhen['version'] ?? null) !== self::VERSION
                    || array_diff(array_keys($showWhen), ['version', 'conditions']) !== []) {
                    $addError($field, $index, 'גרסת התנאי אינה נתמכת. טענו מחדש את העורך לפני שמירת השינויים.');
                } elseif (RepeaterSchema::flag($field['hidden'] ?? false)) {
                    $addError($field, $index, 'כדי להסתיר את השדה באופן קבוע, הסירו קודם את תנאי ההצגה. כדי להשתמש בתנאי, בטלו את ההסתרה הקבועה.');
                } elseif (strlen(json_encode($showWhen, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)) > self::MAX_BYTES) {
                    $addError($field, $index, 'התנאי גדול מדי. צמצמו את מספר הכללים או קצרו את ערכי ההשוואה לפני השמירה.');
                } else {
                    $count = 0;
                    $inspect = function ($node, int $depth = 0) use (&$inspect, &$count, &$edges, $field, $index, $group, $properties, $addError, $addRoot, $childKey): void {
                        if (++$count > FormLogicConditionChecker::MAX_CONDITION_COUNT || $depth > FormLogicConditionChecker::MAX_CONDITION_DEPTH) {
                            $addError($field, $index, 'צמצמו את התנאי: עד 100 כללים, ועד 10 קבוצות זו בתוך זו.');
                            return;
                        }
                        if (!is_array($node)) {
                            $addError($field, $index, 'התנאי אינו שלם. בחרו שדה, סוג השוואה וערך להשוואה אם הוא נדרש.');
                            return;
                        }
                        if (array_key_exists('operatorIdentifier', $node)) {
                            if (array_diff(array_keys($node), ['operatorIdentifier', 'children']) !== []
                                || !in_array($node['operatorIdentifier'], ['and', 'or'], true)
                                || !is_array($node['children'] ?? null) || !array_is_list($node['children']) || $node['children'] === []) {
                                $addError($field, $index, 'בחרו אם כל התנאים צריכים להתקיים או שרק אחד מספיק, והוסיפו לפחות תנאי אחד.');
                                return;
                            }
                            foreach ($node['children'] as $child) {
                                $inspect($child, $depth + 1);
                                if ($count > FormLogicConditionChecker::MAX_CONDITION_COUNT) {
                                    break;
                                }
                            }
                            return;
                        }
                        $condition = $node['value'] ?? null;
                        if (array_diff(array_keys($node), ['identifier', 'value']) !== [] || !is_array($condition)
                            || array_diff(array_keys($condition), ['property_meta', 'operator', 'value']) !== []) {
                            $addError($field, $index, 'התנאי אינו שלם. בחרו שדה, סוג השוואה וערך להשוואה אם הוא נדרש.');
                            return;
                        }
                        $reference = is_array($condition) ? ($condition['property_meta'] ?? null) : null;
                        $source = self::resolveReference($reference, $group, $properties);
                        if ($source === null || (array_key_exists('identifier', $node) && $node['identifier'] !== $reference['id'])) {
                            $addError($field, $index, 'בחרו שדה קיים בעל ערך יחיד מהפריט הנוכחי או מהטופס. אי אפשר להשוות לרשימת פריטים שלמה או לשדה מרשימה אחרת.');
                            return;
                        }
                        $operator = $condition['operator'] ?? null;
                        $valueReference = is_array($condition['value'] ?? null) ? ($condition['value']['field_ref'] ?? null) : null;
                        $references = [$reference];
                        if (!is_string($operator) || !in_array($operator, self::operators($source), true)) {
                            $addError($field, $index, 'בחרו סוג השוואה שמתאים לסוג השדה שבחרתם.');
                        } elseif ($valueReference !== null) {
                            $target = self::resolveReference($valueReference, $group, $properties);
                            if ($target === null || !self::needsValue($source, $operator)
                                || !self::compatibleReference($source, $target, $operator) || count($condition['value']) !== 1) {
                                $addError($field, $index, 'בחרו שדה אחד להשוואה מאותו סוג ערך, מהפריט הנוכחי או מהטופס. בשדות תאריך ושעה יש לבחור שדות תואמים.');
                            }
                            if (is_array($valueReference)) {
                                $references[] = $valueReference;
                            }
                        } elseif (!self::validLiteral($source, $operator, $condition['value'] ?? null)) {
                            $addError($field, $index, 'הזינו ערך יחיד שמתאים לסוג השדה, עד 1,000 תווים. להשוואה לשדה אחר, בחרו שדה אחד בלבד.');
                        }
                        foreach ($references as $ref) {
                            if (!is_string($ref['id'] ?? null) || $ref['id'] === '') {
                                continue;
                            }
                            $edges[] = ($ref['scope'] ?? null) === 'item' ? $childKey($ref['id']) : $addRoot($ref['id']);
                        }
                    };
                    $inspect($showWhen['conditions'] ?? null);
                }
            }
            $nodes[$childKey($field['id'])] = $edges;
        }
        $state = $order = [];
        $visit = function ($key, array $stack = []) use (&$visit, &$state, &$order, &$invalid, $nodes): void {
            if (($state[$key] ?? null) === 'visiting' || count($stack) > ComputedFieldResolver::MAX_DEPENDENCY_DEPTH) {
                foreach ([...$stack, $key] as $id) {
                    $invalid[$id] = true;
                }
                return;
            }
            if (($state[$key] ?? null) === 'done') {
                return;
            }
            $state[$key] = 'visiting';
            foreach ($nodes[$key] ?? [] as $dependency) {
                $visit($dependency, [...$stack, $key]);
                if (isset($invalid[$dependency])) {
                    $invalid[$key] = true;
                }
            }
            $state[$key] = 'done';
            $order[] = $key;
        };
        $idsByKey = [];
        foreach ($children as $index => $field) {
            $key = $childKey($field['id'] ?? '');
            $idsByKey[$key] = $field['id'] ?? '';
            $visit($key);
            if (isset($invalid[$key]) && !isset($errors["repeater.fields.{$index}.show_when"]) && !isset($errors["repeater.fields.{$index}.formula"])) {
                $addError($field, $index, 'הסירו הפניות לשדה עצמו או תלות מעגלית. בדקו שכל השדות שבהם התנאי או החישוב תלויים קיימים, וששרשרת התלויות אינה ארוכה מ-16 שדות.', isset($field['show_when']) ? 'show_when' : 'formula');
            }
        }
        return [
            'order' => array_values(array_map(fn ($key) => $idsByKey[$key], array_filter($order, fn ($key) => isset($idsByKey[$key])))),
            'invalid_ids' => array_values(array_map(fn ($key) => $idsByKey[$key], array_filter(array_keys($invalid), fn ($key) => isset($idsByKey[$key])))),
            'errors' => $errors,
        ];
    }

    public static function conditionsMet(array $showWhen, array $itemValues, array $rootValues, array $unavailable = []): bool
    {
        if (($showWhen['version'] ?? null) !== self::VERSION) {
            return false;
        }
        $data = ['__unavailable' => false];
        $map = function ($node, int $depth = 0) use (&$map, &$data, $itemValues, $rootValues, $unavailable): array {
            $missing = ['identifier' => '__unavailable', 'value' => ['property_meta' => ['id' => '__unavailable', 'type' => 'checkbox'], 'operator' => 'is_checked']];
            if (!is_array($node) || $depth > FormLogicConditionChecker::MAX_CONDITION_DEPTH) {
                return $missing;
            }
            if (isset($node['operatorIdentifier'])) {
                return [...$node, 'children' => array_map(fn ($child) => $map($child, $depth + 1), is_array($node['children'] ?? null) ? $node['children'] : [])];
            }
            $condition = $node['value'] ?? [];
            $reference = $condition['property_meta'] ?? [];
            $key = is_array($reference) ? self::referenceKey($reference) : null;
            $comparison = is_array($condition['value'] ?? null) ? ($condition['value']['field_ref'] ?? null) : null;
            $comparisonKey = is_array($comparison) ? self::referenceKey($comparison) : null;
            if ($key === null || isset($unavailable[$key]) || ($comparison !== null && ($comparisonKey === null || isset($unavailable[$comparisonKey])))) {
                return $missing;
            }
            $rawValue = (($reference['scope'] ?? null) === 'item' ? $itemValues : $rootValues)[$reference['id']] ?? null;
            $data[$key] = in_array($condition['operator'] ?? null, ['is_empty', 'is_not_empty'], true)
                ? (RepeaterCell::isBlank($rawValue) ? null : true)
                : (($reference['type'] ?? null) === 'checkbox' ? RepeaterSchema::flag($rawValue) : $rawValue);
            $condition['property_meta']['id'] = $key;
            if (($reference['type'] ?? null) === 'computed') {
                $condition['property_meta']['result_type'] = 'number';
            }
            if ($comparison !== null) {
                $condition['value'] = ($comparison['scope'] === 'item' ? $itemValues : $rootValues)[$comparison['id']] ?? null;
            }
            return [...$node, 'value' => $condition];
        };
        try {
            $tree = $map($showWhen['conditions'] ?? null);
            return FormLogicConditionChecker::conditionsMet($tree, $data);
        } catch (\Throwable) {
            return false;
        }
    }
}
