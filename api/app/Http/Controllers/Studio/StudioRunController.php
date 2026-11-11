<?php

namespace App\Http\Controllers\Studio;

use App\Http\Requests\Studio\PreviewStudioRunRequest;
use App\Http\Requests\Studio\StartStudioRunRequest;
use App\Http\Requests\Studio\StoreStudioRunRequest;
use App\Http\Requests\Studio\UpdateStudioPlanRequest;
use App\Http\Resources\Studio\StudioRunItemResource;
use App\Http\Resources\Studio\StudioRunOccurrenceResource;
use App\Http\Resources\Studio\StudioRunResource;
use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunItem;
use App\Models\Studio\StudioRunOccurrence;
use App\Models\Workspace;
use App\Service\Studio\StudioAudit;
use App\Service\Studio\StudioOccurrences;
use App\Service\Studio\StudioReasonCodes;
use App\Service\Studio\StudioReview;
use App\Service\Studio\StudioRunService;
use App\Service\Studio\StudioWatchdog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Runs: a request, its plan, the occurrence review, the preview, the run
 * itself with progress, and the run-wide review actions.
 */
class StudioRunController extends StudioController
{
    public function __construct(private StudioRunService $runs)
    {
    }

    public function index(Request $request, Workspace $workspace)
    {
        $runs = StudioRun::forWorkspace($workspace)
            ->whereNull('hidden_at')
            ->with('creator:id,name')
            ->latest()
            ->orderByDesc('id')
            ->paginate(min(50, max(1, (int) $request->integer('per_page', 20))));

        return StudioRunResource::collection($runs);
    }

    public function store(StoreStudioRunRequest $request, Workspace $workspace): JsonResponse
    {
        $run = $this->runs->create(
            $workspace,
            $this->user($request),
            (string) $request->input('instruction'),
            $request->documentIds(),
            $request->filter(),
        );

        return response()->json(['run' => $this->detail($run, $request)], 201);
    }

    public function show(Request $request, Workspace $workspace, string $run, StudioWatchdog $watchdog): JsonResponse
    {
        $run = $this->run($workspace, $run);
        $watchdog->sweep($run);

        return response()->json(['run' => $this->detail($run->fresh(), $request)]);
    }

    public function updatePlan(UpdateStudioPlanRequest $request, Workspace $workspace, string $run): JsonResponse
    {
        $run = $this->runs->updatePlan(
            $this->run($workspace, $run),
            $request->rulePatches(),
            $request->answers(),
            $request->decisions(),
            $request->acceptSuggestions(),
        );

        return response()->json(['run' => $this->detail($run, $request)]);
    }

