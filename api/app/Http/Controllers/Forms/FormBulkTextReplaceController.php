<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Jobs\Form\BulkReplaceFormTextJob;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Forms\BulkFormJobStatus;
use App\Service\Forms\FormTextReplacer;
use App\Service\Forms\FormRevision;
use App\Service\Auth\CurrentActor;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\Rule;

/**
 * Formy — find & replace across every form in a workspace.
 *
 * The preview is the point of this controller. Rewriting text in hundreds of
 * forms at once is the kind of action people are right to be nervous about, so
 * nothing is written until the user has seen the matches in context and asked
 * for them a second time. `preview` is read-only and synchronous; `store`
 * queues the write and hands back a job id to poll.
 */
class FormBulkTextReplaceController extends Controller
{
    /**
     * Forms described individually in a preview response.
     *
     * The counts above this are still exact — only the per-form detail is
     * sampled. A list of six hundred rows is not a thing anyone reads, and
     * building it costs a response big enough to be its own problem.
     */
    public const PREVIEW_SAMPLE_LIMIT = 50;

    /** Snippets shown per sampled form. */
    public const PREVIEW_SNIPPETS_PER_FORM = 3;

    /** Forms read per chunk while scanning. */
    private const SCAN_CHUNK = 100;

    public function __construct()
    {
        $this->middleware('auth');
    }

    public function preview(Request $request, Workspace $workspace, FormTextReplacer $replacer): JsonResponse
    {
        $this->authorize('ownsWorkspace', $workspace);

        $data = $this->validated($request, requireReplacement: false);

        $query = $this->scopedQuery($workspace, $data);

        $totalForms = (clone $query)->count();
        abort_if($totalForms > FormRevision::MAX_SELECTION, 422, trans('messages.form.bulk_revision_scope_too_large'));
        $matchedForms = 0;
        $totalMatches = 0;
        $sample = [];
        $revisions = [];

        $query->chunkById(self::SCAN_CHUNK, function ($forms) use (
            $replacer,
            $data,
            &$matchedForms,
            &$totalMatches,
            &$sample,
            &$revisions,
        ) {
            foreach ($forms as $form) {
                $this->authorize('update', $form);
                $revisions[$form->id] = $form->definition_revision;
                $result = $replacer->scan(
                    $form,
                    $data['search'],
                    $data['match_case'],
                    count($sample) < self::PREVIEW_SAMPLE_LIMIT ? self::PREVIEW_SNIPPETS_PER_FORM : 0
                );

                if ($result['matches'] === 0) {
                    continue;
                }

                $matchedForms++;
                $totalMatches += $result['matches'];

                if (count($sample) < self::PREVIEW_SAMPLE_LIMIT) {
                    $sample[] = [
                        'id' => $form->id,
                        'title' => $form->title,
                        'matches' => $result['matches'],
                        'snippets' => $result['snippets'],
                    ];
                }
            }
        });

        return $this->success([
            'total_forms' => $totalForms,
            'matched_forms' => $matchedForms,
            'total_matches' => $totalMatches,
            'sample' => $sample,
            'expected_revisions' => (object) $revisions,
            'sample_truncated' => $matchedForms > count($sample),
        ]);
    }

    public function store(Request $request, Workspace $workspace): JsonResponse
    {
        $this->authorize('ownsWorkspace', $workspace);

        $data = $this->validated($request, requireReplacement: true);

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

        // Written before dispatch so a poll that arrives before a worker picks
        // the job up finds a pending record rather than a 404.
        BulkFormJobStatus::queue($jobId, $workspace->id, $user->id, BulkFormJobStatus::TYPE_REPLACE, $total);

        BulkReplaceFormTextJob::dispatch(
            $workspace,
            $jobId,
            $user->id,
            $data['search'],
            $data['replace'],
            $data['match_case'],
            $expected,
        );

        return $this->success([
            'job_id' => $jobId,
            'total' => $total,
            'message' => trans('messages.form.bulk_replace_queued'),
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
            return $this->error(['message' => trans('messages.form.bulk_replace_job_missing')], 404);
        }

        return $this->success(['job' => $record]);
    }

    /**
     * @return array{search:string, replace:string, match_case:bool, scope:string, ids:array}
     */
    private function validated(Request $request, bool $requireReplacement): array
    {
        $rules = [
            'search' => ['required', 'string', 'min:1', 'max:500'],
            'match_case' => ['nullable', 'boolean'],
            'scope' => ['required', 'string', Rule::in(['selected', 'workspace'])],
            'ids' => ['required_if:scope,selected', 'array', 'min:1', 'max:2000'],
            'ids.*' => ['integer'],
        ];

        // `present` rather than `required`: an empty replacement is a deletion,
        // which is a legitimate thing to ask for ("remove this sentence from
        // every form") and must not be rejected as a missing field. `nullable`
        // is what makes that survive `ConvertEmptyStringsToNull`, which turns
        // the submitted `""` into `null` before any rule sees it.
        $rules['replace'] = $requireReplacement
            ? ['present', 'nullable', 'string', 'max:500']
            : ['nullable', 'string', 'max:500'];

        $data = $request->validate($rules);

        return [
            'search' => $data['search'],
            'replace' => (string) ($data['replace'] ?? ''),
            'match_case' => (bool) ($data['match_case'] ?? true),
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
