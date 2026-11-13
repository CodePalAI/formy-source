<?php

namespace App\Service\Mcp\Clients;

use App\Service\Mcp\Auth\McpOAuthException;
use Closure;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

final class McpClientDatabaseBudget
{
    public function transaction(Closure $callback, ?McpMetadataDeadline $deadline = null): mixed
    {
        $connection = DB::connection();
        if (! in_array($connection->getDriverName(), ['pgsql', 'sqlite'], true)) {
            throw new McpOAuthException('server_error', 503);
        }
        try {
            return $connection->transaction(function () use ($connection, $callback, $deadline) {
                if ($connection->getDriverName() === 'sqlite') {
                    return $callback();
                }
                $milliseconds = $deadline?->remainingMilliseconds(1000) ?? 1000;
                $previous = $connection->selectOne("SELECT
                    current_setting('lock_timeout') AS lock_setting,
                    current_setting('statement_timeout') AS statement_setting,
                    (SELECT setting::integer FROM pg_settings WHERE name = 'lock_timeout') AS lock_ms,
                    (SELECT setting::integer FROM pg_settings WHERE name = 'statement_timeout') AS statement_ms");
                $lock = $previous->lock_ms > 0 ? min($milliseconds, $previous->lock_ms) : $milliseconds;
                $statement = $previous->statement_ms > 0 ? min($milliseconds, $previous->statement_ms) : $milliseconds;
                $connection->select("SELECT set_config('lock_timeout', ?, true), set_config('statement_timeout', ?, true)", [
                    $lock.'ms', $statement.'ms',
                ]);
                $result = $callback();
                $deadline?->remainingMilliseconds();
                $connection->select("SELECT set_config('lock_timeout', ?, true), set_config('statement_timeout', ?, true)", [
                    $previous->lock_setting, $previous->statement_setting,
                ]);

                return $result;
            });
        } catch (QueryException $exception) {
            // A rollback/savepoint rollback restores transaction-local settings on failure.
            if (in_array($exception->errorInfo[0] ?? null, ['55P03', '57014', '40001', '40P01'], true)) {
                throw new McpOAuthException('server_error', 503);
            }
            throw $exception;
        }
    }
}
