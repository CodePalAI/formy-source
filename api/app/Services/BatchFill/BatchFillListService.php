<?php

namespace App\Services\BatchFill;

use App\Exceptions\BatchFillException;
use App\Models\BatchFill\BatchFillList;
use App\Models\BatchFill\BatchFillRow;
use App\Models\BatchFill\BatchFillRunItem;
use App\Models\Contact;
use App\Models\Forms\Form;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * The saved roster of a form: read with each row's last response, and saved
 * as a whole against the version the owner was editing.
 */
final class BatchFillListService
{
    /**
     * The list as the tab shows it, or null when the form has none.
     *
     * @return array<string, mixed>|null
     */
    public function present(Form $form, ?BatchFillList $list = null): ?array
    {
        $list ??= BatchFillList::query()->where('form_id', $form->id)->first();
        if ($list === null) {
            return null;
        }

        $fields = BatchFillFields::writable($form);
        $columns = $list->columnIds();
        $statuses = $this->rowStatuses($form);
        $rows = $list->rows()->get();

        return [
            'version' => $list->version,
            'columns' => array_values(array_filter($columns, static fn (string $id): bool => isset($fields[$id]))),
            // A column whose field was deleted from the form, or can no longer
            // be written. Named so the tab can say so instead of quietly
            // dropping the values the owner sees in their head.
            'missing_columns' => array_values(array_filter($columns, static fn (string $id): bool => !isset($fields[$id]))),
            'rows' => $rows->map(fn (BatchFillRow $row): array => [
                'key' => $row->key,
                'position' => $row->position,
                'values' => (object) ($row->values ?? []),
                'source' => $row->source,
                'contact_id' => $row->contact_id,
                'problems' => (object) $this->problems($fields, $columns, (array) ($row->values ?? [])),
                'last' => $statuses[$row->key] ?? null,
            ])->values()->all(),
            'updated_at' => $list->updated_at?->toIso8601String(),
            'updated_by' => $this->person($list->updated_by),
        ];
    }

    /**
     * Save the whole list against the version the owner edited.
     *
     * @param  list<string>  $columns
     * @param  list<array<string, mixed>>  $rows
     */
    public function save(User $actor, Form $form, int $version, array $columns, array $rows): BatchFillList
    {
        $fields = BatchFillFields::writable($form);
        $columns = $this->validateColumns($fields, $columns);
        $prepared = $this->prepareRows($form, $fields, $columns, $rows);

        return DB::transaction(function () use ($actor, $form, $version, $columns, $prepared): BatchFillList {
            $list = BatchFillList::query()->where('form_id', $form->id)->lockForUpdate()->first();
            $current = $list?->version ?? 0;
            if ($current !== $version) {
                throw BatchFillException::listConflict($list, $this->person($list?->updated_by));
            }

            if ($list === null) {
                $list = BatchFillList::create([
                    'workspace_id' => $form->workspace_id,
                    'form_id' => $form->id,
                    'columns' => $columns,
                    'version' => 1,
                    'created_by' => $actor->id,
                    'updated_by' => $actor->id,
                ]);
            } else {
                $list->forceFill([
                    'columns' => $columns,
                    'version' => $list->version + 1,
                    'updated_by' => $actor->id,
                ])->save();
            }

            $now = now();
            $records = array_map(static fn (array $row): array => [
                'list_id' => $list->id,
                'key' => $row['key'],
                'position' => $row['position'],
                'values' => json_encode((object) $row['values'], JSON_UNESCAPED_UNICODE),
                'source' => $row['source'],
                'contact_id' => $row['contact_id'],
                'created_at' => $now,
                'updated_at' => $now,
            ], $prepared);

            foreach (array_chunk($records, 200) as $chunk) {
                BatchFillRow::query()->upsert(
                    $chunk,
                    ['list_id', 'key'],
                    ['position', 'values', 'source', 'contact_id', 'updated_at'],
                );
            }

            $keys = array_column($prepared, 'key');
            BatchFillRow::query()
                ->where('list_id', $list->id)
                ->when($keys !== [], fn ($query) => $query->whereNotIn('key', $keys))
                ->delete();

            return $list->fresh();
        });
    }

