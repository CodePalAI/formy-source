<?php

namespace App\Service\Mcp\Operations;

use App\Models\Mcp\McpApproval;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpOperation;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class OperationRecordLocks
{
    /** @param list<string> $ids Existing source/control IDs only, never a future command ID. */
    public function acquire(array $ids): Collection
    {
        if (DB::transactionLevel() < 1 || ! array_is_list($ids) || count($ids) < 1 || count($ids) > 2
            || count(array_unique($ids)) !== count($ids)
            || array_filter($ids, static fn ($id) => ! is_string($id) || ! Str::isUuid($id)) !== []) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        sort($ids, SORT_STRING);
        return McpOperation::query()->whereKey($ids)->orderBy('id')->lockForUpdate()->get()->keyBy('id');
    }

    /** Ledger rows have already been locked and both discovery snapshots rechecked. */
    public function related(array $ids): void
    {
        if (DB::transactionLevel() < 1 || count($ids) < 1 || count($ids) > 2) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        McpApproval::query()->whereIn('operation_id', $ids)->orderBy('operation_id')->lockForUpdate()->get();
        McpExecutionGrant::query()->whereIn('operation_id', $ids)->orderBy('operation_id')->lockForUpdate()->get();
    }
}
