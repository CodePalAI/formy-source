<?php

namespace App\Services\BatchFill;

use App\Models\BatchFill\BatchFillList;
use App\Models\Forms\Form;
use Illuminate\Validation\ValidationException;

/**
 * The answers one run will submit for each row: the row's saved values for
 * the list's columns, the values shared by every row for the other fields,
 * and whatever the owner changed for one row in this run only.
 *
 * Composed on the server from the saved list, never accepted whole from the
 * client. The client names rows by key and sends only shared values and
 * one-off changes, so a run can only ever write the fields batch fill writes,
 * for rows that are on the owner's list.
 */
final class BatchFillComposer
{
    /** @var array<string, array<string, mixed>> */
    private array $fields;

    /** @var list<string> */
    private array $columns;

    public function __construct(private readonly Form $form, private readonly BatchFillList $list)
    {
        $this->fields = BatchFillFields::writable($form);
        $this->columns = array_values(array_filter(
            $list->columnIds(),
            fn (string $id): bool => isset($this->fields[$id]),
        ));
    }

    /**
     * The shared values, read as answers. A field that is one of the list's
     * columns is not shared: its value comes from each row.
     *
     * @param  mixed  $raw
     * @return array{values: array<string, mixed>, errors: array<string, string>}
     */
    public function shared(mixed $raw): array
    {
        $values = [];
        $errors = [];
        foreach (is_array($raw) ? $raw : [] as $id => $value) {
            if (!is_string($id) || !isset($this->fields[$id]) || in_array($id, $this->columns, true)) {
                continue;
            }
            $result = BatchFillCellNormalizer::normalize($this->fields[$id], $value);
            if (!$result['ok']) {
                $errors[$id] = $result['reason'];

                continue;
            }
            if (!$result['empty']) {
                $values[$id] = $result['value'];
            }
        }

        return ['values' => $values, 'errors' => $errors];
    }

    /**
     * The requested rows, in the list's order, each with its answers.
     *
     * @param  mixed  $requested  list of {key, overrides}
     * @param  array<string, mixed>  $shared  from shared()['values']
     * @return list<array{key: string, position: int, answers: array<string, mixed>, overridden: list<string>, errors: array<string, string>}>
     */
    public function rows(mixed $requested, array $shared): array
    {
        if (!is_array($requested) || $requested === []) {
            throw ValidationException::withMessages(['rows' => trans('messages.batch_fill.no_rows')]);
        }
        $max = (int) config('batch_fill.max_run_rows', 500);
        if (count($requested) > $max) {
            throw ValidationException::withMessages(['rows' => trans('messages.batch_fill.too_many_run_rows', ['max' => $max])]);
        }

        $wanted = [];
        foreach ($requested as $entry) {
            $key = is_array($entry) && is_string($entry['key'] ?? null) ? strtolower($entry['key']) : null;
            if ($key === null || isset($wanted[$key])) {
                throw ValidationException::withMessages(['rows' => trans('messages.batch_fill.rows_invalid')]);
            }
            $wanted[$key] = is_array($entry['overrides'] ?? null) ? $entry['overrides'] : [];
        }

        $rows = $this->list->rows()->whereIn('key', array_keys($wanted))->get()->keyBy('key');
        if ($rows->count() !== count($wanted)) {
            throw ValidationException::withMessages(['rows' => trans('messages.batch_fill.rows_changed')]);
        }

        $composed = [];
        foreach ($rows->sortBy('position') as $key => $row) {
            $answers = [];
            $errors = [];
            $saved = (array) ($row->values ?? []);

            foreach ($this->columns as $id) {
                if (!array_key_exists($id, $saved) || BatchFillCellNormalizer::isBlank($saved[$id])) {
                    continue;
                }
                $result = BatchFillCellNormalizer::normalize($this->fields[$id], $saved[$id]);
                if (!$result['ok']) {
                    $errors[$id] = $result['reason'];

                    continue;
                }
                $answers[$id] = $result['value'];
            }

            $answers = array_replace($shared, $answers);

            $overridden = [];
            foreach ($wanted[$key] as $id => $value) {
                if (!is_string($id) || !isset($this->fields[$id])) {
                    continue;
                }
                $overridden[] = $id;
                unset($errors[$id]);
                $result = BatchFillCellNormalizer::normalize($this->fields[$id], $value);
                if (!$result['ok']) {
                    $errors[$id] = $result['reason'];
                    unset($answers[$id]);

                    continue;
                }
                if ($result['empty']) {
                    unset($answers[$id]);
                } else {
                    $answers[$id] = $result['value'];
                }
            }

            $composed[] = [
                'key' => (string) $key,
                'position' => (int) $row->position,
                'answers' => $answers,
                'overridden' => $overridden,
                'errors' => $errors,
            ];
        }

        return $composed;
    }

    /** @return list<string> */
    public function columns(): array
    {
        return $this->columns;
    }

    /** @return array<string, array<string, mixed>> */
    public function fields(): array
    {
        return $this->fields;
    }
}
