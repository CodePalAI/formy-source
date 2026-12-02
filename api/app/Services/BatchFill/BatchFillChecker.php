<?php

namespace App\Services\BatchFill;

use App\Models\BatchFill\BatchFillList;
use App\Models\Forms\Form;
use App\Service\Forms\Submissions\SubmissionAnswerMode;
use App\Service\Forms\Submissions\SubmissionAnswerValidator;
use Illuminate\Validation\ValidationException;

/**
 * The dry run: every row a run would create, judged by the form's own rules
 * before anything is written, and everything the run would set off.
 *
 * Each row goes through SubmissionAnswerValidator with a respondent's reading
 * of the answers, the same call the pipeline makes, so a row that passes here
 * fails at creation only if something changed in between. One rule the
 * validator cannot see from here is checked as well: "not already in a
 * response" (`does_not_exist_in_submissions`) is satisfied by every row on its
 * own, and would then fail for the second of two rows with the same value.
 */
final class BatchFillChecker
{
    /**
     * @param  array<string, mixed>  $input  {shared_values, rows: [{key, overrides}], options: {messages}}
     * @return array<string, mixed>
     */
    public function check(Form $form, BatchFillList $list, array $input): array
    {
        $composer = new BatchFillComposer($form, $list);
        $shared = $composer->shared($input['shared_values'] ?? []);
        $rows = $composer->rows($input['rows'] ?? null, $shared['values']);
        $fields = $composer->fields();

        $results = [];
        $errorCount = 0;
        foreach ($rows as $row) {
            $errors = [];
            foreach ($row['errors'] as $id => $reason) {
                $errors[$id] = [trans('messages.batch_fill.cell.' . $reason)];
            }
            foreach ($this->validate($form, $row['answers']) as $id => $messages) {
                // A value the list holds but the form cannot read is reported
                // once, in the owner's words for it, not twice.
                if (!isset($errors[$id])) {
                    $errors[$id] = $messages;
                }
            }
            $results[$row['key']] = $errors;
        }

        foreach ($this->duplicates($form, $rows) as $key => $fieldIds) {
            foreach ($fieldIds as $id) {
                $results[$key][$id] ??= [];
                $results[$key][$id][] = trans('messages.batch_fill.duplicate_in_run');
            }
        }

        $payload = [];
        foreach ($rows as $row) {
            $errors = $results[$row['key']] ?? [];
            if ($errors !== []) {
                $errorCount++;
            }
            $payload[] = ['key' => $row['key'], 'errors' => (object) $errors];
        }

        $sharedErrors = [];
        foreach ($shared['errors'] as $id => $reason) {
            $sharedErrors[$id] = trans('messages.batch_fill.cell.' . $reason);
        }

        $eligibility = app(BatchFillEligibility::class);
        $capacity = $eligibility->capacity($form);
        $switches = self::switches($input['options'] ?? []);

        return [
            'ok' => $errorCount === 0 && $sharedErrors === [] && ($capacity['remaining'] === null || $capacity['remaining'] >= count($rows)),
            'rows_with_errors' => $errorCount,
            'shared_errors' => (object) $sharedErrors,
            'rows' => $payload,
            'summary' => array_merge([
                'count' => count($rows),
                'capacity' => $capacity,
                'numbers' => BatchFillNumbering::expected($form, count($rows)),
                'totals' => (object) $this->totals($fields, $rows),
                'defaults' => self::defaults($form),
            ], (new BatchFillConsequences($form))->describe($rows, $switches)),
        ];
    }

    /**
     * The form's own reading of one row: field id => messages.
     *
     * @param  array<string, mixed>  $answers
     * @return array<string, list<string>>
     */
    public function validate(Form $form, array $answers): array
    {
        try {
            (new SubmissionAnswerValidator(
                $form,
                $answers,
                [],
                SubmissionAnswerMode::Complete,
                null,
                ownerEdit: false,
                stampsApply: false,
            ))->validate();
        } catch (ValidationException $exception) {
            $errors = [];
            foreach ($exception->errors() as $attribute => $messages) {
                $id = explode('.', (string) $attribute)[0];
                $errors[$id] = array_values(array_unique(array_merge($errors[$id] ?? [], $messages)));
            }

            return $errors;
        }

        return [];
    }

