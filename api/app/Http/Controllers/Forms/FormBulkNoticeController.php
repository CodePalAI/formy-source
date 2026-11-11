<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Jobs\Form\BulkAddFormNoticeJob;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Auth\CurrentActor;
use App\Service\Forms\BulkFormJobStatus;
use App\Service\Forms\FormNoticeAppender;
use App\Service\Forms\FormRevision;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\Rule;

/**
 * Formy — add one standing notice to every form in a workspace.
 *
 * The sibling of {@see FormBulkTextReplaceController}, and deliberately the same
 * shape: a synchronous read-only preview, then a queued write that hands back a
 * job id to poll. The preview answers a different question, though. Replace asks
 * "what will change"; this asks "which forms do not already say this", which is
 * what makes the run safe to repeat after a partial failure.
 */
class FormBulkNoticeController extends Controller
{
    /** Forms described individually in a preview response. */
    public const PREVIEW_SAMPLE_LIMIT = 50;

    /** Forms read per chunk while scanning. */
    private const SCAN_CHUNK = 100;

    public function __construct()
    {
        $this->middleware('auth');
    }

    public function preview(Request $request, Workspace $workspace, FormNoticeAppender $appender): JsonResponse
    {
        $this->authorize('ownsWorkspace', $workspace);

        $data = $this->validated($request);

        $query = $this->scopedQuery($workspace, $data);

        $totalForms = (clone $query)->count();
        abort_if($totalForms > FormRevision::MAX_SELECTION, 422, trans('messages.form.bulk_revision_scope_too_large'));
        $willChange = 0;
        $alreadyPresent = 0;
        $sample = [];
        $revisions = [];

        $query->chunkById(self::SCAN_CHUNK, function ($forms) use (
            $appender,
            $data,
            &$willChange,
            &$alreadyPresent,
            &$sample,
            &$revisions,
        ) {
            foreach ($forms as $form) {
                $this->authorize('update', $form);
                $revisions[$form->id] = $form->definition_revision;
                $accepts = $appender->accepts($form, $data['content']);

                if ($accepts) {
                    $willChange++;
                } else {
                    $alreadyPresent++;
                }

                if (count($sample) < self::PREVIEW_SAMPLE_LIMIT) {
                    $sample[] = [
                        'id' => $form->id,
                        'title' => $form->title,
                        'will_change' => $accepts,
                    ];
                }
            }
        });

        return $this->success([
            'total_forms' => $totalForms,
            'will_change' => $willChange,
            'already_present' => $alreadyPresent,
            'sample' => $sample,
            'expected_revisions' => (object) $revisions,
            'sample_truncated' => $totalForms > count($sample),
        ]);
    }

    public function store(Request $request, Workspace $workspace): JsonResponse
    {
        $this->authorize('ownsWorkspace', $workspace);

        $data = $this->validated($request);

        $user = $this->currentUser();

        if ($user === null) {
            return $this->error(['message' => trans('messages.workspace.unauthenticated')], 401);
        }

        $expected = FormRevision::selection($request);
        $forms = $this->scopedQuery($workspace, $data)->whereIn('id', array_keys($expected))->get();
        abort_unless($forms->count() === count($expected), 404, trans('messages.form.not_found'));
        foreach ($forms as $form) {
            $this->authorize('update', $form);
        }
        $total = $forms->count();

        $jobId = BulkFormJobStatus::newJobId();

        BulkFormJobStatus::queue($jobId, $workspace->id, $user->id, BulkFormJobStatus::TYPE_NOTICE, $total);

        BulkAddFormNoticeJob::dispatch(
            $workspace,
            $jobId,
            $user->id,
            $data['content'],
            $data['position'],
            $expected,
        );

        return $this->success([
            'job_id' => $jobId,
            'total' => $total,
            'message' => trans('messages.form.bulk_notice_queued'),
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
            return $this->error(['message' => trans('messages.form.bulk_notice_job_missing')], 404);
        }

        return $this->success(['job' => $record]);
    }

    /**
     * @return array{content:string, position:string, scope:string, ids:array}
     */
    private function validated(Request $request): array
    {
        $data = $request->validate([
            'content' => ['required', 'string', 'min:1', 'max:' . FormNoticeAppender::MAX_CONTENT_LENGTH],
            'position' => ['required', 'string', Rule::in(FormNoticeAppender::POSITIONS)],
            'scope' => ['required', 'string', Rule::in(['selected', 'workspace'])],
            'ids' => ['required_if:scope,selected', 'array', 'min:1', 'max:2000'],
            'ids.*' => ['integer'],
        ]);

        return [
            'content' => $data['content'],
            'position' => $data['position'],
            'scope' => $data['scope'],
            'ids' => $data['ids'] ?? [],
        ];
    }

    private function scopedQuery(Workspace $workspace, array $data)
    {
        $query = $workspace->forms()->getQuery();

        if ($data['scope'] === 'selected') {
            $query->whereIn('id', $data['ids']);
        }

        return $query;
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
