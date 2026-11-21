<?php

namespace App\Service\Forms\Submissions\Files;

use App\Models\Forms\SubmissionFileObject;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementScope;
use Closure;
use Illuminate\Support\Facades\DB;

final class SubmissionFileAccounting
{
    public function live(
        NativeEntitlementScope $scope,
        int $workspaceId,
        array $objectIds,
        string $backend,
        SubmissionFileStripes $stripes,
        Closure $work,
    ): mixed {
        if (app(NativeEntitlementRoots::class)->active(
            new EntitlementReadSet(EntitlementProfile::SubmissionQuota, [$workspaceId]),
        ) !== $scope) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }

        return $this->locked([$workspaceId], $objectIds, $backend, $stripes, true, $work);
    }

    /** Rootless erasure owns only the durable suffix, including after parent removal. */
    public function maintenance(array $objectIds, string $backend, SubmissionFileStripes $stripes, Closure $work): mixed
    {
        SubmissionFileStripes::assertOutside();
        if ($objectIds === [] || count($objectIds) > 100) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }
        $workspaces = SubmissionFileObject::whereKey($objectIds)->distinct()->pluck('workspace_id')->all();

        return DB::transaction(fn () => $this->locked($workspaces, $objectIds, $backend, $stripes, false, $work));
    }

    private function locked(array $workspaceIds, array $objectIds, string $backend, SubmissionFileStripes $stripes, bool $createBudget, Closure $work): mixed
    {
        if (DB::transactionLevel() < 1 || count($objectIds) > 100 || !preg_match('/\A[a-f0-9]{64}\z/', $backend)
            || !hash_equals($stripes->backendBinding(), $backend)) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
        }
        foreach ($objectIds as $id) {
            $stripes->assertHeld($id);
        }
        $global = DB::table('submission_file_capacity')->where('id', 1)->lockForUpdate()->first();
        if ($global === null) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
        }
        if ($global->backend_binding === null && $createBudget) {
            DB::table('submission_file_capacity')->where('id', 1)->update(['backend_binding' => $backend]);
            $global->backend_binding = $backend;
        }
        if ($global->backend_binding !== $backend) {
            throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
        }
        $workspaceIds = array_values(array_unique($workspaceIds));
        sort($workspaceIds, SORT_NUMERIC);
        $budgets = [];
        foreach ($workspaceIds as $id) {
            if ($createBudget) {
                DB::table('submission_file_budgets')->insertOrIgnore(['workspace_id' => $id]);
            }
            $budget = DB::table('submission_file_budgets')->where('workspace_id', $id)->lockForUpdate()->first();
            if ($budget === null) {
                throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
            }
            $budgets[$id] = $budget;
        }
        sort($objectIds, SORT_STRING);
        $objects = SubmissionFileObject::whereKey($objectIds)->orderBy('id')->lockForUpdate()->get()->keyBy('id');
        if ($objects->count() !== count($objectIds)) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidPrepared);
        }
        foreach ($objects as $object) {
            if (!isset($budgets[$object->workspace_id]) || $object->backend_binding !== $backend) {
                throw new SubmissionFileException(SubmissionFileFailure::Tampered);
            }
        }
        $session = new SubmissionFileBudgetSession(DB::connection(), $global, $budgets, $objects->all(), $stripes);
        try {
            return $work($session);
        } finally {
            $session->close();
        }
    }
}