    /**
     * Which outgoing messages the owner left switched on, defaulting to what
     * the form does with every response.
     *
     * @param  mixed  $options
     * @return array<string, bool>
     */
    public static function switches(mixed $options): array
    {
        $messages = is_array($options) && is_array($options['messages'] ?? null) ? $options['messages'] : [];
        $switches = [];
        foreach (BatchFillMessageKinds::ALL as $kind) {
            $switches[$kind] = array_key_exists($kind, $messages) ? (bool) $messages[$kind] : true;
        }

        return $switches;
    }

    /**
     * What the form would do by itself: every kind of message it is set up to
     * send goes out unless the owner switches it off for this run.
     *
     * @return array<string, bool>
     */
    public static function defaults(Form $form): array
    {
        return array_fill_keys(BatchFillMessageKinds::ALL, true);
    }

    /**
     * Rows whose value for a "not already in a response" field repeats one
     * earlier in the run. The earlier row passes; the later one would fail at
     * creation, so it is flagged now.
     *
     * @param  list<array{key: string, answers: array<string, mixed>}>  $rows
     * @return array<string, list<string>>  row key => field ids
     */
    private function duplicates(Form $form, array $rows): array
    {
        $unique = $this->uniqueFieldIds($form);
        if ($unique === []) {
            return [];
        }

        $seen = [];
        $flagged = [];
        foreach ($rows as $row) {
            foreach ($unique as $id) {
                $value = $row['answers'][$id] ?? null;
                if (!is_scalar($value) || trim((string) $value) === '') {
                    continue;
                }
                $normalized = mb_strtolower(trim((string) $value));
                if (isset($seen[$id][$normalized])) {
                    $flagged[$row['key']][] = $id;

                    continue;
                }
                $seen[$id][$normalized] = true;
            }
        }

        return $flagged;
    }

    /**
     * Fields the form requires to be new, through a custom validation that
     * uses "not already in a response" where it cannot be bypassed by
     * another branch: as the whole rule, or inside an "and".
     *
     * @return list<string>
     */
    private function uniqueFieldIds(Form $form): array
    {
        $ids = [];
        foreach (BatchFillFields::topLevel($form) as $field) {
            $tree = $field['validation']['error_conditions']['conditions'] ?? null;
            if (is_array($tree)) {
                $this->collectUnique($tree, $ids, 0);
            }
        }

        return array_values(array_unique($ids));
    }

    /**
     * @param  array<string, mixed>  $node
     * @param  list<string>  $ids
     */
    private function collectUnique(array $node, array &$ids, int $depth): void
    {
        if ($depth > 20) {
            return;
        }
        if (isset($node['operatorIdentifier'])) {
            if ($node['operatorIdentifier'] !== 'and' && count((array) ($node['children'] ?? [])) > 1) {
                return;
            }
            foreach ((array) ($node['children'] ?? []) as $child) {
                if (is_array($child)) {
                    $this->collectUnique($child, $ids, $depth + 1);
                }
            }

            return;
        }
        if (($node['value']['operator'] ?? null) === 'does_not_exist_in_submissions'
            && is_string($node['value']['property_meta']['id'] ?? null)) {
            $ids[] = $node['value']['property_meta']['id'];
        }
    }

    /**
     * Totals of the numeric fields over the rows, for the confirmation.
     *
     * @param  array<string, array<string, mixed>>  $fields
     * @param  list<array{answers: array<string, mixed>}>  $rows
     * @return array<string, int|float>
     */
    private function totals(array $fields, array $rows): array
    {
        $totals = [];
        foreach ($fields as $id => $field) {
            if (($field['type'] ?? null) !== 'number') {
                continue;
            }
            $sum = 0;
            $any = false;
            foreach ($rows as $row) {
                $value = $row['answers'][$id] ?? null;
                if (is_int($value) || is_float($value)) {
                    $sum += $value;
                    $any = true;
                }
            }
            if ($any) {
                $totals[$id] = $sum;
            }
        }

        return $totals;
    }
}
