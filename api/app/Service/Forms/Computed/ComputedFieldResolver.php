<?php

namespace App\Service\Forms\Computed;

use App\Models\Forms\Form;
use App\Open\MentionParser;
use App\Service\Forms\FormLogicConditionChecker;
use App\Service\Forms\FormLogicPropertyResolver;
use App\Service\Forms\RepeaterCell;
use App\Service\Forms\RepeaterConditions;
use App\Service\Forms\RepeaterSchema;
use App\Service\Forms\RepeaterSourceDefaults;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;

class ComputedFieldResolver
{
    private const REFERENCE_TOKEN_PATTERN = '/\{([a-zA-Z0-9_-]+)\}/';
    private const MENTION_FIELD_PATTERN = '/mention-field-id="([^"]+)"/';

    /** Maximum number of computed fields evaluated per form. */
    public const MAX_COMPUTED_FIELDS = 50;

    /** Maximum length of a single formula expression. */
    public const MAX_FORMULA_LENGTH = 1024;

    /** Maximum dependency-chain depth from any computed field. */
    public const MAX_DEPENDENCY_DEPTH = 16;

    /**
     * The two scales a `date` answer can be read on.
     *
     * `instant` is an absolute point in time (epoch seconds); `clock` is an
     * hours-only answer (`time_only`), which has no date and is therefore read
     * as seconds since midnight. Mirrors `REFERENCE_SCALE_*` in
     * `client/lib/forms/computed/timeDifference.js`.
     */
    private const SCALE_INSTANT = 'instant';
    private const SCALE_CLOCK = 'clock';

    public function __construct(private ArithmeticExpressionEvaluator $expressionEvaluator)
    {
    }

    public static function effectiveFormula(array $field): ?string
    {
        $formula = $field['formula'] ?? '';
        if (!is_string($formula)) {
            return null;
        }
        if (trim($formula) === '' && ComputedDisplay::isTimeDifferenceField($field)) {
            $from = $field['from_field'] ?? null;
            $to = $field['to_field'] ?? null;
            if (is_string($from) && is_string($to) && $from !== '' && $to !== '') {
                return '{' . $to . '} - {' . $from . '}';
            }
        }

        return $formula;
    }

    /**
     * Build a deterministic sha256 hash over the form's computed field
     * definitions. Used to pin a submission to the formula-version it was
     * evaluated against, so a re-driven queue job after an editor edit
     * cannot silently overwrite stored values with the new formula.
     *
     * Returns null when the form has no computed fields, so the snapshot
     * cost is paid only by forms that actually need it.
     */
    public static function formulaHash(Form $form): ?string
    {
        $definitions = $form->properties ?? [];
        foreach (RepeaterSchema::repeatersIn($definitions) as $group) {
            foreach (RepeaterSchema::childFields($group) as $child) {
                if (isset($child['id'])) {
                    $definitions[] = [...$child, 'id' => ($group['id'] ?? '') . '.' . $child['id']];
                }
            }
        }
        $pairs = collect($definitions)
            ->filter(fn ($property) => ($property['type'] ?? null) === 'computed' && isset($property['id']))
            ->map(fn ($property) => [
                'id' => (string) $property['id'],
                'formula' => (string) ($property['formula'] ?? ''),
            ])
            ->sortBy('id')
            ->values()
            ->all();

        if (empty($pairs)) {
            return null;
        }

        // Option scores are as much a part of the calculation as the formula
        // is: re-pricing "מסכים מאוד" from 4 to 5 changes every total the form
        // produces. Without them in the hash, an edit to the scoring table
        // would leave the snapshot claiming values it can no longer reproduce.
        $scores = collect($definitions)
            ->filter(fn ($property) => is_array($property)
                && isset($property['id'])
                && OptionScoreResolver::isScoredSelectField($property))
            ->map(fn ($property) => [
                'id' => (string) $property['id'],
                'scores' => OptionScoreResolver::scoresByLabel($property),
            ])
            ->sortBy('id')
            ->values()
            ->all();

        $conditions = collect($definitions)
            ->filter(fn ($property) => isset($property['id'], $property['show_when']))
            ->map(fn ($property) => ['id' => $property['id'], 'show_when' => $property['show_when']])
            ->sortBy('id')->values()->all();
        $hashInput = empty($scores) ? $pairs : ['formulas' => $pairs, 'scores' => $scores];
        if ($conditions !== []) {
            $hashInput = ['calculations' => $hashInput, 'conditions' => $conditions];
        }
        return hash('sha256', json_encode(
            $hashInput,
            JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
        ));
    }

