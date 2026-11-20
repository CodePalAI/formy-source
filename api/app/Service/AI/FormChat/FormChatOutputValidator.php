<?php

namespace App\Service\AI\FormChat;

use App\Rules\FormPropertiesRule;
use App\Service\AI\Prompts\Form\FormBlueprintSanitizer;
use App\Service\Forms\Computed\ComputedFieldResolver;
use App\Service\Forms\Computed\FormulaValidator;
use App\Service\Forms\SelectFieldInput;
use Illuminate\Support\Facades\Validator;

final class FormChatOutputValidator
{
    /**
     * A draft can already contain unfinished fields. Do not prevent an owner
     * fixing it incrementally, but never introduce another validation error.
     *
     * @return array{valid: bool, preexisting_errors: bool}
     */
    public static function validate(array $before, array $after, array $params = []): array
    {
        $beforeErrors = self::errors($before, $params);
        $afterErrors = self::errors($after, $params);

        return [
            'valid' => array_diff($afterErrors, $beforeErrors) === []
                && self::logicReferenceBreaks($before, $after) === [],
            'preexisting_errors' => array_intersect($beforeErrors, $afterErrors) !== [],
        ];
    }

    /**
     * Validation errors introduced by this edit, with enough context for the
     * form editor save endpoint to point the author at the affected block.
     *
     * @return list<array{block_id:string,path:string,code:string|null,reference_id?:string,reference_name?:string,raw:string}>
     */
    public static function newErrorDetails(array $before, array $after, array $params = []): array
    {
        $beforeErrors = self::errors($before, $params);

        return array_values(array_filter(array_map(
            static fn (string $error): ?array => self::describeError($error, $before, $after),
            array_diff(self::errors($after, $params), $beforeErrors),
        )));
    }

    /**
     * Dependent blocks whose already-valid display logic would become invalid
     * because this edit deleted a referenced field or changed its type.
     *
     * @return list<array{block_id:string,path:string,code:string,reference_id:string,reference_name:string|null,raw:string}>
     */
    public static function logicReferenceBreaks(array $before, array $after): array
    {
        $beforeById = array_column($before, null, 'id');
        $afterById = array_column($after, null, 'id');
        $breaks = [];

        foreach ($after as $index => $block) {
            foreach (self::conditionReferences($block['logic']['conditions'] ?? []) as $reference) {
                $id = $reference['id'] ?? null;
                $type = $reference['type'] ?? null;
                // Only transitions from a valid existing source are relevant.
                // Legacy and virtual references are not reclassified as errors.
                if (! is_string($id) || ! isset($beforeById[$id]) || ($beforeById[$id]['type'] ?? null) !== $type) {
                    continue;
                }

                $afterType = $afterById[$id]['type'] ?? null;
                if (isset($afterById[$id]) && $afterType === $type) {
                    continue;
                }

                $blockId = self::blockId($block, $index);
                $code = isset($afterById[$id]) ? 'reference_type_changed' : 'reference_deleted';
                $key = $blockId . ':logic:' . $code . ':' . $id;
                $breaks[$key] = [
                    'block_id' => $blockId,
                    'path' => 'logic',
                    'code' => $code,
                    'reference_id' => $id,
                    'reference_name' => self::blockName($beforeById[$id] ?? null),
                    'raw' => $key,
                ];
            }
        }

        return array_values($breaks);
    }

    /**
     * The ids of the blocks carrying a validation error the change introduced.
     *
     * @return list<string>
     */
    public static function blocksWithNewErrors(array $before, array $after, array $params = []): array
    {
        $ids = [];
        foreach (array_diff(self::errors($after, $params), self::errors($before, $params)) as $error) {
            $id = strstr($error, ':', true);
            if (is_string($id) && $id !== '') {
                $ids[$id] = true;
            }
        }

        return array_map('strval', array_keys($ids));
    }

    public static function selectionErrors(array $block, array $params = []): array
    {
        if (($block['type'] ?? null) !== 'multi_select' || ! is_numeric($block['min_selection'] ?? null)) {
            return [];
        }

        $minimum = (float) $block['min_selection'];
        $maximum = is_numeric($block['max_selection'] ?? null) ? (float) $block['max_selection'] : null;
        $options = $block['multi_select']['options'] ?? [];
        $count = is_array($options) ? count(array_unique(array_filter(array_column($options, 'name'), 'is_string'))) : 0;
        $unlistedLimit = SelectFieldInput::unlistedAnswerLimit($block, $params['presentation_style'] ?? null);
        $available = $unlistedLimit === null ? null : $count + $unlistedLimit;
        $errors = [];
        if ($available !== null && $minimum > $available) {
            $errors[] = 'min_selection.available_options';
        }
        if ($maximum !== null && $maximum > 0 && $minimum > $maximum) {
            $errors[] = 'min_selection.max_selection';
        }

        return $errors;
    }

    private static function conditionReferences(mixed $node): array
    {
        if (! is_array($node)) {
            return [];
        }
        if (is_array($node['property_meta'] ?? null)) {
            return [$node['property_meta']];
        }

        $references = [];
        foreach ($node as $child) {
            $references = array_merge($references, self::conditionReferences($child));
        }

        return $references;
    }

