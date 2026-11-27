<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Jobs\Form\RevertBulkFormChangeJob;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Auth\CurrentActor;
use App\Service\Forms\BulkFormJobStatus;
use App\Service\Forms\BulkFormReverter;
use App\Service\Forms\FormRevision;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

/**
 * Formy — reverse a bulk change across a workspace.
 *
 * The last step of the find & replace story, and the one that makes the rest of
 * it safe to use on an archive somebody depends on. Undo is driven entirely
 * from the snapshots in the database rather than from the job record in the
 * cache, so a run stays reversible long after the progress bar that reported it
 * has expired — which is exactly when somebody notices the change was wrong.
 */
class FormBulkUndoController extends Controller
{
    public function __construct()
    {
        $this->middleware('auth');
    }

    /**
     * How much of a run can still be put back, without putting any of it back.
     */
    public function preview(Request $request, Workspace $workspace, BulkFormReverter $reverter): JsonResponse
    {
        $this->authorize('ownsWorkspace', $workspace);

        $batchId = $this->validated($request);

        return $this->success($reverter->preview($workspace, $batchId, $request->user()));
    }

    public function store(Request $request, Workspace $workspace, BulkFormReverter $reverter): JsonResponse
    {
        $this->authorize('ownsWorkspace', $workspace);

        $batchId = $this->validated($request);

        $user = $this->currentUser();

        if ($user === null) {
            return $this->error(['message' => trans('messages.workspace.unauthenticated')], 401);
        }

        $expected = FormRevision::selection($request);
        $forms = $workspace->forms()->whereIn('id', array_keys($expected))->get();
        abort_unless($forms->count() === count($expected), 404, trans('messages.form.not_found'));
        foreach ($forms as $form) {
            $this->authorize('update', $form);
        }
        $total = count($expected);

        if ($total === 0) {
            return $this->error(['message' => trans('messages.form.bulk_undo_nothing')], 404);
        }

        $jobId = BulkFormJobStatus::newJobId();

        BulkFormJobStatus::queue($jobId, $workspace->id, $user->id, BulkFormJobStatus::TYPE_UNDO, $total);

        RevertBulkFormChangeJob::dispatch($workspace, $jobId, $user->id, $batchId, $expected);

        return $this->success([
            'job_id' => $jobId,
            'total' => $total,
            'message' => trans('messages.form.bulk_undo_queued'),
        ]);
    }

    public function status(Request $request, Workspace $workspace, string $jobId): JsonResponse
    {
        $this->authorize('ownsWorkspace', $workspace);

        $user = $this->currentUser();

        if ($user === null) {
            return $this->error(['message' => trans('messages.workspace.unauthenticated')], 401);
        }

        $record = BulkFormJobStatus::getFor($jobId, $workspace->id, $user->id);

        if ($record === null) {
            return $this->error(['message' => trans('messages.form.bulk_undo_job_missing')], 404);
        }

        return $this->success(['job' => $record]);
    }

    private function validated(Request $request): string
    {
        return $request->validate([
            'batch_id' => ['required', 'string', 'max:100'],
        ])['batch_id'];
    }

    private function currentUser(): ?User
    {
        $actorUser = app(CurrentActor::class)->user();

        if ($actorUser instanceof User) {
            return $actorUser;
        }

        $authUser = Auth::user();

        return $authUser instanceof User ? $authUser : null;
    }
}
