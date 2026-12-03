<?php

namespace App\Service\Mcp\Runtime;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Mcp\Projections\MetadataProjector;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use Illuminate\Database\Connection;
use Illuminate\Database\Eloquent\Relations\Relation;
use Illuminate\Database\Query\Builder;
use Illuminate\Database\Query\Expression;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use JsonException;

final readonly class McpStoredReadSource
{
    private const FIELD_KEYS = ['id', 'name', 'type', 'required', 'hidden', 'secret_input', 'file_upload'];

    private const MAX_DESCRIPTORS = 500;

    public function __construct(
        private McpRuntimeLimits $limits,
        private OperationSchemaRegistry $schemas,
        private MetadataProjector $projector,
    ) {
    }

    public function supported(): bool
    {
        return in_array(DB::connection()->getDriverName(), ['pgsql', 'sqlite'], true);
    }

    public function properties(Form $form, ?array $allowedIds): array
    {
        $connection = $form->getConnection();
        $driver = $this->driver($connection);
        $type = $connection->table('forms')->where('id', $form->id)
            ->selectRaw($this->jsonType($driver, $this->document($driver, 'properties')).' AS source_type')->first();
        if ($type === null || $type->source_type !== 'array') {
            throw new ContractViolation(ErrorCode::InvalidOutput);
        }
        $schema = $this->schemas->get('forms.fields.inspect')->output->cases['read']->properties['data']->properties['fields'];
        $remaining = $this->limits->maxSourceBytes;
        $rootValue = $this->node($driver, 'root');
        $roots = $this->roots($form, $driver)->whereRaw($this->notSecret($driver, $rootValue));
        if ($allowedIds !== null) {
            $roots->whereIn(new Expression($this->text($driver, $rootValue, 'id')), $allowedIds);
        }
        $roots->selectRaw($this->position($driver, 'root').' AS source_position')
            ->selectRaw($this->metadata($driver, $rootValue).' AS metadata')
            ->selectRaw($this->ambiguousKeys($driver, $rootValue).' AS invalid_keys')
            ->orderBy('source_position');
        $rows = $this->bounded($roots, $driver, $schema->constraints['maxItems'], $remaining);
        $properties = [];
        $parents = [];
        foreach ($rows as $row) {
            $field = $this->decode($row->metadata);
            $properties[(int) $row->source_position] = $field;
            if (($field['type'] ?? null) === 'repeater' && is_string($field['id'] ?? null)
                && ($allowedIds === null || array_filter($allowedIds, static fn (string $id): bool => str_starts_with($id, $field['id'].'::')) !== [])) {
                $parents[] = $field['id'];
            }
        }
        if ($parents === []) {
            return array_values($properties);
        }

        $base = $this->roots($form, $driver)
            ->whereIn(new Expression($this->text($driver, $rootValue, 'id')), $parents);
        $repeater = $this->json($driver, $rootValue, 'repeater');
        $fields = $this->json($driver, $repeater, 'fields');
        if ((clone $base)->whereRaw("(COALESCE(".$this->jsonType($driver, $repeater).", 'missing') <> 'object' OR COALESCE(".$this->jsonType($driver, $fields).", 'missing') <> 'array')")->exists()) {
            throw new ContractViolation(ErrorCode::InvalidOutput);
        }
        $archive = $this->json($driver, $repeater, 'removed_fields');
        if ((clone $base)->whereRaw("COALESCE(".$this->jsonType($driver, $archive).", 'null') NOT IN ('array', 'null')")->exists()) {
            throw new ContractViolation(ErrorCode::InvalidOutput);
        }
        $children = null;
        foreach (['fields', 'removed_fields'] as $origin => $key) {
            $array = $this->arrayValue($driver, $this->json($driver, $repeater, $key));
            $child = $this->node($driver, 'child');
            $query = (clone $base)->crossJoin(new Expression($this->elements($driver, $array, 'child')))
                ->whereRaw($this->notSecret($driver, $child));
            if ($allowedIds !== null) {
                $query->whereIn(new Expression('('.$this->text($driver, $rootValue, 'id')." || '::' || ".$this->text($driver, $child, 'id').')'), $allowedIds);
            }
            if ($origin === 1) {
                $active = $this->arrayValue($driver, $this->json($driver, $repeater, 'fields'));
                $query->whereRaw('NOT EXISTS (SELECT 1 FROM '.$this->elements($driver, $active, 'active')
                    .' WHERE '.$this->json($driver, $this->node($driver, 'active'), 'id').' = '.$this->json($driver, $child, 'id').')');
            }
            $query->selectRaw($this->position($driver, 'root').' AS parent_position')
                ->selectRaw($origin.' AS source_origin')
                ->selectRaw($this->position($driver, 'child').' AS source_position')
                ->selectRaw($this->metadata($driver, $child).' AS metadata')
                ->selectRaw($this->ambiguousKeys($driver, $child).' AS invalid_keys');
            $children = $children === null ? $query : $children->unionAll($query);
        }
        $children = $connection->query()->fromSub($children, 'selected_children')
            ->orderBy('parent_position')->orderBy('source_origin')->orderBy('source_position');
        $rows = $this->bounded($children, $driver, self::MAX_DESCRIPTORS - count($properties), $remaining, $schema->items->properties['children']->constraints['maxItems']);
        foreach ($rows as $row) {
            $key = (int) $row->source_origin === 0 ? 'fields' : 'removed_fields';
            $properties[(int) $row->parent_position]['repeater'][$key][] = $this->decode($row->metadata);
        }

        return array_values($properties);
    }

    public function hydrateForm(Form $form, bool $settings): void
    {
        $connection = $form->getConnection();
        $driver = $this->driver($connection);
        $columns = ['title', 'visibility', 'updated_at'];
        $containers = [];
        if ($settings) {
            foreach ($this->projector->settingSources() as $source) {
                if ($source['container'] === null) {
                    $columns[] = $source['key'];
                } else {
                    $containers[$source['container']][] = $source['key'];
                }
            }
        }
        $columns = array_values(array_unique($columns));
        $query = $connection->table('forms')->where('id', $form->id)->select($columns);
        foreach ($containers as $container => $keys) {
            $column = $connection->getQueryGrammar()->wrap($container);
            $document = $this->document($driver, $column);
            $type = $this->jsonType($driver, $document);
            $emptyArray = $driver === 'pgsql' ? "$document = '[]'::jsonb" : "($type = 'array' AND json_array_length($document) = 0)";
            // Existing forms store an empty settings map as either {} or [].
            if ($connection->table('forms')->where('id', $form->id)->whereRaw("(COALESCE($type, 'null') NOT IN ('object', 'null') AND NOT ($emptyArray))")->exists()) {
                throw new ContractViolation(ErrorCode::InvalidOutput);
            }
            $placeholders = implode(', ', array_fill(0, count($keys), '?'));
            $members = $driver === 'pgsql'
                ? "jsonb_each(CASE WHEN $type = 'object' THEN $document ELSE '{}'::jsonb END) AS member"
                : "json_each(CASE WHEN $type = 'object' THEN $document ELSE '{}' END) AS member";
            $aggregate = $driver === 'pgsql'
                ? "COALESCE(jsonb_object_agg(member.key, member.value), '{}'::jsonb)"
                : "json_group_object(member.key, json(CASE member.type WHEN 'text' THEN json_quote(member.value) WHEN 'true' THEN 'true' WHEN 'false' THEN 'false' WHEN 'null' THEN 'null' ELSE member.value END))";
            $query->selectRaw("CASE WHEN COALESCE($type, 'null') = 'null' THEN NULL ELSE (SELECT $aggregate FROM $members WHERE member.key IN ($placeholders)) END AS ".$column, $keys);
            $columns[] = $container;
        }
        $rows = $this->attributes($query, $driver, $columns);
        if ($rows->count() !== 1) {
            throw new ContractViolation(ErrorCode::InvalidOutput);
        }
        $form->setRawAttributes([...$form->getAttributes(), ...(array) $rows->first()]);
    }

    public function formSummaries(int $workspaceId, array $ids): Collection
    {
        $model = new Form();
        $columns = ['id', 'workspace_id', 'title', 'visibility', 'definition_revision', 'updated_at'];
        $query = $model->getConnection()->table('forms')->where('workspace_id', $workspaceId)->whereIn('id', $ids)->orderBy('id')->select($columns);

        return $model->newCollection($this->attributes($query, $this->driver($model->getConnection()), $columns)
            ->map(static fn (object $row): Form => $model->newFromBuilder((array) $row))->all());
    }

    public function workspaceNames(array $ids): Collection
    {
        $model = new Workspace();
        $query = $model->getConnection()->table('workspaces')->whereIn('id', $ids)->orderBy('id')->select(['id', 'name']);

        return $model->newCollection($this->attributes($query, $this->driver($model->getConnection()), ['id', 'name'])
            ->map(static fn (object $row): Workspace => $model->newFromBuilder((array) $row))->all());
    }

    public function folderMetadata(Workspace $workspace, int $after, int $limit): Collection
    {
        $maximum = $this->schemas->get('workspaces.folders.read')->input->properties['limit']->constraints['maximum'];
        if ($after < 0 || $limit < 1 || $limit > $maximum + 1) {
            throw new ContractViolation(ErrorCode::InvalidInput);
        }
        $connection = $workspace->getConnection();
        $driver = $this->driver($connection);
        $ids = $connection->table('folders')->where('workspace_id', $workspace->id)->where('id', '>', $after)
            ->orderBy('id')->limit($limit)->lockForUpdate()->pluck('id')->all();
        $columns = ['id', 'workspace_id', 'name', 'color', 'position'];
        $query = $connection->table('folders')->where('workspace_id', $workspace->id)->whereIn('id', $ids)
            ->orderBy('id')->select($columns);
        $terms = array_map(fn (string $column): string => 'COALESCE('.$this->bytes($driver, $query->getGrammar()->wrap($column)).', 0)', $columns);
        $sizes = (clone $query)->select('id')->selectRaw(implode(' + ', $terms).' AS source_bytes')->get();
        if ($sizes->pluck('id')->all() !== $ids) {
            throw new ContractViolation(ErrorCode::InvalidOutput);
        }
        $remaining = $this->limits->maxSourceBytes;
        foreach ($sizes as $size) {
            if (! is_int($size->source_bytes) || $size->source_bytes < 0) {
                throw new ContractViolation(ErrorCode::InvalidOutput);
            }
            if ($size->source_bytes > $remaining) {
                throw new ContractViolation(ErrorCode::Limit);
            }
            $remaining -= $size->source_bytes;
        }
        $rows = $query->get();
        if ($rows->pluck('id')->all() !== $ids) {
            throw new ContractViolation(ErrorCode::InvalidOutput);
        }

        return $rows;
    }

    public function account(int $userId): array
    {
        $model = new User();
        $driver = $this->driver($model->getConnection());
        // Native filled(string) uses PHP's six ASCII trim bytes. SQLite text functions stop at NUL.
        $hasPassword = $driver === 'pgsql'
            ? 'COALESCE(LENGTH(BTRIM(password, ?)), 0) > 0'
            : "(WITH RECURSIVE mcp_password(value) AS (
                SELECT HEX(password) UNION ALL
                SELECT SUBSTR(value, 3) FROM mcp_password
                WHERE SUBSTR(value, 1, 2) IN ('00', '09', '0A', '0B', '0D', '20')
            ) SELECT MIN(LENGTH(value)) > 0 FROM mcp_password)";
        $query = $model->newQuery()->whereKey($userId)->select(['id', 'name', 'email'])
            ->selectRaw('email_verified_at IS NOT NULL AS email_verified')
            ->selectRaw("$hasPassword AS can_change_email", $driver === 'pgsql' ? [" \t\n\r\x0B"] : []);
        // Native MorphOne is not database-unique. Bound ambiguity detection and status to the same two-row snapshot.
        $relation = Relation::noConstraints(static fn () => $model->twoFactorAuth());
        $enabledAt = $query->getQuery()->getGrammar()->wrap($relation->getRelated()->qualifyColumn('enabled_at'));
        $states = $relation->getRelationExistenceQuery(
            $relation->getRelated()->newQuery(),
            $query,
            new Expression("CASE WHEN $enabledAt IS NOT NULL THEN 1 ELSE 0 END AS mcp_enabled"),
        )->mergeConstraintsFrom($relation->getQuery())->limit(2);
        $mfa = $model->getConnection()->query()->fromSub($states, 'mcp_mfa')
            ->selectRaw('CASE WHEN COUNT(*) > 1 THEN NULL ELSE COALESCE(MAX(mcp_enabled), 0) END');
        $query->selectSub($mfa, 'two_factor_enabled');
        $rows = $this->attributes($query->toBase(), $driver, [
            'id', 'name', 'email', 'email_verified', 'two_factor_enabled', 'can_change_email',
        ]);
        if ($rows->count() !== 1) {
            throw new ContractViolation(ErrorCode::InvalidOutput);
        }

        return (array) $rows->first();
    }

    private function attributes(Builder $query, string $driver, array $columns): Collection
    {
        $terms = array_map(fn (string $column): string => 'COALESCE('.$this->bytes($driver, $query->getGrammar()->wrap('mcp_source.'.$column)).', 0)', $columns);
        $bytes = $query->getConnection()->query()->fromSub(clone $query, 'mcp_source')
            ->selectRaw('COALESCE(SUM('.implode(' + ', $terms).'), 0) AS source_bytes')->first()->source_bytes;
        if ((int) $bytes > $this->limits->maxSourceBytes) {
            throw new ContractViolation(ErrorCode::Limit);
        }

        return $query->get();
    }

    private function bounded(Builder $query, string $driver, int $max, int &$remaining, ?int $perParent = null): Collection
    {
        $limited = (clone $query)->limit($max + 1);
        $summary = $query->getConnection()->query()->fromSub(clone $limited, 'mcp_source')
            ->selectRaw('COUNT(*) AS source_count, COALESCE(SUM('.$this->bytes($driver, 'metadata').'), 0) AS source_bytes, MAX(invalid_keys) AS invalid_keys')->first();
        if ((int) $summary->source_count > $max || (int) $summary->source_bytes > $remaining) {
            throw new ContractViolation(ErrorCode::Limit);
        }
        if ((int) $summary->invalid_keys !== 0) {
            throw new ContractViolation(ErrorCode::InvalidOutput);
        }
        if ($perParent !== null && $query->getConnection()->query()->fromSub(clone $limited, 'mcp_source')
            ->select('parent_position')->groupBy('parent_position')->havingRaw('COUNT(*) > ?', [$perParent])->exists()) {
            throw new ContractViolation(ErrorCode::Limit);
        }
        $remaining -= (int) $summary->source_bytes;

        return $limited->get();
    }

    private function roots(Form $form, string $driver): Builder
    {
        $value = $this->arrayValue($driver, $this->document($driver, 'source.properties'));

        return $form->getConnection()->table('forms as source')
            ->crossJoin(new Expression($this->elements($driver, $value, 'root')))->where('source.id', $form->id);
    }

    private function driver(Connection $connection): string
    {
        return in_array($connection->getDriverName(), ['pgsql', 'sqlite'], true)
            ? $connection->getDriverName() : throw McpRuntimeFailure::unavailable();
    }

    private function metadata(string $driver, string $value): string
    {
        $keys = implode(', ', array_map(static fn (string $key): string => "'$key'", self::FIELD_KEYS));
        if ($driver === 'pgsql') {
            return "(SELECT COALESCE(jsonb_object_agg(member.key, member.value), '{}'::jsonb) FROM jsonb_each($value) AS member WHERE member.key IN ($keys))";
        }

        return "(SELECT json_group_object(member.key, json(CASE member.type WHEN 'text' THEN json_quote(member.value) WHEN 'true' THEN 'true' WHEN 'false' THEN 'false' WHEN 'null' THEN 'null' ELSE member.value END)) FROM json_each($value) AS member WHERE member.key IN ($keys))";
    }

    private function notSecret(string $driver, string $value): string
    {
        if ($driver === 'sqlite') {
            return "NOT EXISTS (SELECT 1 FROM json_each($value) AS flag WHERE (flag.key = 'secret_input' AND flag.type = 'true') OR (flag.key = 'type' AND flag.type = 'text' AND flag.value = 'password'))";
        }
        $secret = $this->json($driver, $value, 'secret_input')." = 'true'::jsonb";

        return 'NOT (COALESCE('.$secret.', FALSE) OR COALESCE('.$this->text($driver, $value, 'type')." = 'password', FALSE))";
    }

    private function ambiguousKeys(string $driver, string $value): string
    {
        if ($driver === 'pgsql') {
            return '0';
        }
        $keys = implode(', ', array_map(static fn (string $key): string => "'$key'", self::FIELD_KEYS));

        // PostgreSQL jsonb canonicalizes keys; SQLite must not silently choose an earlier duplicate.
        return "(SELECT CASE WHEN COUNT(*) > COUNT(DISTINCT member.key) THEN 1 ELSE 0 END FROM json_each($value) AS member WHERE member.key IN ($keys))";
    }

    private function elements(string $driver, string $value, string $alias): string
    {
        return $driver === 'pgsql' ? "jsonb_array_elements($value) WITH ORDINALITY AS $alias(value, position)" : "json_each($value) AS $alias";
    }

    private function node(string $driver, string $alias): string
    {
        return $driver === 'pgsql' ? "CASE WHEN jsonb_typeof($alias.value) = 'object' THEN $alias.value ELSE '{}'::jsonb END" : "CASE WHEN $alias.type = 'object' THEN $alias.value ELSE '{}' END";
    }

    private function position(string $driver, string $alias): string
    {
        return $driver === 'pgsql' ? "$alias.position" : "CAST($alias.key AS INTEGER)";
    }

    private function document(string $driver, string $column): string
    {
        return $driver === 'pgsql' ? "($column)::jsonb" : $column;
    }

    private function json(string $driver, string $value, string $key): string
    {
        return "($value ".($driver === 'pgsql' ? "-> '$key'" : "-> '$.$key'").')';
    }

    private function text(string $driver, string $value, string $key): string
    {
        return $driver === 'pgsql' ? "($value ->> '$key')" : "json_extract($value, '$.$key')";
    }

    private function jsonType(string $driver, string $value): string
    {
        return $driver === 'pgsql' ? "jsonb_typeof($value)" : "CASE WHEN json_valid($value) THEN json_type($value) WHEN $value IS NULL THEN NULL ELSE 'invalid' END";
    }

    private function arrayValue(string $driver, string $value): string
    {
        return 'CASE WHEN '.$this->jsonType($driver, $value)." = 'array' THEN $value ELSE ".($driver === 'pgsql' ? "'[]'::jsonb" : "'[]'").' END';
    }

    private function bytes(string $driver, string $value): string
    {
        return $driver === 'pgsql' ? "octet_length(CAST($value AS text))" : "length(CAST($value AS BLOB))";
    }

    private function decode(string $json): array
    {
        try {
            return json_decode($json, true, 16, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            throw new ContractViolation(ErrorCode::InvalidOutput);
        }
    }
}
