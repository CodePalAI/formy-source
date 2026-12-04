<?php

namespace App\Service\Forms\Submissions;

use App\Models\Forms\Form;
use App\Service\Database\SchemaPresence;
use App\Service\Forms\SubmissionReadQuery;
use App\Service\Mcp\Projections\FieldSelection;
use App\Service\Mcp\Projections\SubmissionProjector;
use App\Service\Mcp\Schemas\ContractLimits;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\CreatedAtWindow;
use App\Service\Mcp\Schemas\CursorPosition;
use App\Service\Mcp\Schemas\DataSchemas;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\FieldConstraints;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Schemas\ValueSchema;
use App\Service\Mcp\Schemas\ViolationCode;
use App\Service\Mcp\Submissions\SubmissionReadFields;
use Closure;
use Illuminate\Database\Connection;
use Illuminate\Database\DatabaseManager;
use Illuminate\Database\Query\Builder;
use Illuminate\Database\QueryException;
use LogicException;
use InvalidArgumentException;
use PDO;
use stdClass;

final class ScopedSubmissionReader
{
    public function __construct(
        private readonly DatabaseManager $database,
        private readonly SafeContractValidator $contracts,
        private readonly SubmissionProjector $projector,
        private readonly SubmissionReadBudget $budget = new SubmissionReadBudget(),
    ) {
    }

    public function available(): bool
    {
        $connection = $this->database->connection();

        return $connection->getDriverName() === 'pgsql'
            && $connection->getPdo()->getAttribute(PDO::ATTR_DRIVER_NAME) === 'pgsql'
            && (int) $connection->getPdo()->getAttribute(PDO::ATTR_SERVER_VERSION) >= 16
            && app(SchemaPresence::class)->hasColumn('forms', 'definition_revision', $connection->getName());
    }

