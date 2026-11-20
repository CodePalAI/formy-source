<?php

namespace App\Service\Reports;

use Illuminate\Support\Facades\DB;
use RuntimeException;

/**
 * Runs a report's reads in one read-only transaction on the default
 * connection, so every figure comes from the same snapshot and any write a
 * report attempts fails in the database instead of changing data.
 *
 * PostgreSQL: REPEATABLE READ, READ ONLY, with a per-statement timeout so a
 * report cannot hold the production database for long. SQLite (the test
 * suite): `PRAGMA query_only`. Any other driver is refused.
 *
 * In production the report runs through infra/prod-readonly/run.sh, which
 * also starts every connection read-only (PGOPTIONS) and sets the session
 * READ ONLY; this is the same guarantee from inside the command, so it holds
 * wherever the command is run.
 */
final class ReadOnlySnapshot
{
    /**
     * @template T
     * @param callable(): T $callback
     * @return T
     */
    public static function run(callable $callback, ?int $statementTimeoutSeconds = null): mixed
    {
        $connection = DB::connection();
        $driver = $connection->getDriverName();
        $timeout = max(1, $statementTimeoutSeconds ?? (int) config('reports.signing.statement_timeout_seconds', 120));

        return match ($driver) {
            'pgsql' => $connection->transaction(function () use ($connection, $callback, $timeout) {
                // Isolation can only be chosen before the first query of the
                // outermost transaction; inside a caller's transaction the
                // access mode can still be narrowed to read-only.
                $connection->statement($connection->transactionLevel() === 1
                    ? 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY'
                    : 'SET TRANSACTION READ ONLY');
                $connection->statement("SET LOCAL statement_timeout = '{$timeout}s'");

                return $callback();
            }),
            'sqlite' => $connection->transaction(function () use ($connection, $callback) {
                $connection->statement('PRAGMA query_only = ON');
                try {
                    return $callback();
                } finally {
                    $connection->statement('PRAGMA query_only = OFF');
                }
            }),
            default => throw new RuntimeException("Reports run only on PostgreSQL or SQLite, not {$driver}."),
        };
    }

    public static function describe(): array
    {
        return match (DB::connection()->getDriverName()) {
            'pgsql' => ['driver' => 'pgsql', 'read_only' => true, 'isolation' => 'repeatable read'],
            'sqlite' => ['driver' => 'sqlite', 'read_only' => true, 'isolation' => 'serializable'],
            default => ['driver' => DB::connection()->getDriverName(), 'read_only' => false],
        };
    }
}