    public function delete(Form $form, int $version): void
    {
        DB::transaction(function () use ($form, $version): void {
            $list = BatchFillList::query()->where('form_id', $form->id)->lockForUpdate()->first();
            if ($list === null) {
                return;
            }
            if ($list->version !== $version) {
                throw BatchFillException::listConflict($list, $this->person($list->updated_by));
            }
            // The rows cascade with the list in the database; deleted here as
            // well so the roster is gone even where foreign keys are not
            // enforced.
            BatchFillRow::query()->where('list_id', $list->id)->delete();
            $list->delete();
        });
    }

    /**
     * Each row's last response from batch fill, newest first: the date it was
     * created and its running number, for "who has not had one since…".
     *
     * Read from the run items rather than stored on the row, so a response the
     * owner deletes stops counting the moment it is gone.
     *
     * @return array<string, array{submission_id: int, created_at: string, number: ?string}>
     */
    public function rowStatuses(Form $form): array
    {
        $items = BatchFillRunItem::query()
            ->join('batch_fill_runs', 'batch_fill_runs.id', '=', 'batch_fill_run_items.run_id')
            ->join('form_submissions', 'form_submissions.id', '=', 'batch_fill_run_items.submission_id')
            ->where('batch_fill_runs.form_id', $form->id)
            ->where('batch_fill_run_items.status', BatchFillRunItem::STATUS_CREATED)
            ->orderByDesc('form_submissions.created_at')
            ->orderByDesc('form_submissions.id')
            ->get([
                'batch_fill_run_items.row_key',
                'batch_fill_run_items.submission_number',
                'form_submissions.id as submission_id',
                'form_submissions.created_at as submission_created_at',
            ]);

        $statuses = [];
        foreach ($items as $item) {
            $key = (string) $item->row_key;
            if (isset($statuses[$key])) {
                continue;
            }
            $statuses[$key] = [
                'submission_id' => (int) $item->submission_id,
                'created_at' => \Illuminate\Support\Carbon::parse($item->submission_created_at)->toIso8601String(),
                'number' => $item->submission_number,
            ];
        }

        return $statuses;
    }

    /**
     * @param  array<string, array<string, mixed>>  $fields
     * @param  list<string>  $columns
     * @param  array<string, mixed>  $values
     * @return array<string, string>
     */
    public function problems(array $fields, array $columns, array $values): array
    {
        $problems = [];
        foreach ($columns as $id) {
            if (!isset($fields[$id]) || !array_key_exists($id, $values) || BatchFillCellNormalizer::isBlank($values[$id])) {
                continue;
            }
            $result = BatchFillCellNormalizer::normalize($fields[$id], $values[$id]);
            if (!$result['ok']) {
                $problems[$id] = $result['reason'];
            }
        }

        return $problems;
    }

    /**
     * @param  array<string, array<string, mixed>>  $fields
     * @param  mixed  $columns
     * @return list<string>
     */
    private function validateColumns(array $fields, mixed $columns): array
    {
        if (!is_array($columns)) {
            throw ValidationException::withMessages(['columns' => trans('messages.batch_fill.columns_invalid')]);
        }
        $columns = array_values($columns);
        if (count($columns) > (int) config('batch_fill.max_list_columns', 30)) {
            throw ValidationException::withMessages(['columns' => trans('messages.batch_fill.too_many_columns', [
                'max' => config('batch_fill.max_list_columns', 30),
            ])]);
        }
        foreach ($columns as $id) {
            if (!is_string($id) || !isset($fields[$id])) {
                throw ValidationException::withMessages(['columns' => trans('messages.batch_fill.column_not_writable')]);
            }
        }
        if (count(array_unique($columns)) !== count($columns)) {
            throw ValidationException::withMessages(['columns' => trans('messages.batch_fill.columns_invalid')]);
        }

        return $columns;
    }