    /**
     * Resolve all computed field values for the given submission data.
     *
     * @return array<string, float|null>
     */
    public function resolveForForm(Form $form, array $submissionData): array
    {
        // Phase 5 rollout: when the feature flag is off, return an empty
        // map so every consumer (request validation merge, queued job,
        // payment intent) treats the submission as if no computed field
        // existed. The block remains authorable so existing forms can
        // load and save, but no values are written and no integrity
        // snapshot is persisted. Flipping the flag is an instant cutover
        // — no migrations, no per-form opt-in.
        if (!(bool) config('formy.computed_fields', false)) {
            return [];
        }

        $submissionData = array_replace(
            $submissionData,
            RepeaterSourceDefaults::forProperties($form->properties ?? [], $submissionData),
        );
        return $this->resolveFields($form->properties ?? [], $submissionData, $form->id);
    }

    private function resolveFields(array $properties, array $submissionData, mixed $formId): array
    {
        $computedFields = collect($properties)
            ->filter(fn ($property) => ($property['type'] ?? null) === 'computed' && isset($property['id']))
            ->keyBy('id');

        if ($computedFields->isEmpty()) {
            return [];
        }

        if ($this->computedFieldCount($properties) > self::MAX_COMPUTED_FIELDS) {
            Log::warning('computed.eval.failed', [
                'reason' => 'cap_exceeded',
                'detail' => 'too_many_computed_fields',
                'count' => $computedFields->count(),
                'cap' => self::MAX_COMPUTED_FIELDS,
                'form_id' => $formId,
            ]);
            return [];
        }

        $allowedIds = array_column($properties, 'id');
        $values = array_intersect_key($submissionData, array_flip($allowedIds));
        foreach ($computedFields as $fieldId => $_property) {
            $values[$fieldId] = null;
        }
        foreach ($properties as $property) {
            if (!empty($property['hidden']) && ($property['type'] ?? null) !== 'computed'
                && !array_key_exists($property['id'] ?? '', $values)) {
                $values[$property['id']] = $property['prefill'] ?? null;
            }
        }
        $values = OptionScoreResolver::apply($properties, $values);
        $state = [];
        $resolvedValues = [];
        $scalesById = $this->referenceScalesById($properties);

        foreach ($computedFields as $fieldId => $_property) {
            $resolvedValues[$fieldId] = $this->evaluateField((string) $fieldId, $computedFields, $values, $state, 0, $formId, $scalesById);
        }

        return $resolvedValues;
    }

