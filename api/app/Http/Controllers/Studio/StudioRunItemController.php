<?php

namespace App\Http\Controllers\Studio;

use App\Http\Resources\Studio\StudioRunItemResource;
use App\Models\Workspace;
use App\Service\Studio\StudioAudit;
use App\Service\Studio\StudioReview;
use App\Service\Studio\StudioRunService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Per-document decisions on a run's results.
 */
class StudioRunItemController extends StudioController
{
    public function __construct(private StudioReview $review, private StudioRunService $runs)
    {
    }

    public function approve(Request $request, Workspace $workspace, string $run, string $item): JsonResponse
    {
        return $this->decide($request, $workspace, $run, $item, true);
    }

    public function reject(Request $request, Workspace $workspace, string $run, string $item): JsonResponse
    {
        return $this->decide($request, $workspace, $run, $item, false);
    }

    private function decide(Request $request, Workspace $workspace, string $runId, string $itemId, bool $approve): JsonResponse
    {
        $run = $this->run($workspace, $runId);
        $item = $this->item($run, $itemId);
        $user = $this->user($request);

        $conflict = $approve ? $this->review->approve($item, $user) : $this->review->reject($item, $user);

        if ($conflict !== null) {
            return response()->json([
                'message' => trans('studio.run.' . $conflict),
                'code' => $conflict,
            ], 409);
        }

        $this->runs->refreshCounts($run);

        StudioAudit::record($approve ? StudioAudit::ITEM_APPROVED : StudioAudit::ITEM_REJECTED, $workspace->id, $user, $item->document, [
            'run_id' => $run->id,
            'item_id' => $item->id,
            'document_id' => $item->document_id,
            'result_version_id' => $item->result_version_id,
        ]);

        $item = $item->fresh(['document.currentVersion']);

        return response()->json([
            'item' => (new StudioRunItemResource($item))->resolve($request),
            'counts' => $this->runs->counts($run),
        ]);
    }
}