    private static function errors(array $properties, array $params): array
    {
        $validator = Validator::make(['properties' => $properties], [
            'properties' => [new FormPropertiesRule()],
        ]);
        $validator->passes();
        $errors = [];
        foreach ($validator->errors()->keys() as $path) {
            if (preg_match('/^properties\.(\d+)\.(.+)$/', $path, $match)) {
                $id = $properties[(int) $match[1]]['id'] ?? $match[1];
                $errors[] = $id . ':' . $match[2];
            }
        }
        $byId = array_column($properties, null, 'id');
        foreach ($properties as $index => $block) {
            foreach (self::selectionErrors($block, $params) as $error) {
                $errors[] = ($block['id'] ?? $index) . ':' . $error;
            }
            foreach (FormBlueprintSanitizer::exclusiveFlagConflicts($block) as $flags) {
                $errors[] = ($block['id'] ?? $index) . ':exclusive_flags:' . $flags;
            }
            foreach (self::conditionReferences($block['logic']['conditions'] ?? []) as $reference) {
                $referenceId = is_string($reference['id'] ?? null) ? $reference['id'] : '';
                $target = $byId[$referenceId] ?? null;
                if ($target === null || ($target['type'] ?? null) !== ($reference['type'] ?? null)) {
                    $errors[] = ($block['id'] ?? $index) . ':logic:unknown_reference:' . $referenceId;
                }
            }
            $destination = $block['logic']['skipTo'] ?? null;
            if (in_array('skip-to-page', $block['logic']['actions'] ?? [], true)
                && (!is_string($destination) || !isset($byId[$destination]) || $byId[$destination]['type'] !== 'nf-page-break')) {
                $errors[] = ($block['id'] ?? $index) . ':logic:unknown_page';
            }
        }

        $ids = array_column($properties, 'id');
        $computed = array_column(array_filter(
            $properties,
            static fn (array $block): bool => ($block['type'] ?? null) === 'computed',
        ), null, 'id');
        if (count($computed) > ComputedFieldResolver::MAX_COMPUTED_FIELDS) {
            $errors[] = 'computed:field_limit';
        }
        $dependencies = [];
        $formulaValidator = new FormulaValidator();
        foreach ($computed as $block) {
            $formula = ComputedFieldResolver::effectiveFormula($block);
            if ($formula === null || trim($formula) === '') {
                continue;
            }
            $references = ComputedFieldResolver::extractDependencies($formula);
            foreach (array_diff($references, $ids) as $missing) {
                $errors[] = $block['id'] . ':computed:unknown_reference:' . $missing;
            }
            if (($block['mode'] ?? 'number') === 'number') {
                $result = $formulaValidator->validate($formula, $ids, $block['id']);
                if (!$result['valid']) {
                    $errors[] = $block['id'] . ':formula:' . $result['error'];
                }
            }
            $dependencies[$block['id']] = array_values(array_intersect($references, array_keys($computed)));
        }

        $depths = [];
        while ($dependencies !== []) {
            $ready = array_filter(
                $dependencies,
                static fn (array $refs): bool =>
                array_intersect($refs, array_keys($dependencies)) === [],
            );
            if ($ready === []) {
                foreach (array_keys($dependencies) as $id) {
                    $errors[] = $id . ':formula:cyclic_dependency';
                }
                break;
            }
            foreach ($ready as $id => $refs) {
                $depths[$id] = $refs === [] ? 0
                    : 1 + max(array_map(static fn (string $ref): int => $depths[$ref] ?? 0, $refs));
                if ($depths[$id] > ComputedFieldResolver::MAX_DEPENDENCY_DEPTH) {
                    $errors[] = $id . ':formula:dependency_limit';
                }
                unset($dependencies[$id]);
            }
        }

        return array_values(array_unique($errors));
    }

    /**
     * @return array{block_id:string,path:string,code:string|null,reference_id?:string,reference_name?:string,raw:string}|null
     */
    private static function describeError(string $error, array $before, array $after): ?array
    {
        $parts = explode(':', $error);
        $blockId = array_shift($parts);
        if (! is_string($blockId) || $blockId === '') {
            return null;
        }

        $path = array_shift($parts);
        if (! is_string($path) || $path === '') {
            return null;
        }

        $code = array_shift($parts);
        $referenceId = array_shift($parts);
        $beforeById = array_column($before, null, 'id');
        $afterById = array_column($after, null, 'id');
        $reference = is_string($referenceId) && $referenceId !== ''
            ? ($afterById[$referenceId] ?? $beforeById[$referenceId] ?? null)
            : null;

        $detail = [
            'block_id' => $blockId,
            'path' => $path,
            'code' => is_string($code) && $code !== '' ? $code : null,
            'raw' => $error,
        ];

        if (is_string($referenceId) && $referenceId !== '') {
            $detail['reference_id'] = $referenceId;
            $detail['reference_name'] = self::blockName($reference);
        }

        return $detail;
    }

    private static function blockId(mixed $block, int|string $fallback): string
    {
        return is_array($block) && is_scalar($block['id'] ?? null)
            ? (string) $block['id']
            : (string) $fallback;
    }

    private static function blockName(mixed $block): ?string
    {
        if (! is_array($block) || ! is_scalar($block['name'] ?? null)) {
            return null;
        }

        $name = trim((string) $block['name']);

        return $name === '' ? null : $name;
    }
}