    /**
     * Keep the public top-level resolver's numeric map intact. Repeated answers
     * have their own merge boundary, but use precisely the same field evaluator.
     *
     * @return array<string, array>
     */
    public function resolveRepeaterValuesForForm(Form $form, array $answers, ?array $topLevelValues = null): array
    {
        $properties = $form->properties ?? [];
        $answers = array_replace($answers, RepeaterSourceDefaults::forProperties($properties, $answers));
        $topLevelValues ??= $this->resolveForForm($form, $answers);
        $topValues = array_replace($answers, $topLevelValues);
        // A disabled/capped top-level calculation must not become a trusted input.
        foreach ($properties as $field) {
            if (($field['type'] ?? null) === 'computed') {
                $topValues[$field['id']] = $topLevelValues[$field['id']] ?? null;
            }
        }
        $groups = RepeaterSchema::repeatersIn($properties);
        $rawRows = $rawBytes = 0;
        foreach ($groups as $group) {
            $entries = $answers[$group['id'] ?? ''] ?? null;
            if (is_array($entries)) {
                $rawRows += count($entries);
                $rawBytes += strlen(json_encode($entries, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
            }
            // Bound the work before any conditional pruning or calculations.
            if ($rawRows > RepeaterSchema::MAX_CELLS_PER_SUBMISSION || $rawBytes > RepeaterSchema::MAX_BYTES_PER_SUBMISSION) {
                throw ValidationException::withMessages([
                    $group['id'] => trans('validation.repeater.too_large', ['name' => $group['name'] ?? trans('validation.property.unnamed_field')]),
                ]);
            }
        }
        $enabled = (bool) config('formy.computed_fields', false)
            && $this->computedFieldCount($properties) <= self::MAX_COMPUTED_FIELDS;
        $resolved = [];
        $cellCount = 0;

        foreach ($groups as $group) {
            if ((int) ($group['repeater']['version'] ?? 1) > RepeaterSchema::CONTRACT_VERSION) {
                throw new \InvalidArgumentException('This item-list version requires a newer submission worker.');
            }
            $groupId = $group['id'] ?? null;
            $entries = $answers[$groupId] ?? null;
            if (!is_array($entries) || !array_is_list($entries)) {
                continue;
            }
            $context = $this->repeaterContext($group, $properties, $topValues, $enabled, $form->id);
            foreach ($entries as $index => $entry) {
                if (!is_array($entry) || array_is_list($entry)) {
                    continue;
                }
                $entries[$index] = $this->resolveRepeaterEntry($group, $entry, $context)['values'];
                if (!RepeaterSchema::entryIsEmpty($entries[$index], $group)) {
                    $cellCount += max(1, count($context['children']), count(array_diff_key($entries[$index], [RepeaterSchema::ENTRY_INDEX_KEY => true])));
                    if ($cellCount > RepeaterSchema::MAX_CELLS_PER_SUBMISSION) {
                        throw ValidationException::withMessages([
                            $groupId => trans('validation.repeater.too_large', ['name' => $group['name'] ?? trans('validation.property.unnamed_field')]),
                        ]);
                    }
                }
            }
            $resolved[$groupId] = $entries;
        }
        return $resolved;
    }

    public function resolveRepeaterEntryState(array $group, array $entry, array $properties = [], array $answers = []): array
    {
        if (!in_array($group['id'] ?? null, array_column($properties, 'id'), true)) {
            $properties[] = $group;
        }
        $answers = array_replace($answers, RepeaterSourceDefaults::forProperties($properties, $answers));
        $enabled = (bool) config('formy.computed_fields', false) && $this->computedFieldCount($properties) <= self::MAX_COMPUTED_FIELDS;
        $computed = $enabled ? $this->resolveFields($properties, $answers, null) : [];
        foreach ($properties as $field) {
            if (($field['type'] ?? null) === 'computed') {
                $answers[$field['id']] = $computed[$field['id']] ?? null;
            }
        }
        return $this->resolveRepeaterEntry($group, $entry, $this->repeaterContext($group, $properties, $answers, $enabled, null));
    }

    private function repeaterContext(array $group, array $properties, array $topValues, bool $enabled, mixed $formId): array
    {
        $children = RepeaterSchema::childFields($group);
        $scoped = collect($children)->contains(fn ($field) => isset($field['show_when']));
        $topProperties = array_values(array_filter($properties, fn ($field) => is_array($field) && RepeaterConditions::isSource($field)));
        $unavailable = [];
        $logicValues = $topValues;
        foreach ($topProperties as $field) {
            if ($field['type'] === 'computed') {
                continue;
            }
            $value = array_key_exists($field['id'], $topValues) ? $topValues[$field['id']] : (!empty($field['hidden']) ? ($field['prefill'] ?? null) : null);
            $logicValues[$field['id']] = $scoped
                ? RepeaterCell::conditionValue($field, $value)
                : ($field['type'] === 'select' ? RepeaterCell::selectValue($field, $value) : $value);
        }
        if ($scoped) {
            $computed = $enabled ? $this->resolveFields($properties, $logicValues, $formId) : [];
            foreach ($topProperties as $field) {
                if ($field['type'] === 'computed') {
                    $logicValues[$field['id']] = $computed[$field['id']] ?? null;
                }
            }
        }
        foreach ($topProperties as $field) {
            $id = $field['id'];
            if ($field['type'] === 'computed') {
                continue;
            }
            $value = $logicValues[$id] ?? null;
            if ($scoped) {
                $actions = is_array($field['logic']['actions'] ?? null) ? $field['logic']['actions'] : [];
                $conditionallyHidden = !empty($field['logic']['conditions'])
                    && array_intersect($actions, ['show-block', 'hide-block']) !== []
                    && FormLogicPropertyResolver::isHidden($field, $logicValues);
                $withheld = false;
                if ($field['type'] === 'select') {
                    foreach ($field['select']['options'] ?? [] as $option) {
                        if (((array_key_exists('name', $option) && $option['name'] === $value) || (array_key_exists('id', $option) && $option['id'] === $value))
                            && is_array($option['conditions'] ?? null) && FormLogicConditionChecker::hasCompleteConditions($option['conditions'])
                            && !FormLogicConditionChecker::conditionsMet($option['conditions'], $logicValues)) {
                            $withheld = true;
                        }
                    }
                }
                if ($conditionallyHidden || $withheld || !RepeaterCell::isUsable([...$field, 'allow_creation' => !empty($field['allow_creation']) || !empty($field['allow_other'])], $value)) {
                    $unavailable[RepeaterConditions::referenceKey(['id' => $id, 'scope' => 'form'])] = true;
                    $value = null;
                }
            }
            $topValues[$id] = $field['type'] === 'select' ? RepeaterCell::selectValue($field, $value) : $value;
        }
        if ($scoped) {
            $computed = $enabled ? $this->resolveFields($properties, $topValues, $formId) : [];
            foreach ($topProperties as $field) {
                if ($field['type'] === 'computed') {
                    $topValues[$field['id']] = $computed[$field['id']] ?? null;
                }
            }
            for ($pass = 0; $pass < count($topProperties); $pass++) {
                $changed = false;
                foreach ($topProperties as $field) {
                    if ($field['type'] !== 'computed') {
                        continue;
                    }
                    $key = RepeaterConditions::referenceKey(['id' => $field['id'], 'scope' => 'form']);
                    preg_match_all(self::REFERENCE_TOKEN_PATTERN, $field['formula'] ?? '', $matches);
                    foreach ($matches[1] as $id) {
                        if (!isset($unavailable[$key]) && isset($unavailable[RepeaterConditions::referenceKey(['id' => $id, 'scope' => 'form'])])) {
                            $unavailable[$key] = true;
                            $topValues[$field['id']] = null;
                            $changed = true;
                        }
                    }
                }
                if (!$changed) {
                    break;
                }
            }
        }
        $childIds = array_column($children, 'id');
        $scopeProperties = array_map(
            fn ($field) => $field['type'] === 'computed' ? [...$field, 'type' => 'number'] : $field,
            array_filter($topProperties, fn ($field) => !in_array($field['id'], $childIds, true)),
        );
        return [
            'children' => $children, 'top_values' => $topValues, 'unavailable' => $unavailable,
            'scope_properties' => array_merge($scopeProperties, $children),
            'plan' => RepeaterConditions::plan($group, $properties),
            'enabled' => $enabled, 'scoped' => $scoped, 'form_id' => $formId,
        ];
    }

    private function resolveRepeaterEntry(array $group, array $entry, array $context): array
    {
        $children = $context['children'];
        $childById = array_column($children, null, 'id');
        $input = array_fill_keys(array_column($children, 'id'), null);
        $values = $entry;
        $active = [];
        $unavailable = $context['unavailable'];
        $invalidIds = array_fill_keys($context['plan']['invalid_ids'], true);
        foreach ($context['plan']['order'] as $id) {
            $field = $childById[$id];
            $key = RepeaterConditions::referenceKey(['id' => $id, 'scope' => 'item', 'repeater_id' => $group['id']]);
            $shown = !isset($field['show_when']) || (!isset($invalidIds[$id]) && is_array($field['show_when'])
                && RepeaterConditions::conditionsMet($field['show_when'], $input, $context['top_values'], $unavailable));
            if (!$shown) {
                unset($values[$id]);
                $unavailable[$key] = true;
                continue;
            }
            $active[$id] = true;
            if ($field['type'] === 'computed') {
                $properties = array_map(fn ($candidate) => $candidate['type'] === 'computed' && $candidate['id'] !== $id
                    ? [...$candidate, 'type' => 'number'] : $candidate, $context['scope_properties']);
                preg_match_all(self::REFERENCE_TOKEN_PATTERN, $field['formula'] ?? '', $matches);
                $blocked = isset($invalidIds[$id]);
                foreach ($matches[1] as $ref) {
                    $refKey = RepeaterConditions::referenceKey(isset($childById[$ref])
                        ? ['id' => $ref, 'scope' => 'item', 'repeater_id' => $group['id']]
                        : ['id' => $ref, 'scope' => 'form']);
                    $blocked = $blocked || isset($unavailable[$refKey]);
                }
                $computed = $context['enabled'] && !$blocked
                    ? $this->resolveFields($properties, array_replace($context['top_values'], $input), $context['form_id'])
                    : [];
                $values[$id] = $input[$id] = $computed[$id] ?? null;
                if ($blocked) {
                    $unavailable[$key] = true;
                }
            } else {
                $raw = !empty($field['hidden']) ? ($field['prefill'] ?? null) : ($entry[$id] ?? null);
                $usable = !$context['scoped'] || RepeaterCell::isUsable($field, $raw);
                $value = $field['type'] === 'select' ? RepeaterCell::selectValue($field, $raw) : $raw;
                if (array_key_exists($id, $entry) || !empty($field['hidden'])) {
                    $values[$id] = $value;
                }
                $input[$id] = $usable
                    ? ($context['scoped'] ? RepeaterCell::conditionValue($field, $value) : $value)
                    : null;
                if (!$usable) {
                    $unavailable[$key] = true;
                }
            }
        }
        if (RepeaterSchema::entryIsEmpty($values, $group)) {
            foreach ($children as $field) {
                if ($field['type'] === 'computed' && isset($active[$field['id']])) {
                    $values[$field['id']] = null;
                }
            }
        }
        $activeIds = $visibleIds = $requiredIds = [];
        foreach ($children as $field) {
            if (!isset($active[$field['id']])) {
                continue;
            }
            $activeIds[] = $field['id'];
            if (empty($field['hidden'])) {
                $visibleIds[] = $field['id'];
                if ($field['type'] !== 'computed' && !empty($field['required'])) {
                    $requiredIds[] = $field['id'];
                }
            }
        }
        return ['values' => $values, 'active_ids' => $activeIds, 'visible_ids' => $visibleIds, 'required_ids' => $requiredIds];
    }

    private function computedFieldCount(array $properties): int
    {
        $count = 0;
        foreach ($properties as $field) {
            if (($field['type'] ?? null) === 'computed') {
                $count++;
            }
            if (RepeaterSchema::isRepeater($field)) {
                $count += count(array_filter(RepeaterSchema::childFields($field), fn ($child) => ($child['type'] ?? null) === 'computed'));
            }
        }
        return $count;
    }

    /**
     * Map every `date` property id to the scale its answers are read on, so a
     * `{ref}` is coerced according to what it references rather than by blind
     * numeric parsing. Ids absent from the map fall through to `toNumeric`.
     *
     * @return array<string, self::SCALE_*>
     */
    private function referenceScalesById(array $properties): array
    {
        $scales = [];

        foreach ($properties as $property) {
            if (!is_array($property) || !isset($property['id'])) {
                continue;
            }

            if (($property['type'] ?? null) !== 'date') {
                continue;
            }

            $scales[(string) $property['id']] = ($property['time_only'] ?? false)
                ? self::SCALE_CLOCK
                : self::SCALE_INSTANT;
        }

        return $scales;
    }

    private function evaluateField(string $fieldId, Collection $computedFields, array &$values, array &$state, int $depth, mixed $formId, array $scalesById = []): ?float
    {
        if ($depth > self::MAX_DEPENDENCY_DEPTH) {
            Log::warning('computed.eval.failed', [
                'reason' => 'cap_exceeded',
                'detail' => 'depth_exceeded',
                'field_id' => $fieldId,
                'cap' => self::MAX_DEPENDENCY_DEPTH,
                'form_id' => $formId,
            ]);
            $values[$fieldId] = null;
            $state[$fieldId] = 'done';
            return null;
        }

        $fieldState = $state[$fieldId] ?? null;
        if ($fieldState === 'done') {
            return $this->toNumeric($values[$fieldId] ?? null);
        }

        if ($fieldState === 'visiting') {
            Log::warning('computed.eval.failed', [
                'reason' => 'cycle',
                'field_id' => $fieldId,
                'form_id' => $formId,
            ]);
            return null;
        }

        $state[$fieldId] = 'visiting';

        $field = $computedFields->get($fieldId);
        $formula = is_array($field) ? self::effectiveFormula($field) : null;

        if (!is_string($formula) || trim($formula) === '') {
            Log::warning('computed.eval.failed', [
                'reason' => 'empty',
                'field_id' => $fieldId,
                'form_id' => $formId,
            ]);
            $values[$fieldId] = null;
            $state[$fieldId] = 'done';
            return null;
        }

        if (mb_strlen($formula) > self::MAX_FORMULA_LENGTH) {
            Log::warning('computed.eval.failed', [
                'reason' => 'cap_exceeded',
                'detail' => 'formula_length',
                'field_id' => $fieldId,
                'length' => mb_strlen($formula),
                'cap' => self::MAX_FORMULA_LENGTH,
                'form_id' => $formId,
            ]);
            $values[$fieldId] = null;
            $state[$fieldId] = 'done';
            return null;
        }

        $dependencies = self::extractDependencies($formula);
        foreach ($dependencies as $dependencyId) {
            if ($dependencyId === $fieldId) {
                Log::warning('computed.eval.failed', [
                    'reason' => 'self_reference',
                    'field_id' => $fieldId,
                    'form_id' => $formId,
                ]);
                $values[$fieldId] = null;
                $state[$fieldId] = 'done';
                return null;
            }

            if ($computedFields->has($dependencyId)) {
                $this->evaluateField($dependencyId, $computedFields, $values, $state, $depth + 1, $formId, $scalesById);
            }
        }

        $expression = $this->buildExpression($formula, $values, $scalesById);
        if ($expression === null) {
            Log::warning('computed.eval.failed', [
                'reason' => 'missing_ref_or_invalid',
                'field_id' => $fieldId,
                'form_id' => $formId,
            ]);
            $values[$fieldId] = null;
            $state[$fieldId] = 'done';
            return null;
        }

        $result = $this->expressionEvaluator->evaluate($expression);
        if ($result === null) {
            Log::warning('computed.eval.failed', [
                'reason' => 'invalid',
                'field_id' => $fieldId,
                'form_id' => $formId,
            ]);
        }

        // Normalising here rather than at render time keeps one number in play:
        // the value stored on the submission is the same one logic conditions,
        // payment amounts and dependent formulas read.
        $result = ComputedDisplay::applyOvernightWrap($result, $field);

        $values[$fieldId] = $result;
        $state[$fieldId] = 'done';

        return $result;
    }

    private function buildExpression(string $formula, array $values, array $scalesById = []): ?string
    {
        if (str_contains($formula, '<')) {
            // Preserve references while unwrapping legacy mention HTML so date
            // functions still receive the entered calendar rather than UTC.
            $mentionData = array_map(
                fn ($id) => ['id' => $id, 'value' => '{' . $id . '}'],
                self::extractDependencies($formula),
            );
            $formula = (new MentionParser($formula, $mentionData))->parseAsText();
        }
        $formula = DateParts::substituteReferences($formula, $values, $scalesById);
        if ($formula === null) {
            return null;
        }
        if (trim($formula) === '') {
            return null;
        }

        $usedScales = [];
        $hasMissingReference = false;
        $resolvedFormula = preg_replace_callback(
            self::REFERENCE_TOKEN_PATTERN,
            function (array $matches) use ($values, $scalesById, &$hasMissingReference, &$usedScales) {
                $fieldId = $matches[1];
                $scale = $scalesById[$fieldId] ?? null;

                if ($scale !== null) {
                    $usedScales[$scale] = true;
                }

                $numericValue = $this->coerceReference($values[$fieldId] ?? null, $scale);

                if ($numericValue === null) {
                    $hasMissingReference = true;
                    return '0';
                }

                return '(' . $this->numberToExpressionLiteral($numericValue) . ')';
            },
            $formula
        );

        // Seconds-since-midnight and epoch seconds are different scales, so
        // subtracting across them would store a confidently wrong duration of
        // roughly fifty years. Reachable without hand-editing — switching an
        // existing endpoint to "hours only" does it — so it fails closed.
        if (!is_string($resolvedFormula) || $hasMissingReference || count($usedScales) > 1) {
            return null;
        }

        $resolvedFormula = trim($resolvedFormula);
        return $resolvedFormula === '' ? null : $resolvedFormula;
    }

    /**
     * Coerce a referenced answer to a number according to the *scale of the
     * property it references*.
     *
     * A dated answer becomes epoch seconds, which is what makes
     * `{leaving} - {entrance}` a duration. Without this a value like
     * "2026-07-30T14:03:00+03:00" fell through to the generic numeric parser
     * and silently yielded 2026.
     */
    private function coerceReference(mixed $value, ?string $scale): ?float
    {
        if ($scale === self::SCALE_CLOCK) {
            return $this->clockToSeconds($value);
        }

        if ($scale === self::SCALE_INSTANT) {
            return $this->dateToEpochSeconds($value);
        }

        return $this->toNumeric($value);
    }

    /**
     * An hours-only (`time_only`) field stores a bare 24h `H:i`, so the only
     * honest reading is seconds since midnight. `strtotime('09:00')` — which is
     * what this used to fall through to — anchors it to *today*, making the
     * answer depend on when it is evaluated and putting two endpoints either
     * side of midnight a full day apart.
     *
     * Anything that is not a bare clock time yields null: an hours-only field
     * whose form holds older, dated answers reads as empty everywhere else too.
     */
    private function clockToSeconds(mixed $value): ?float
    {
        if (is_array($value)) {
            $value = $value[0] ?? null;
        }

        if (is_int($value) || is_float($value)) {
            return (float) $value;
        }

        if (!is_string($value)) {
            return null;
        }

        if (preg_match('/^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/', trim($value), $matches) !== 1) {
            return null;
        }

        $hours = (int) $matches[1];
        if ($hours > 23) {
            return null;
        }

        return (float) (($hours * 3600) + ((int) $matches[2] * 60) + (int) ($matches[3] ?? 0));
    }

    /**
     * Date inputs emit `yyyy-MM-dd'T'HH:mm:ssXXX`, an offset-qualified instant,
     * so two endpoints resolve to unambiguous absolute times and a DST
     * boundary between them cannot skew the difference.
     *
     * A date-range answer is an array; its start is used, matching the client.
     */
    private function dateToEpochSeconds(mixed $value): ?float
    {
        if (is_array($value)) {
            $value = $value[0] ?? ($value['start_date'] ?? null);
        }

        if (is_int($value) || is_float($value)) {
            return (float) $value;
        }

        if (!is_string($value)) {
            return null;
        }

        $trimmed = trim($value);
        if ($trimmed === '' || DateParts::fromAnswer($trimmed) === null) {
            return null;
        }

        // Form date controls emit ISO-shaped values. PHP's strtotime() also
        // accepts relative prose such as "tomorrow" and "next Monday", while
        // JavaScript's Date.parse() rejects it; accepting that prose here would
        // show an empty live result and persist a real number on submission.
        // Keep the permissive ISO parser for legacy date values, but reject
        // anything that could be interpreted relative to the server's clock.
        if (preg_match(
            '/^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/',
            $trimmed
        ) !== 1) {
            return null;
        }

        $timestamp = strtotime(preg_match('/(?:Z|[+-]\d{2}:?\d{2})$/', $trimmed) ? $trimmed : $trimmed . ' UTC');
        return $timestamp === false ? null : (float) $timestamp;
    }

    /**
     * The expression tokenizer accepts digits, `.` and operators only, so a
     * float must not reach it in exponential notation (`1.7856E+9`), which a
     * plain string cast produces for large epoch values.
     *
     * The six-decimal cut uses `sprintf` rather than `number_format` because
     * the two disagree, and only one of them matches the client. PHP's rounding
     * helpers apply a pre-rounding correction that treats `0.1234565` as the
     * decimal a human typed; `sprintf` rounds the double that is actually
     * stored, which is `0.12345649999999999680` and therefore rounds down.
     * JavaScript's `toFixed` does the latter, so `number_format` made the live
     * preview and the stored value differ in the sixth decimal. That is the
     * same trade `ArithmeticExpressionEvaluator::round()` already documents:
     * the editor and the export never disagreeing is worth more than matching
     * the decimal literal the respondent believes they entered.
     *
     * `sprintf` renders tiny negatives as `-0`, which JavaScript spells `0`, so
     * that one case is normalised to keep the two literals identical.
     */
    private function numberToExpressionLiteral(float $value): string
    {
        // Never cast before the range guard: PHP saturates an out-of-range float
        // during the cast and newer runtimes warn, even though this branch then
        // discovers it cannot use the integer representation.
        if (abs($value) < PHP_INT_MAX && $value == (int) $value) {
            return (string) (int) $value;
        }

        $formatted = rtrim(rtrim(sprintf('%.6f', $value), '0'), '.');

        return $formatted === '-0' ? '0' : $formatted;
    }

    /**
     * @return string[]
     */
    public static function extractDependencies(string $formula): array
    {
        $dependencies = [];

        if (preg_match_all(self::REFERENCE_TOKEN_PATTERN, $formula, $tokenMatches) > 0) {
            $dependencies = array_merge($dependencies, $tokenMatches[1]);
        }

        if (preg_match_all(self::MENTION_FIELD_PATTERN, $formula, $mentionMatches) > 0) {
            $dependencies = array_merge($dependencies, $mentionMatches[1]);
        }

        return array_values(array_unique(array_filter(array_map('strval', $dependencies), fn ($id) => $id !== '')));
    }

    private function toNumeric(mixed $value): ?float
    {
        if (is_int($value) || is_float($value)) {
            return (float) $value;
        }

        if (is_bool($value)) {
            return $value ? 1.0 : 0.0;
        }

        if (!is_string($value)) {
            return null;
        }

        $normalized = str_replace(',', '', trim($value));
        if ($normalized === '') {
            return null;
        }

        if (is_numeric($normalized)) {
            return (float) $normalized;
        }

        if (preg_match('/-?\d+(?:\.\d+)?/', $normalized, $matches) === 1) {
            return (float) $matches[0];
        }

        return null;
    }
}
