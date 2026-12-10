<?php

namespace App\Service\Database;

use Illuminate\Database\DatabaseManager;

/**
 * Remembers which tables and columns exist for the length of one request or
 * queue job (a scoped binding), so readiness probes that run once per tool
 * stop sending the same catalogue query to PostgreSQL again and again.
 *
 * Answers are the schema builder's own, cached by connection and table. The
 * schema never changes under a serving process: production runs migrations in
 * the new task before it takes traffic, PHP-FPM starts every request with a new
 * container, and the queue worker drops scoped instances before each job. A
 * migration run in the same process (artisan migrate, a test) flushes it.
 */
final class SchemaPresence
{
    /** @var array<string, bool> */
    private array $tables = [];

    /** @var array<string, list<string>> */
    private array $columns = [];

    public function __construct(private readonly DatabaseManager $database)
    {
    }

    public function hasTable(string $table, ?string $connection = null): bool
    {
        $database = $this->database->connection($connection);

        return $this->tables[$database->getName()."\0".$table] ??= $database->getSchemaBuilder()->hasTable($table);
    }

    /** Same comparison as the schema builder's hasColumn(): case-insensitive. */
    public function hasColumn(string $table, string $column, ?string $connection = null): bool
    {
        $database = $this->database->connection($connection);
        $columns = $this->columns[$database->getName()."\0".$table]
            ??= array_map(strtolower(...), $database->getSchemaBuilder()->getColumnListing($table));

        return in_array(strtolower($column), $columns, true);
    }

    public function flush(): void
    {
        $this->tables = [];
        $this->columns = [];
    }
}
