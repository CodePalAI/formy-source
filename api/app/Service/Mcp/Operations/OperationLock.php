<?php

namespace App\Service\Mcp\Operations;

use App\Models\Mcp\McpConnection;
use App\Models\Mcp\McpOperation;
use App\Service\Auth\UserAuthorizationLock;
use Closure;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\DB;

/** Internal state/retention lock only. It never authorizes domain effects or disclosure. */
final class OperationLock
{
    public function __construct(private UserAuthorizationLock $actors, private OperationRecordLocks $records)
    {
    }

    public function run(McpOperation $snapshot, Closure $callback): mixed
    {
        return DB::transaction(function () use ($snapshot, $callback): mixed {
            if ($snapshot->user_id !== null) {
                try {
                    $this->actors->acquire($snapshot->user_id);
                } catch (ModelNotFoundException) {
                    // Actor deletion must not prevent internal cancellation or privacy cleanup.
                }
            }
            McpConnection::query()->whereKey($snapshot->connection_id)->lockForUpdate()->first();
            $ids = $snapshot->subject_operation_id === null ? [$snapshot->id] : [$snapshot->id, $snapshot->subject_operation_id];
            $operation = $this->records->acquire($ids)->get($snapshot->id);
            if ($operation === null) {
                throw new OperationException(OperationFailure::NotFound);
            }
            if ($operation->subject_operation_id !== $snapshot->subject_operation_id) {
                throw new OperationException(OperationFailure::InvalidState);
            }
            $this->records->related($ids);

            return $callback($operation);
        });
    }
}