    public function definitions(Form $form, array $references): SubmissionDefinitions
    {
        if (! $this->available()) {
            throw new ContractViolation(ErrorCode::OperationUnavailable);
        }
        if ($references === []) {
            return $this->run($form, function (Connection $connection) use ($form) {
                $row = $connection->table('forms')->where('id', $form->id)->where('workspace_id', $form->workspace_id)
                    ->whereNull('deleted_at')->first(['id', 'workspace_id', 'definition_revision']);
                if ($row === null) {
                    throw new ContractViolation(ErrorCode::NotFound);
                }
                $definitions = new SubmissionDefinitions((int) $row->workspace_id, (int) $row->id, (int) $row->definition_revision, [], []);
                $definitions->assertScope($form);

                return $definitions;
            });
        }
        [$current, $currentBindings] = SubmissionDefinitionProjection::properties('properties', $references);
        [$removed, $removedBindings] = SubmissionDefinitionProjection::properties('removed_properties', $references);

        return $this->run($form, function (Connection $connection) use ($form, $current, $currentBindings, $removed, $removedBindings) {
            $maximum = ContractLimits::output()->bytes;
            $source = $connection->table('forms')->where('id', $form->id)->where('workspace_id', $form->workspace_id)
                ->whereNull('deleted_at')->select(['id', 'workspace_id', 'definition_revision', 'properties', 'removed_properties'])
                ->selectRaw("jsonb_typeof(properties::jsonb) = 'array' AND jsonb_typeof(COALESCE(removed_properties, '[]'::jsonb)) = 'array' AS valid_roots")
                ->selectRaw('COALESCE(octet_length(properties::text), 0) + COALESCE(octet_length(removed_properties::text), 0) AS source_bytes');
            $bounded = $connection->query()->fromSub($source, 'definition_source')->select('*')
                ->selectRaw('CASE WHEN valid_roots THEN jsonb_array_length(properties::jsonb) <= 1000 AND jsonb_array_length(COALESCE(removed_properties, \'[]\'::jsonb)) <= 1000 ELSE false END AS bounded_roots');
            $projected = $connection->query()->fromSub($bounded, 'definition_scope')
                ->select(['id', 'workspace_id', 'definition_revision', 'valid_roots', 'bounded_roots', 'source_bytes'])
                ->selectRaw("CASE WHEN valid_roots AND bounded_roots AND source_bytes <= ?
                    THEN jsonb_build_object('current', {$current}, 'removed', {$removed})::text ELSE NULL END AS projected", [
                    $this->budget->sourceBytes, ...$currentBindings, ...$removedBindings,
                ]);
            $row = $connection->query()->fromSub($projected, 'definition_projection')
                ->select(['id', 'workspace_id', 'definition_revision', 'valid_roots', 'bounded_roots', 'source_bytes'])
                ->selectRaw('octet_length(projected) AS projected_bytes, CASE WHEN octet_length(projected) <= ? THEN projected ELSE NULL END AS selected_definitions', [$maximum])
                ->first();
            if ($row === null) {
                throw new ContractViolation(ErrorCode::NotFound);
            }
            if (! $row->valid_roots) {
                throw new ContractViolation(ErrorCode::UnsupportedContract);
            }
            if (! $row->bounded_roots || $row->source_bytes > $this->budget->sourceBytes || $row->projected_bytes > $maximum) {
                throw new ContractViolation(ErrorCode::Limit);
            }
            $decoded = json_decode($row->selected_definitions, false, 16, JSON_THROW_ON_ERROR);
            JsonValue::assertBudget($decoded, ContractLimits::output(), ErrorCode::Limit);
            $definitions = SubmissionDefinitions::fromProjection((int) $row->workspace_id, (int) $row->id, (int) $row->definition_revision, $decoded);
            $definitions->assertScope($form);

            return $definitions;
        });
    }

    public function page(Form $form, FieldSelection $selection, stdClass $arguments, SubmissionDefinitions $definitions, ?CursorPosition $after): SubmissionReadPage
    {
        $input = $this->validate('submissions.query', $form, $selection, $arguments, $definitions);
        if (($input->cursor === null) !== ($after === null) || ($after !== null && count($after->keys) !== count($input->order))) {
            throw new ContractViolation(ErrorCode::InvalidCursor);
        }

        return $this->run($form, function (Connection $connection) use ($form, $selection, $input, $definitions, $after): SubmissionReadPage {
            [$source, $fields, $budget] = $this->source(
                $connection,
                $form,
                $selection,
                $input,
                $after,
                indexedPage: $input->filters === [] && $input->order === [],
            );
            $query = $this->filtered($connection, $source, $fields, $input);
            $this->keyset($query, $input, $fields, $after);
            $this->orderedProjection($query, $selection, $fields, $input);
            $query->limit($input->limit + 1);
            $resultQuery = $this->bounded($connection, $budget, $query, orderKeys: count($input->order));
            $this->resultOrdering($resultQuery, $input);
            $rows = $this->rows($resultQuery);
            $hasMore = count($rows) > $input->limit;
            $rows = array_slice($rows, 0, $input->limit);
            $items = array_map(fn (stdClass $row) => $this->submission($row, $definitions, $selection, $input->fields), $rows);
            $position = null;
            if ($hasMore) {
                $last = $rows[array_key_last($rows)];
                $keys = [];
                foreach ($input->order as $index => $order) {
                    $keys[] = SubmissionStoredValue::scalar($last->{"o{$index}_kind"}, $last->{"o{$index}_text"});
                }
                $position = new CursorPosition((int) $last->id, $keys);
            }
            JsonValue::assertBudget($items, ContractLimits::output(), ErrorCode::Limit);

            return new SubmissionReadPage($items, $position);
        });
    }

    public function snapshot(
        Form $form,
        FieldSelection $selection,
        stdClass $arguments,
        SubmissionDefinitions $definitions,
        ?array $rowIds = null,
        int $maxRows = 500,
        int $maxBytes = 65536,
    ): SubmissionReadSnapshot {
        if ($maxRows < 1 || $maxRows > 500 || $maxBytes < 1 || $maxBytes > 65536) {
            throw new InvalidArgumentException('Submission snapshot limits exceed the qualified export bounds.');
        }
        $input = $this->validate('submissions.query', $form, $selection, $arguments, $definitions);
        if ($input->cursor !== null) {
            throw new ContractViolation(ErrorCode::InvalidInput);
        }
        if ($rowIds !== null) {
            (new SchemaValidator())->validate(ValueSchema::list(Scalars::id(), 500, unique: true), $rowIds);
        }

        return $this->run($form, function (Connection $connection) use ($form, $selection, $input, $definitions, $rowIds, $maxRows, $maxBytes): SubmissionReadSnapshot {
            [$source, $fields, $budget] = $this->source($connection, $form, $selection, $input, rowIds: $rowIds);
            $query = $this->filtered($connection, $source, $fields, $input);
            $this->orderedProjection($query, $selection, $fields, $input);
            $references = SubmissionReadFields::references($input);
            [$values, $valueBindings] = SubmissionSqlProjection::select($selection, $references);
            [$metadata, $metaBindings] = SubmissionDefinitionProjection::snapshot($selection, $references);
            $query->selectRaw("encode(sha256(convert_to(jsonb_build_object('values', {$values}, 'metadata', {$metadata})::text, 'UTF8')), 'hex') AS source_fingerprint", [...$valueBindings, ...$metaBindings]);
            $query->limit($maxRows + 1);
            $result = $this->bounded($connection, $budget, $query, orderKeys: count($input->order), fingerprints: true);
            $this->resultOrdering($result, $input);
            $raw = $result->selectRaw("to_char(statement_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS captured_at")->get();
            $rows = $this->checkedRows($raw);
            if (count($rows) > $maxRows) {
                throw new ContractViolation(ErrorCode::Limit);
            }
            if ($rowIds !== null && count($rows) !== count($rowIds)) {
                throw new ContractViolation(ErrorCode::Conflict);
            }
            $capturedAt = (new SchemaValidator())->validate(Scalars::timestamp(), $raw->first()?->captured_at, ErrorCode::InvalidOutput);
            $items = array_map(fn (stdClass $row) => $this->submission($row, $definitions, $selection, $input->fields), $rows);
            JsonValue::assertBudget($items, new ContractLimits(bytes: $maxBytes, stringBytes: min(16384, $maxBytes)), ErrorCode::Limit);
            $fingerprints = array_map(fn (stdClass $row) => (object) ['id' => (int) $row->id, 'digest' => $row->source_fingerprint], $rows);

            return new SubmissionReadSnapshot($items, $capturedAt, hash('sha256', JsonValue::canonical($fingerprints)));
        });
    }

    public function lockSnapshotRows(Form $form, array $rowIds): void
    {
        (new SchemaValidator())->validate(ValueSchema::list(Scalars::id(), 500, unique: true), $rowIds);
        $this->run($form, function () use ($form, $rowIds): void {
            $actual = SubmissionReadQuery::forForm($form, 'completed')->whereIn('id', $rowIds)
                ->orderBy('id')->sharedLock()->pluck('id')->all();
            sort($rowIds, SORT_NUMERIC);
            if ($actual !== $rowIds) {
                throw new ContractViolation(ErrorCode::Conflict);
            }
        });
    }

    public function detail(Form $form, FieldSelection $selection, stdClass $arguments, SubmissionDefinitions $definitions): stdClass
    {
        $input = $this->validate('submissions.detail', $form, $selection, $arguments, $definitions);

        return $this->run($form, function (Connection $connection) use ($form, $selection, $input, $definitions): stdClass {
            $source = SubmissionReadQuery::forForm($form, 'all')->toBase()
                ->where('id', $input->submission_id)
                ->select(['id', 'form_id', 'status', 'created_at'])
                ->selectRaw('data::jsonb AS data, meta::jsonb AS meta')->limit(1);
            $budget = $this->budgetQuery($connection, $source, [], []);
            $query = $connection->query()->fromSub($source, 'scope')->select(['id', 'status', 'created_at']);
            $this->projection($query, $selection, $input->fields);
            $rows = $this->rows($this->bounded($connection, $budget, $query));
            if ($rows === []) {
                throw new ContractViolation(ErrorCode::NotFound);
            }

            return $this->submission($rows[0], $definitions, $selection, $input->fields);
        });
    }

    public function analytics(Form $form, FieldSelection $selection, stdClass $arguments, SubmissionDefinitions $definitions): stdClass
    {
        $input = $this->validate('submissions.analytics', $form, $selection, $arguments, $definitions);

        return $this->run($form, function (Connection $connection) use ($form, $selection, $input): stdClass {
            if (DataSchemas::recordsOnly($input)) {
                $count = $this->window(SubmissionReadQuery::forForm($form, $input->status)->toBase(), $input)->count('id');
                if ($count > 9007199254740991) {
                    throw new ContractViolation(ErrorCode::Limit);
                }

                return (object) [
                    'workspace_id' => $selection->workspaceId, 'form_id' => $selection->formId,
                    'status' => $input->status, 'source' => 'actual_submissions', 'timezone' => 'UTC',
                    'groups' => [(object) ['keys' => [], 'metrics' => [
                        (object) ['kind' => 'records', 'value' => (string) $count, 'denominator' => $count],
                    ]]], 'truncated' => false,
                ];
            }
            [$source, $fields, $budget] = $this->source($connection, $form, $selection, $input);
            $query = $this->filtered($connection, $source, $fields, $input);
            $groups = [];
            foreach ($input->group_by as $index => $id) {
                $field = $fields[$id];
                foreach (['kind' => $field->groupKind(), 'text' => '('.$field->scalarText().') COLLATE "C"'] as $suffix => $expression) {
                    $groups[] = $expression;
                    $query->selectRaw("{$expression} AS g{$index}_{$suffix}")->groupByRaw($expression);
                }
                $query->orderBy("g{$index}_kind")->orderByRaw("\"g{$index}_text\" ASC NULLS FIRST");
            }
            if ($groups !== []) {
                $cardinality = $this->filtered($connection, $source, $fields, $input)
                    ->selectRaw(implode(', ', $groups))->distinct()->limit($this->budget->groups + 1);
                $budget->selectSub($connection->query()->fromSub($cardinality, 'group_keys')->selectRaw('COUNT(*)'), 'group_count');
            } else {
                $budget->selectRaw('0 AS group_count');
            }
            $query->selectRaw('COUNT(*) AS denominator');
            foreach ($input->metrics as $index => $metric) {
                $field = $fields[$metric->field_id];
                $expression = match ($metric->kind) {
                    'count' => "COUNT(*) FILTER (WHERE {$field->present()} AND {$field->kind()} <> 'null')",
                    'missing' => "COUNT(*) FILTER (WHERE NOT {$field->present()})",
                    'null' => "COUNT(*) FILTER (WHERE {$field->kind()} = 'null')",
                    'sum' => "trim_scale(SUM({$field->value()}))",
                    'min' => "MIN({$field->value()})",
                    'max' => "MAX({$field->value()})",
                };
                $query->selectRaw("({$expression})::text AS m{$index}");
            }
            $query->limit($input->limit + 1);
            $resultQuery = $this->bounded($connection, $budget, $query, true);
            foreach ($input->group_by as $index => $id) {
                $resultQuery->orderBy("results.g{$index}_kind")->orderByRaw("results.g{$index}_text COLLATE \"C\" NULLS FIRST");
            }
            $rows = $this->rows($resultQuery);
            $truncated = count($rows) > $input->limit;
            $result = [];
            foreach (array_slice($rows, 0, $input->limit) as $row) {
                $keys = $metrics = [];
                foreach ($input->group_by as $index => $id) {
                    $keys[] = (object) [
                        'field_id' => $id,
                        'value' => SubmissionStoredValue::scalar($row->{"g{$index}_kind"}, $row->{"g{$index}_text"}),
                    ];
                }
                foreach ($input->metrics as $index => $metric) {
                    $metrics[] = (object) [
                        'kind' => $metric->kind, 'field_id' => $metric->field_id,
                        'value' => $row->{"m{$index}"}, 'denominator' => (int) $row->denominator,
                    ];
                }
                $result[] = (object) ['keys' => $keys, 'metrics' => $metrics];
            }
            $data = (object) [
                'workspace_id' => $selection->workspaceId, 'form_id' => $selection->formId,
                'status' => $input->status, 'source' => 'actual_submissions',
                'timezone' => 'UTC', 'groups' => $result, 'truncated' => $truncated,
            ];
            JsonValue::assertBudget($data, ContractLimits::output(), ErrorCode::Limit);

            return $data;
        });
    }

    private function validate(string $operation, Form $form, FieldSelection $selection, stdClass $arguments, SubmissionDefinitions $definitions): stdClass
    {
        $definitions->assertScope($form, $selection);
        $selection->assertScope((int) $form->workspace_id, (int) $form->id);
        $revision = $form->getAttribute('definition_revision');
        if (! is_int($revision) || $revision < 1) {
            throw new ContractViolation(ErrorCode::OperationUnavailable);
        }
        if ($selection->schemaRevision !== $revision || $form->trashed()) {
            throw new ContractViolation(ErrorCode::Conflict);
        }
        if (! $this->available()) {
            throw new ContractViolation(ErrorCode::OperationUnavailable);
        }

        return $this->contracts->input($operation, $arguments, $selection);
    }

    private function source(Connection $connection, Form $form, FieldSelection $selection, stdClass $input, ?CursorPosition $after = null, bool $indexedPage = false, ?array $rowIds = null): array
    {
        $ids = $strict = $ordered = [];
        foreach ($input->filters as $filter) {
            $ids[] = $filter->field_id;
            if (isset($filter->value)) {
                $strict[] = $filter->field_id;
            }
        }
        foreach ($input->order ?? [] as $order) {
            $ids[] = $strict[] = $ordered[] = $order->field_id;
        }
        foreach ($input->group_by ?? [] as $id) {
            $ids[] = $strict[] = $id;
        }
        foreach ($input->metrics ?? [] as $metric) {
            $ids[] = $metric->field_id;
            if (in_array($metric->kind, ['sum', 'min', 'max'], true)) {
                $strict[] = $metric->field_id;
            }
        }
        $base = $this->window(SubmissionReadQuery::forForm($form, $input->status)->toBase(), $input)
            ->select(['id', 'form_id', 'status', 'created_at'])
            ->selectRaw('data::jsonb AS data, meta::jsonb AS meta')
            ->orderBy('id')->limit($indexedPage ? min($input->limit + 1, $this->budget->candidateRows + 1) : $this->budget->candidateRows + 1);
        if ($indexedPage && $after !== null) {
            $base->where('id', '>', $after->rowId);
        }
        if ($rowIds !== null) {
            $base->whereIn('id', $rowIds);
        }
        $source = $connection->query()->fromSub($base, 'candidates')->select('candidates.*');
        $fields = [];
        foreach (array_values(array_unique($ids)) as $index => $id) {
            $field = $fields[$id] = new SubmissionSqlField($selection->field($id), $index);
            [$sql, $bindings] = $field->select();
            $source->selectRaw($sql, $bindings);
        }
        $strictFields = array_intersect_key($fields, array_flip($strict));
        $orderedFields = array_intersect_key($fields, array_flip($ordered));

        return [$source, $fields, $this->budgetQuery($connection, $source, $strictFields, $orderedFields)];
    }

    private function window(Builder $query, stdClass $input): Builder
    {
        foreach (['from' => '>=', 'before' => '<'] as $key => $operator) {
            if (isset($input->created_at->{$key})) {
                $query->where('created_at', $operator, CreatedAtWindow::databaseValue($input->created_at->{$key}));
            }
        }

        return $query;
    }

    private function budgetQuery(Connection $connection, Builder $source, array $strict, array $ordered): Builder
    {
        $query = $connection->query()->fromSub($source, 'bounded_scope')
            ->selectRaw('COUNT(*) AS candidate_count, COALESCE(SUM(octet_length(data::text) + COALESCE(octet_length(meta::text), 0)), 0) AS source_bytes')
            ->selectRaw("COALESCE(bool_or((jsonb_typeof(data) IS DISTINCT FROM 'object' AND data IS DISTINCT FROM '[]'::jsonb)
                OR (meta IS NOT NULL AND jsonb_typeof(meta) NOT IN ('object', 'null') AND meta <> '[]'::jsonb)), false) AS malformed_source");
        $invalid = $oversized = [];
        foreach ($strict as $field) {
            $invalid[] = "({$field->rank()} = 2 AND ({$field->validValue()}) IS NOT TRUE)";
        }
        foreach ($ordered as $field) {
            $oversized[] = "({$field->rank()} = 2 AND (char_length({$field->scalarText()}) > 256 OR octet_length(to_jsonb({$field->scalarText()})::text) > 512))";
        }
        $query->selectRaw($invalid === [] ? 'false AS invalid_values' : 'COALESCE(bool_or('.implode(' OR ', $invalid).'), false) AS invalid_values');
        $query->selectRaw($oversized === [] ? 'false AS oversized_cursor' : 'COALESCE(bool_or('.implode(' OR ', $oversized).'), false) AS oversized_cursor');

        return $query;
    }

    private function filtered(Connection $connection, Builder $source, array $fields, stdClass $input): Builder
    {
        $query = $connection->query()->fromSub($source, 'scope');
        foreach ($input->filters as $filter) {
            $field = $fields[$filter->field_id];
            if ($filter->operator === 'is_missing') {
                $query->whereRaw("NOT {$field->present()}");
            } elseif ($filter->operator === 'is_null' || ($filter->operator === 'eq' && $filter->value->kind === 'null')) {
                $query->whereRaw("{$field->kind()} = 'null'");
            } elseif ($filter->operator === 'neq' && $filter->value->kind === 'null') {
                $query->whereRaw("{$field->rank()} = 2");
            } else {
                [$parameter, $bindings] = $field->parameter($filter->value);
                $operator = match ($filter->operator) {
                    'eq' => '=', 'neq' => '<>', 'lt' => '<', 'lte' => '<=', 'gt' => '>', 'gte' => '>=',
                };
                $query->whereRaw("{$field->rank()} = 2 AND {$field->value()} {$operator} {$parameter}", $bindings);
            }
        }

        return $query;
    }

    private function keyset(Builder $query, stdClass $input, array $fields, ?CursorPosition $after): void
    {
        if ($after === null) {
            return;
        }
        $equalSql = $equalBindings = $branches = $bindings = [];
        foreach ($input->order as $index => $order) {
            $field = $fields[$order->field_id];
            $key = $after->keys[$index];
            $rank = match ($key->kind) {
                'missing' => 0, 'null' => 1, default => 2,
            };
            $operator = $order->direction === 'asc' ? '>' : '<';
            $greater = "{$field->rank()} {$operator} ?";
            $greaterBindings = [$rank];
            $equal = "{$field->rank()} = ?";
            $nextEqualBindings = [$rank];
            if ($rank === 2) {
                FieldConstraints::scalar($field->field, $key->kind, ErrorCode::InvalidCursor, '$.cursor');
                [$parameter, $parameters] = $field->parameter($key);
                $greater = "({$greater} OR ({$field->rank()} = ? AND {$field->value()} {$operator} {$parameter}))";
                array_push($greaterBindings, $rank, ...$parameters);
                $equal .= " AND {$field->value()} = {$parameter}";
                array_push($nextEqualBindings, ...$parameters);
            }
            $branches[] = '('.implode(' AND ', [...$equalSql, $greater]).')';
            array_push($bindings, ...$equalBindings, ...$greaterBindings);
            $equalSql[] = '('.$equal.')';
            array_push($equalBindings, ...$nextEqualBindings);
        }
        $branches[] = '('.implode(' AND ', [...$equalSql, 'id > ?']).')';
        array_push($bindings, ...$equalBindings);
        $bindings[] = $after->rowId;
        $query->whereRaw('('.implode(' OR ', $branches).')', $bindings);
    }

    private function projection(Builder $query, FieldSelection $selection, array $ids): void
    {
        [$sql, $bindings] = SubmissionSqlProjection::select($selection, $ids);
        [$meta, $metaBindings] = SubmissionDefinitionProjection::snapshot($selection, $ids);
        $query->selectRaw($sql.' AS selected_values', $bindings)
            ->selectRaw($meta.' AS selected_meta', $metaBindings);
    }

    private function orderedProjection(Builder $query, FieldSelection $selection, array $fields, stdClass $input): void
    {
        $query->select(['id', 'status', 'created_at']);
        $this->projection($query, $selection, $input->fields);
        foreach ($input->order as $index => $order) {
            $field = $fields[$order->field_id];
            $query->selectRaw("{$field->rank()} AS o{$index}_rank, {$field->value()} AS o{$index}_value, {$field->groupKind()} AS o{$index}_kind, {$field->scalarText()} AS o{$index}_text")
                ->orderByRaw("{$field->rank()} {$order->direction}")
                ->orderByRaw("{$field->value()} {$order->direction} NULLS FIRST");
        }
        $query->orderBy('id');
    }

    private function resultOrdering(Builder $query, stdClass $input): void
    {
        foreach ($input->order as $index => $order) {
            $query->orderBy("results.o{$index}_rank", $order->direction)
                ->orderByRaw("results.o{$index}_value {$order->direction} NULLS FIRST");
        }
        $query->orderBy('results.id');
    }

    private function bounded(Connection $connection, Builder $budget, Builder $results, bool $grouped = false, int $orderKeys = 0, bool $fingerprints = false): Builder
    {
        $results = clone $results;
        $results->selectRaw('true AS result_present')
            ->whereRaw('budget.candidate_count <= ? AND budget.source_bytes <= ? AND NOT budget.malformed_source AND NOT budget.invalid_values AND NOT budget.oversized_cursor', [$this->budget->candidateRows, $this->budget->sourceBytes]);
        if ($grouped) {
            $results->whereRaw('budget.group_count <= ?', [$this->budget->groups]);
        } else {
            $bytes = 'octet_length(selected_values::text) + octet_length(selected_meta::text)';
            $results = $connection->query()->fromSub($results, 'response_projection')
                ->select(['id', 'status', 'created_at', 'result_present'])
                ->selectRaw("{$bytes} AS selected_bytes")
                ->selectRaw("CASE WHEN {$bytes} <= ? THEN selected_values::text ELSE NULL END AS selected_values", [ContractLimits::output()->bytes])
                ->selectRaw("CASE WHEN {$bytes} <= ? THEN selected_meta::text ELSE NULL END AS selected_meta", [ContractLimits::output()->bytes]);
            for ($index = 0; $index < $orderKeys; $index++) {
                $results->addSelect(["o{$index}_rank", "o{$index}_value", "o{$index}_kind", "o{$index}_text"]);
            }
            if ($fingerprints) {
                $results->addSelect('source_fingerprint');
            }
        }

        return $connection->query()->fromSub($budget, 'budget')
            ->leftJoinLateral($results, 'results')->select(['budget.*', 'results.*']);
    }

    /** @return list<stdClass> */
    private function rows(Builder $query): array
    {
        return $this->checkedRows($query->get());
    }

    /** @return list<stdClass> */
    private function checkedRows(iterable $rows): array
    {
        $result = [];
        foreach ($rows as $row) {
            if ($row->candidate_count > $this->budget->candidateRows || $row->source_bytes > $this->budget->sourceBytes
                || $row->oversized_cursor || ($row->group_count ?? 0) > $this->budget->groups
                || ($row->selected_bytes ?? 0) > ContractLimits::output()->bytes) {
                throw ContractViolation::at(ErrorCode::Limit, '$', ViolationCode::Limit);
            }
            if ($row->malformed_source || $row->invalid_values) {
                throw ContractViolation::at(ErrorCode::UnsupportedContract, '$.fields', ViolationCode::Unsupported);
            }
            if ($row->result_present) {
                $result[] = $row;
            }
        }

        return $result;
    }

    private function submission(stdClass $row, SubmissionDefinitions $definitions, FieldSelection $selection, array $ids): stdClass
    {
        $atoms = json_decode($row->selected_values, false, 16, JSON_THROW_ON_ERROR);
        if (! $atoms instanceof stdClass) {
            throw ContractViolation::at(ErrorCode::UnsupportedContract, '$.fields', ViolationCode::Type);
        }
        $data = [
            'id' => (int) $row->id, 'workspace_id' => $selection->workspaceId, 'form_id' => $selection->formId,
            'status' => $row->status,
            'created_at' => SubmissionStoredValue::timestamp($row->created_at, config('app.timezone')),
            'data' => SubmissionSqlProjection::decode($atoms, $selection),
            'meta' => json_decode($row->selected_meta, true, 32, JSON_THROW_ON_ERROR),
        ];

        return $this->projector->submission($data, $definitions->current, $definitions->removed, $selection, $ids, redactUnavailableArtifacts: true);
    }

    private function run(Form $form, Closure $read): mixed
    {
        $connection = $form->getConnection();
        if ($connection->transactionLevel() < 1) {
            throw new LogicException('Submission reads require the caller-held authorization transaction.');
        }
        $previous = $connection->selectOne("SELECT current_setting('statement_timeout') AS timeout")->timeout;
        try {
            return $connection->transaction(function () use ($connection, $read) {
                $connection->selectOne("SELECT set_config('statement_timeout', ?, true)", [$this->budget->statementMilliseconds.'ms']);

                return $read($connection);
            });
        } catch (QueryException $exception) {
            if (in_array($exception->errorInfo[0] ?? null, ['57014', '55P03'], true)) {
                throw ContractViolation::at(ErrorCode::Limit, '$', ViolationCode::Limit);
            }

            throw $exception;
        } finally {
            $connection->selectOne("SELECT set_config('statement_timeout', ?, true)", [$previous]);
        }
    }
}