    /**
     * The occurrences that need judgment, with the model's suggestion and the
     * person's decision. Filter by context class or by decision
     * (`replace`, `keep`, `undecided`).
     */
    public function occurrences(Request $request, Workspace $workspace, string $run, StudioOccurrences $occurrences)
    {
        $run = $this->run($workspace, $run);
        $data = $request->validate([
            'class' => ['nullable', Rule::in(StudioRunOccurrence::CLASSES)],
            'decision' => ['nullable', Rule::in(['replace', 'keep', 'undecided'])],
            'document_id' => ['nullable', 'string', 'uuid'],
            'rule_id' => ['nullable', 'string', 'max:16'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:200'],
        ]);

        $query = StudioRunOccurrence::query()->where('run_id', $run->id)->with('document:id,title,form_code');

        if (isset($data['class'])) {
            $query->where('context_class', $data['class']);
        }
        if (($data['decision'] ?? null) === 'undecided') {
            $query->whereNull('decision')->where('protected', false);
        } elseif (isset($data['decision'])) {
            $query->where('decision', $data['decision']);
        }
        if (isset($data['document_id'])) {
            $query->where('document_id', $data['document_id']);
        }
        if (isset($data['rule_id'])) {
            $query->where('rule_id', $data['rule_id']);
        }

        $page = $query->orderBy('protected')->orderBy('document_id')->orderBy('ordinal')->orderBy('id')
            ->paginate((int) ($data['per_page'] ?? 50));

        return StudioRunOccurrenceResource::collection($page)->additional([
            'summary' => $occurrences->summary($run),
            'status' => $run->occurrences_status,
        ]);
    }

    public function preview(PreviewStudioRunRequest $request, Workspace $workspace, string $run): JsonResponse
    {
        $run = $this->runs->preview($this->run($workspace, $run), $request->documentIds());

        return response()->json(['run' => $this->detail($run, $request)], 202);
    }

    public function start(StartStudioRunRequest $request, Workspace $workspace, string $run): JsonResponse
    {
        $run = $this->runs->start(
            $this->run($workspace, $run),
            $this->user($request),
            $request->boolean('notify_email'),
            $request->boolean('auto_approve_green'),
            $request->input('plan_hash'),
            (array) $request->input('answers', []),
        );

        return response()->json(['run' => $this->detail($run, $request)], 202);
    }

    /** Cheap enough to poll every couple of seconds: two aggregates and twenty rows. */
    public function progress(Request $request, Workspace $workspace, string $run, StudioWatchdog $watchdog): JsonResponse
    {
        $run = $this->run($workspace, $run);
        // Polling is what notices a worker that died: its document is graded
        // red and a run with nothing left to do is closed, every time.
        $watchdog->sweep($run);
        $run->refresh();
        $counts = $this->runs->counts($run);

        $recent = $run->items()->execution()
            ->whereNotNull('finished_at')
            ->with('document.currentVersion')
            ->orderByDesc('finished_at')
            ->orderByDesc('id')
            ->limit(20)
            ->get();

        return response()->json([
            'id' => $run->id,
            'status' => $run->status,
            'counts' => $counts,
            'progress' => $counts['total'] > 0 ? (int) floor($counts['done'] * 100 / $counts['total']) : 0,
            'eta_seconds' => $this->runs->eta($run, $counts),
            'started_at' => optional($run->started_at)->toIso8601String(),
            'finished_at' => optional($run->finished_at)->toIso8601String(),
            'recent' => $recent->map(fn (StudioRunItem $item) => (new StudioRunItemResource($item))->withoutPages()->resolve($request))->values(),
        ]);
    }

    public function items(Request $request, Workspace $workspace, string $run)
    {
        $run = $this->run($workspace, $run);
        $data = $request->validate([
            'grade' => ['nullable', Rule::in(['green', 'yellow', 'red'])],
            'status' => ['nullable', Rule::in([...StudioRunItem::DONE_STATUSES, StudioRunItem::STATUS_PENDING, StudioRunItem::STATUS_PROCESSING])],
            'reason' => ['nullable', Rule::in(StudioReasonCodes::BUCKETS)],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);

        $query = $run->items()->execution()->with('document.currentVersion');

        if (isset($data['grade'])) {
            $query->where('grade', $data['grade']);
        }
        if (isset($data['status'])) {
            $query->where('status', $data['status']);
        }
        if (isset($data['reason'])) {
            $query->withReason($data['reason']);
        }

        $items = $query->orderByRaw('finished_at IS NULL')->orderByDesc('finished_at')->orderBy('id')
            ->paginate((int) ($data['per_page'] ?? 25));

        return StudioRunItemResource::collection($items);
    }

    public function retryFailed(Request $request, Workspace $workspace, string $run): JsonResponse
    {
        $run = $this->runs->retryFailed($this->run($workspace, $run));

        return response()->json(['run' => $this->detail($run, $request), 'message' => trans('studio.run.retrying')], 202);
    }

    public function cancel(Request $request, Workspace $workspace, string $run): JsonResponse
    {
        $run = $this->runs->cancel($this->run($workspace, $run));

        return response()->json(['run' => $this->detail($run, $request), 'message' => trans('studio.run.cancelled')]);
    }

    public function approveGreen(Request $request, Workspace $workspace, string $run, StudioReview $review): JsonResponse
    {
        $run = $this->run($workspace, $run);
        $result = $review->approveGreen($run, $user = $this->user($request));
        $this->runs->refreshCounts($run);

        StudioAudit::record(StudioAudit::ITEM_APPROVED, $workspace->id, $user, $run, [
            'run_id' => $run->id,
            'bulk' => 'green',
            'approved' => $result['approved'],
        ]);

        return response()->json([
            'approved' => $result['approved'],
            'conflicts' => $result['conflicts'],
            'run' => $this->detail($run->fresh(), $request),
        ]);
    }

    public function rollback(Request $request, Workspace $workspace, string $run, StudioReview $review): JsonResponse
    {
        $run = $this->run($workspace, $run);
        abort_unless(
            in_array($run->status, [StudioRun::STATUS_COMPLETED, StudioRun::STATUS_COMPLETED_WITH_ISSUES, StudioRun::STATUS_CANCELLED], true),
            409,
            trans('studio.run.rollback_not_allowed'),
        );
        // A cancelled run's documents already being worked on finish after it: undone before
        // they do, they would come back reviewable in a run that says it was undone.
        abort_if(
            $run->items()->execution()->whereIn('status', [StudioRunItem::STATUS_PENDING, StudioRunItem::STATUS_PROCESSING])->exists(),
            409,
            trans('studio.run.rollback_processing'),
        );

        $result = $review->rollbackRun($run, $user = $this->user($request));
        $this->runs->refreshCounts($run->fresh());

        StudioAudit::record(StudioAudit::RUN_ROLLED_BACK, $workspace->id, $user, $run, [
            'run_id' => $run->id,
            'restored' => $result['restored'],
            'conflicts' => count($result['conflicts']),
        ]);

        return response()->json([
            'run' => $this->detail($run->fresh(), $request),
            'restored' => $result['restored'],
            'conflicts' => $result['conflicts'],
            'message' => trans('studio.run.rolled_back'),
        ]);
    }

    private function detail(StudioRun $run, Request $request): array
    {
        $run->loadMissing('creator:id,name');

        return (new StudioRunResource($run))->withDetail()->resolve($request);
    }
}