    /**
     * Rows in the shape they are stored: a key, a position, and values for
     * the list's columns only, each read the way the form reads an answer. A
     * value the form would not accept is kept as typed so the owner can see
     * and fix it; a payment card number is refused outright.
     *
     * @param  array<string, array<string, mixed>>  $fields
     * @param  list<string>  $columns
     * @param  mixed  $rows
     * @return list<array{key: string, position: int, values: array<string, mixed>, source: string, contact_id: ?int}>
     */
    private function prepareRows(Form $form, array $fields, array $columns, mixed $rows): array
    {
        if (!is_array($rows)) {
            throw ValidationException::withMessages(['rows' => trans('messages.batch_fill.rows_invalid')]);
        }
        $max = (int) config('batch_fill.max_list_rows', 1000);
        if (count($rows) > $max) {
            throw ValidationException::withMessages(['rows' => trans('messages.batch_fill.too_many_rows', ['max' => $max])]);
        }

        $contactIds = array_values(array_unique(array_filter(array_map(
            static fn ($row) => is_array($row) && is_numeric($row['contact_id'] ?? null) ? (int) $row['contact_id'] : null,
            $rows,
        ))));
        $ownContacts = $contactIds === [] ? [] : array_flip(Contact::query()
            ->where('workspace_id', $form->workspace_id)
            ->whereIn('id', $contactIds)
            ->pluck('id')
            ->all());

        $prepared = [];
        $seen = [];
        $errors = [];
        foreach (array_values($rows) as $index => $row) {
            if (!is_array($row)) {
                throw ValidationException::withMessages(['rows' => trans('messages.batch_fill.rows_invalid')]);
            }
            $key = $row['key'] ?? null;
            $key = is_string($key) && Str::isUuid($key) ? strtolower($key) : (string) Str::uuid();
            if (isset($seen[$key])) {
                throw ValidationException::withMessages(["rows.$index.key" => trans('messages.batch_fill.rows_invalid')]);
            }
            $seen[$key] = true;

            $incoming = is_array($row['values'] ?? null) ? $row['values'] : [];
            $values = [];
            foreach ($columns as $id) {
                if (!array_key_exists($id, $incoming) || BatchFillCellNormalizer::isBlank($incoming[$id])) {
                    continue;
                }
                $result = BatchFillCellNormalizer::normalize($fields[$id], $incoming[$id]);
                if ($result['reason'] === BatchFillCellNormalizer::CARD_NUMBER) {
                    $errors["rows.$index.values.$id"] = trans('validation.no_payment_card_number');

                    continue;
                }
                if ($result['reason'] === BatchFillCellNormalizer::TOO_LONG) {
                    $errors["rows.$index.values.$id"] = trans('messages.batch_fill.value_too_long', [
                        'max' => config('batch_fill.max_cell_length', 2000),
                    ]);

                    continue;
                }
                if ($result['empty']) {
                    continue;
                }
                $values[$id] = $result['value'];
            }

            $source = in_array($row['source'] ?? null, BatchFillRow::SOURCES, true) ? $row['source'] : 'manual';
            $contactId = is_numeric($row['contact_id'] ?? null) && isset($ownContacts[(int) $row['contact_id']])
                ? (int) $row['contact_id']
                : null;

            $prepared[] = [
                'key' => $key,
                'position' => $index,
                'values' => $values,
                'source' => $source,
                'contact_id' => $contactId,
            ];
        }

        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        return $prepared;
    }

    /**
     * @return array{id: int, name: string}|null
     */
    private function person(?int $userId): ?array
    {
        if ($userId === null) {
            return null;
        }
        $user = User::query()->find($userId, ['id', 'name']);

        return $user ? ['id' => $user->id, 'name' => (string) $user->name] : null;
    }
}
