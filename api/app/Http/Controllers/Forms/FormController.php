<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Http\Requests\StoreFormRequest;
use App\Http\Requests\UpdateFormRequest;
use App\Http\Requests\UploadAssetRequest;
use App\Http\Resources\FormListResource;
use App\Http\Resources\FormResource;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Forms\Form;
use App\Models\Forms\FormStatistic;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormView;
use App\Models\Forms\PdfTemplate;
use App\Models\User;
use App\Models\Workspace;
use App\Notifications\Forms\MobileEditorEmail;
use App\Service\Auth\CurrentActor;
use App\Service\Auth\EmailVerificationGate;
use App\Service\Forms\EmailFieldSubmissionCopyService;
use App\Service\Forms\FormCleaner;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\FormLifecycleOperations;
use App\Service\Forms\FormRevision;
use App\Service\Forms\FormIntegrationDuplicator;
use App\Service\Forms\FormVersionSnapshotter;
use App\Service\Forms\RepeaterArchivist;
use App\Service\Payments\PaymentBlock;
use App\Service\Plans\PlanPolicy;
use App\Service\Plans\SignedAllowance;
use App\Service\Privacy\FormPrivacyPolicy;
use App\Service\Storage\FileUploadPathService;
use App\Service\Storage\ImageMetadataStripper;
use App\Service\Storage\StorageFileNameParser;
use App\Service\Storage\UploadSecurityService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\Mime\MimeTypes;

class FormController extends Controller
{
    public const ASSETS_UPLOAD_PATH = 'assets/forms';


    /**
     * Supported status tabs for the Phase 4 dashboard grid.
     *
     * Kept in sync with `MvpDashboardFormController::VISIBILITY_TABS` so both
     * the MVP dashboard (`/open/dashboard/forms`) and the workspace-scoped
     * dashboard (`/open/workspaces/{id}/forms`) speak the same tab vocabulary.
     */
    public const VISIBILITY_TABS = ['all', 'public', 'draft'];

    /**
     * Sort modes accepted by the dashboard list. `recent` (last updated) is
     * the default and matches the legacy ordering. Kept in sync with
     * `MvpDashboardFormController::SORT_OPTIONS`.
     */
    public const SORT_OPTIONS = ['recent', 'created', 'submissions'];

    private FormCleaner $formCleaner;

    public function __construct(
        private readonly EmailFieldSubmissionCopyService $submissionCopyService
    ) {
        $this->middleware('auth', ['except' => ['uploadAsset']]);
        $this->formCleaner = new FormCleaner();
    }

    public function index(Request $request, Workspace $workspace)
    {
        $this->authorize('ownsWorkspace', $workspace);
        $this->authorize('viewAny', Form::class);

        // Phase 4 — Hebrew OpnForm-parity dashboard grid.
        // Accepts optional `search` (title substring) + `status` (tab) filters
        // and exposes workspace-wide tab `counts` alongside the paginated page.
        // Tab counts are intentionally NOT filtered by `search` so the user
        // always sees the underlying totals while typing into the search box.
        $request->validate([
            'search' => ['sometimes', 'nullable', 'string', 'max:200'],
            'status' => ['sometimes', 'nullable', 'string', Rule::in(self::VISIBILITY_TABS)],
            'sort' => ['sometimes', 'nullable', 'string', Rule::in(self::SORT_OPTIONS)],
            'folder_id' => ['sometimes', 'nullable', 'integer'],
            'tag' => ['sometimes', 'nullable', 'string', 'max:80'],
            'favorite' => ['sometimes', 'nullable', 'boolean'],
            'per_page' => ['sometimes', 'nullable', 'integer'],
        ]);

        $search = trim((string) $request->query('search', ''));
        $status = (string) $request->query('status', 'all');
        if (! in_array($status, self::VISIBILITY_TABS, true)) {
            $status = 'all';
        }
        $sort = (string) $request->query('sort', 'recent');
        if (! in_array($sort, self::SORT_OPTIONS, true)) {
            $sort = 'recent';
        }
        $folderId = $request->filled('folder_id') ? (int) $request->query('folder_id') : null;
        $tag = trim((string) $request->query('tag', ''));
        $favoritesOnly = $request->boolean('favorite');
        // Clamped rather than free-form: a workspace with thousands of forms
        // should be able to ask for a bigger page, but never for an unbounded one.
        $perPage = min(max($request->integer('per_page', 10), 1), 100);

        // Select only columns needed for FormListResource (excludes heavy 'properties' and 'removed_properties')
        $query = $workspace->forms()
            ->select([
                'id',
                'definition_revision',
                'slug',
                'title',
                'visibility',
                'tags',
                'closes_at',
                'published_at',
                'pinned_at',
                'folder_id',
                'max_submissions_count',
                'workspace_id',
                'custom_domain',
                'created_at',
                'updated_at',
            ])
            ->with(['workspace'])
            ->withCount(['submissions as submissions_count' => fn ($q) => $q->where('status', FormSubmission::STATUS_COMPLETED)])
            ->withTotalViews()
            // Whether each card collects signatures, without loading the
            // definitions this list deliberately leaves out.
            ->withCollectsSignatures();

        // Favourites are always surfaced first, then the chosen sort applies as
        // a secondary ordering. `pinned_at IS NULL` evaluates to 1 (true) for
        // unpinned forms so they sort after pinned ones; for every existing
        // form (all null on rollout) this is a no-op, keeping ordering stable.
        $query->orderByRaw('CASE WHEN pinned_at IS NULL THEN 1 ELSE 0 END')
            ->orderByDesc('pinned_at');
        $this->applySort($query, $sort);

        if ($search !== '') {
            // Case-insensitive on every driver: PostgreSQL's LIKE is not.
            // See Form::caseInsensitiveLikeOperator().
            $like = Form::caseInsensitiveLikeOperator($query->getConnection()->getDriverName());
            $query->whereRaw("title $like ? ESCAPE '|'", ['%' . $this->escapeLike($search) . '%']);
        }

        if ($status !== 'all') {
            $query->where('visibility', $status);
        }

        if ($folderId !== null) {
            $query->where('folder_id', $folderId);
        }

        if ($favoritesOnly) {
            $query->whereNotNull('pinned_at');
        }

        // Tag filter. `tags` is a JSON array of strings; match the quoted token
        // as a substring of the serialised column, which avoids depending on
        // driver-specific JSON containment operators.
        //
        // The column has to be cast to text first: on PostgreSQL it is `jsonb`,
        // and `jsonb LIKE text` is not a missing index but an undefined
        // operator that 500s the request (SQLSTATE 42883).
        // See Form::tagsTextExpression().
        //
        // Case-folded like the search above, which also makes the two drivers
        // agree: SQLite's `LIKE` folds ASCII case, so this filter has always
        // been insensitive in dev and in this suite, while PostgreSQL quietly
        // made it sensitive in production. Matching the long-standing local
        // behaviour is the smaller change, and the chip values match the stored
        // spelling by construction anyway, so folding only adds tolerance.
        if ($tag !== '') {
            $tagsAsText = Form::tagsTextExpression($query->getConnection()->getDriverName());
            $tagLike = Form::caseInsensitiveLikeOperator($query->getConnection()->getDriverName());
            $query->whereRaw($tagsAsText . " $tagLike ? ESCAPE '|'", ['%"' . $this->escapeLike($tag) . '"%']);
        }

        $forms = $query->paginate($perPage)->withQueryString();

        // Attach the 7-day submission sparkline to the page's forms in one
        // grouped query (not per-form) so the dashboard stays N+1-free.
        $trend = $this->attachTrends($forms->getCollection(), $workspace);

        // One grouped aggregate instead of three separate COUNT queries.
        $visibilityCounts = $workspace->forms()
            ->toBase()
            ->selectRaw('visibility, COUNT(*) as aggregate')
            ->groupBy('visibility')
            ->pluck('aggregate', 'visibility');
        $counts = [
            'all' => (int) $visibilityCounts->sum(),
            'public' => (int) ($visibilityCounts['public'] ?? 0),
            'draft' => (int) ($visibilityCounts['draft'] ?? 0),
        ];

        // Workspace-wide aggregate stats power the dashboard summary strip.
        // Computed with flat aggregates over the workspace's form ids. The
        // previous version selected every form in the workspace with
        // `withTotalViews()` — two correlated subqueries per row — and summed
        // in PHP, so the cost of rendering a 10-row page grew with the total
        // number of forms and their view volume.
        $workspaceFormIds = fn () => $workspace->forms()->select('id');

        $submissionsTotal = FormSubmission::whereIn('form_id', $workspaceFormIds())
            ->where('status', FormSubmission::STATUS_COMPLETED)
            ->count();
        $viewsFromLog = FormView::whereIn('form_id', $workspaceFormIds())->count();
        $statisticsQuery = FormStatistic::whereIn('form_id', $workspaceFormIds());
        $viewsFromStatistics = $statisticsQuery->sum(DB::raw(
            Form::statisticsViewsExpression($statisticsQuery->getConnection()->getDriverName())
        ));

        $stats = [
            'forms' => $counts['all'],
            'submissions' => (int) $submissionsTotal,
            'views' => (int) $viewsFromLog + (int) $viewsFromStatistics,
            ...$trend,
        ];

        // Filter choices belong to the workspace, not the current result page.
        $tags = $workspace->forms()->whereNotNull('tags')->pluck('tags')
            ->flatten(1)
            ->filter(fn ($tag) => is_string($tag) && trim($tag) !== '')
            ->map(fn ($tag) => trim($tag))
            ->unique()
            ->sort()
            ->values();

        // Folders for the dashboard organiser rail, each with a live form
        // count so the UI can show "Onboarding (4)" without an extra request.
        $folders = $workspace->folders()
            ->withCount('forms')
            ->get()
            ->map(fn ($folder) => [
                'id' => $folder->id,
                'name' => $folder->name,
                'color' => $folder->color,
                'position' => $folder->position,
                'forms_count' => (int) $folder->forms_count,
            ])
            ->values();

        return FormListResource::collection($forms)
            ->additional(['counts' => $counts, 'stats' => $stats, 'folders' => $folders, 'tags' => $tags]);
    }

    private function trendWindow(): array
    {
        $end = now()->endOfDay();
        $start = $end->copy()->startOfDay()->subDays(6);
        $days = [];
        for ($i = 0; $i < 7; $i++) {
            $days[] = $start->copy()->addDays($i)->format('Y-m-d');
        }

        return [$start, $end, $days];
    }

    /**
     * Attach page sparklines and return the workspace's seven-day series.
     * Off-page forms share one bucket, bounding the result to seven rows per
     * visible form plus seven summary rows, without an extra aggregate query.
     */
    private function attachTrends($forms, Workspace $workspace): array
    {
        $ids = $forms->pluck('id')->all();
        [$start, $end, $days] = $this->trendWindow();
        $bucket = $ids
            ? 'CASE WHEN form_id IN (' . implode(',', array_fill(0, count($ids), '?')) . ') THEN form_id ELSE NULL END'
            : 'NULL';

        $byDay = [];
        $totals = array_fill_keys($days, 0);
        $rows = FormSubmission::query()
            ->whereIn('form_id', $workspace->forms()->select('id'))
            ->where('status', FormSubmission::STATUS_COMPLETED)
            ->whereBetween('created_at', [$start, $end])
            ->selectRaw($bucket . ' as trend_form_id', $ids)
            ->selectRaw('DATE(created_at) as submission_date, COUNT(*) as aggregate')
            ->groupBy('trend_form_id', DB::raw('DATE(created_at)'))
            ->get();

        foreach ($rows as $row) {
            $day = (string) $row->submission_date;
            $totals[$day] += (int) $row->aggregate;
            if ($row->trend_form_id !== null) {
                $byDay[$day][(int) $row->trend_form_id] = (int) $row->aggregate;
            }
        }

        foreach ($forms as $form) {
            $series = [];
            foreach ($days as $day) {
                $series[] = (int) ($byDay[$day][$form->id] ?? 0);
            }
            $form->setAttribute('trend', $series);
        }

        return ['trend' => array_values($totals), 'trend_dates' => $days];
    }

    /**
     * Apply a whitelisted sort to the dashboard list query. Every branch ends
     * on a stable id tiebreaker so ordering is deterministic across pages.
     * Mirrors `MvpDashboardFormController::applySort`.
     */
    private function applySort($query, string $sort): void
    {
        match ($sort) {
            'created' => $query->orderByDesc('created_at')->orderByDesc('id'),
            'submissions' => $query->orderByDesc('submissions_count')->orderByDesc('updated_at')->orderByDesc('id'),
            default => $query->orderByDesc('updated_at')->orderByDesc('id'),
        };
    }

    /**
     * Escape SQL LIKE wildcards (`%`, `_`) using `|` as the escape character
     * so a user searching for literal `50%` doesn't match everything. The
     * matching `whereRaw(... LIKE ? ESCAPE '|')` clause makes `|` honored
     * across SQLite, MySQL and PostgreSQL.
     *
     * Mirrors the helper in `MvpDashboardFormController::escapeLike`.
     */
    private function escapeLike(string $value): string
    {
        return str_replace(['|', '%', '_'], ['||', '|%', '|_'], $value);
    }

    /**
     * Toggle a form's "favourite" (pinned) state. Pinned forms are surfaced
     * first in the dashboard list. Returns the updated form so the client can
     * reconcile its cache without a refetch.
     */
    public function togglePin(Form $form): JsonResponse
    {
        $this->authorize('update', $form);

        $form->pinned_at = $form->pinned_at ? null : now();
        $form->save();

        return (new FormListResource($form->loadMissing('workspace')))->response();
    }

    /**
     * Bulk operations over a set of workspace forms from the dashboard
     * multi-select bar: trash, publish, draft, pin/unpin, move to folder, tag.
     *
     * The id list is never trusted — it is intersected with the workspace's own
     * forms and each form is authorised individually. `publish` additionally
     * runs the per-form email-verification + plan-quota gates; forms that fail a
     * gate are skipped and reported back in `failed` rather than aborting the
     * whole batch.
     */
    public function bulk(Request $request, Workspace $workspace, FormDefinitionOperations $definitions): JsonResponse
    {
        $this->authorize('ownsWorkspace', $workspace);

        $data = $request->validate([
            'action' => ['required', 'string', Rule::in(['trash', 'publish', 'draft', 'pin', 'unpin', 'move', 'tag'])],
            'ids' => ['required', 'array', 'min:1', 'max:100'],
            'ids.*' => ['integer'],
            'folder_id' => ['nullable', 'integer'],
            'tag' => ['nullable', 'string', 'max:80'],
        ]);

        $action = $data['action'];

        // Resolve a target folder up front (scoped to this workspace) so a
        // `move` can't drop forms into another workspace's folder.
        $folderId = null;
        if ($action === 'move' && ! empty($data['folder_id'])) {
            $folder = $workspace->folders()->whereKey($data['folder_id'])->first();
            abort_if($folder === null, 404, trans('messages.form.deleted'));
            $folderId = $folder->id;
        }

        $forms = $workspace->forms()->whereIn('id', $data['ids'])->get();

        $currentUser = $this->currentUser();
        abort_if($currentUser === null, 401);
        foreach ($forms as $form) {
            $this->authorize($action === 'trash' ? 'delete' : 'update', $form);
        }
        $protected = in_array($action, ['trash', 'publish', 'draft', 'tag'], true);
        $expected = $protected ? FormRevision::forSelection($request, $forms) : [];
        $updated = 0;
        $failed = [];
        $failures = [];
        $revisions = [];
        // The first gate that kept a form a draft, in the same shape a single
        // publish refusal has, so the dashboard can say why and what to do
        // instead of only counting the forms it skipped.
        $planWarning = null;
        $verificationWarning = null;
        // Forms this batch made live that collect signatures, so the response
        // can say once what the account's signed-document balance means for them.
        $signatureFormIds = [];

        foreach ($forms as $form) {
            $mutate = function (Form $form) use ($action, $folderId, $data, $currentUser, $expected, &$updated, &$signatureFormIds) {
                switch ($action) {
                case 'trash':
                    app(FormLifecycleOperations::class)->trash($currentUser, $form, $expected[$form->id]);
                    $updated++;
                    break;

                case 'pin':
                    if ($form->pinned_at === null) {
                        $form->pinned_at = now();
                        $form->save();
                    }
                    $updated++;
                    break;

                case 'unpin':
                    if ($form->pinned_at !== null) {
                        $form->pinned_at = null;
                        $form->save();
                    }
                    $updated++;
                    break;

                case 'move':
                    $form->folder_id = $folderId;
                    $form->save();
                    $updated++;
                    break;

                case 'tag':
                    $tag = trim((string) ($data['tag'] ?? ''));
                    if ($tag !== '') {
                        $tags = collect($form->tags ?? [])->push($tag)->unique()->values()->all();
                        $form->tags = $tags;
                        $form->save();
                        $updated++;
                    }
                    break;

                case 'draft':
                    app(FormLifecycleOperations::class)->unpublish($currentUser, $form, $expected[$form->id]);
                    $updated++;
                    break;

                case 'publish':
                    $published = app(FormLifecycleOperations::class)->publish(
                        $currentUser, $form, $expected[$form->id], 'dashboard.forms.bulk_publish',
                    );
                    if ($published['status'] === 'updated' && SignedAllowance::collectsSignatures($form)) {
                        $signatureFormIds[] = $form->id;
                    }
                    $updated++;
                    break;
                }
            };
            try {
                if ($protected) {
                    $definitions->locked($currentUser, $form, $expected[$form->id], $mutate, $action === 'trash' ? 'delete' : 'update');
                } else {
                    $mutate($form);
                }
                $revisions[$form->id] = ['definition_revision' => $form->definition_revision, 'etag' => $form->definitionEtag()];
            } catch (\App\Exceptions\FormRevisionException|\App\Exceptions\PlanLimitException|\App\Exceptions\EmailVerificationRequiredException $exception) {
                $failed[] = $form->id;
                $failures[] = [
                    'id' => $form->id,
                    'code' => $exception instanceof \App\Exceptions\FormRevisionException ? $exception->errorCode : 'form_change_not_allowed',
                    'message' => $exception->getMessage(),
                ];
                if ($exception instanceof \App\Exceptions\PlanLimitException) {
                    $planWarning ??= $exception->toArray();
                } elseif ($exception instanceof \App\Exceptions\EmailVerificationRequiredException) {
                    $verificationWarning ??= $exception->toArray();
                }
            }
        }

        $payload = [
            'action' => $action,
            'updated' => $updated,
            'failed' => $failed,
            'failures' => $failures,
            'revisions' => $revisions,
        ];
        if ($planWarning !== null) {
            $payload['plan_limit_warning'] = $planWarning;
        }
        if ($verificationWarning !== null) {
            $payload['email_verification_warning'] = $verificationWarning;
        }
        if ($signatureFormIds !== [] && ($allowance = SignedAllowance::forWorkspace($workspace)) !== null) {
            $payload['signature_form_ids'] = $signatureFormIds;
            $payload['signed_allowance'] = $allowance;
        }

        return response()->json($payload);
    }

    public function show(Form $form)
    {
        $this->authorize('view', $form);

        return (new FormResource($form))->withJourneyContext('authoring')->setCleanings(
            $this->formCleaner->processForm(request(), $form)->simulateCleaning($form->workspace)->getPerformedCleanings()
        );
    }

    /**
     * Return all user forms, used for zapier
     *
     * @throws \Illuminate\Auth\Access\AuthorizationException
     */
    public function indexAll()
    {
        $currentUser = $this->currentUser();
        if (!$currentUser) {
            abort(401, trans('messages.workspace.unauthenticated'));
        }

        // Phase 1 hardening: pull workspaces via the query builder rather than
        // the dynamic `$currentUser->workspaces` relation accessor, and drop
        // any pre-existing relation cache on the user instance first.
        //
        // Reading the property hydrates the relation onto the User instance
        // and flips `relationLoaded('workspaces')` to true, after which
        // `User::ownsWorkspace()` / `ownsForm()` short-circuit to the cached
        // collection. If anything earlier in the request lifecycle already
        // loaded a *partial* workspaces relation onto this actor, the
        // downstream `authorize('ownsWorkspace', $workspace)` policy check
        // would observe a stale set and falsely 403.
        //
        // The actor providers (`AuthActorProvider` / `LocalActorProvider`)
        // explicitly avoid loading workspaces for this exact reason; this
        // controller treats the same property as a class invariant rather
        // than a request invariant by clearing any prior load and using the
        // query method, which never repopulates the cache.
        $currentUser->unsetRelation('workspaces');
        $this->authorize('viewAny', Form::class);

        $forms = collect();
        foreach ($currentUser->workspaces()->get() as $workspace) {
            $this->authorize('ownsWorkspace', $workspace);

            // Serialising a form reads `$form->workspace` repeatedly (plan tier,
            // features, file-size limit), and FormResource's owner/readonly
            // checks only take their documented fast path when BOTH `workspace`
            // and `workspace.users` are loaded. We already hold the workspace,
            // so hand every form that same instance instead of letting each one
            // lazy-load a private copy. Sharing one instance also means one
            // cached-attribute memo for the whole page rather than one per form.
            //
            // `users` is loaded purely to satisfy those ownership checks, and is
            // hidden because JsonResource's `parent::toArray()` serialises loaded
            // relations — without this the endpoint would start emitting every
            // workspace member's user record once per form.
            $workspace->loadMissing(['users' => fn ($q) => $q->withPivot('role')]);
            $workspace->makeHidden('users');

            $workspaceIsPro = $workspace->is_pro;
            // FormResource emits `views_count` / `submissions_count` for owners.
            // Resolved lazily those are three queries per form (form_views,
            // form_statistics, form_submissions); hydrated in the list query
            // they cost nothing extra, which is what keeps this endpoint's
            // query count constant in the number of forms. Same pairing the
            // workspace-scoped `index()` above uses.
            $newForms = $workspace->forms()
                ->withCount(['submissions as submissions_count' => fn ($q) => $q->where('status', FormSubmission::STATUS_COMPLETED)])
                ->withTotalViews()
                ->get()
                ->map(function (Form $form) use ($workspace, $workspaceIsPro) {
                    $form->setRelation('workspace', $workspace);

                    // Add attributes for faster loading
                    $form->extra = (object) [
                        'loadedWorkspace' => $workspace,
                        'workspaceIsPro' => $workspaceIsPro,
                        'userIsOwner' => true,
                    ];

                    return $form;
                });

            $forms = $forms->merge($newForms);
        }

        return FormResource::collection($forms);
    }

    public function store(StoreFormRequest $request, FormDefinitionOperations $definitions)
    {
        $currentUser = $this->currentUser() ?? $request->user();
        if (!$currentUser) {
            abort(401, trans('messages.workspace.unauthenticated'));
        }

        $workspace = Workspace::findOrFail($request->get('workspace_id'));
        $this->authorize('ownsWorkspace', $workspace);
        $this->authorize('create', [Form::class, $workspace]);

        $aiCompletionIds = array_map(
            'intval',
            $request->validated()['ai_form_completion_ids'] ?? []
        );
        $templateSource = app(\App\Service\Forms\TemplateSourceAttribution::class)
            ->resolve($request->validated('template_source'), $currentUser);

        $saved = DB::transaction(function () use ($definitions, $request, $workspace, $currentUser, $aiCompletionIds, $templateSource) {
            $saved = $definitions->create(
                $currentUser,
                $workspace,
                $request->definitionInput,
                $templateSource,
                $request->boolean('auto_keep'),
            );
            $this->attachAiCompletions($saved['form'], $currentUser, $aiCompletionIds);

            return $saved;
        });
        $form = $saved['form'];
        if ($saved['status'] === 'created') {
            app(\App\Service\Forms\DefaultOwnerNotification::class)->attach($form, $currentUser);
        }
        $planWarning = $saved['plan_limit_warning'];
        $verificationWarning = $saved['email_verification_warning'];

        if ($saved['cleanings'] !== []) {
            $message = trans('messages.form.created_with_warnings');
        } else {
            $message = trans('messages.form.created');
        }

        // A reused auto-kept draft is the form this account already had.
        $usersFirstForm = $saved['status'] === 'created' && $currentUser->forms()->count() === 1;
        $payload = [
            // When the form was coerced to draft for a dedicated reason (email
            // verification pending, or the active-form cap) that warning already
            // spells out the draft state in its own toast — appending the generic
            // suffix here would double up the messaging. Only add it for a plain
            // draft save with no accompanying warning.
            'message' => $message . ($form->visibility == 'draft' && $planWarning === null && $verificationWarning === null
                ? trans('messages.form.draft_warning_suffix')
                : ''),
            'form' => (new FormResource($form))->withJourneyContext('authoring')->setCleanings($saved['cleanings']),
            'definition_revision' => $form->definition_revision,
            'etag' => $saved['etag'],
            'users_first_form' => $usersFirstForm,
        ];
        if ($form->activationEventId !== null) {
            $payload['marketing_event'] = $this->activationMarketingEvent($form->activationEventId);
        }
        if ($planWarning !== null) {
            $payload['plan_limit_warning'] = $planWarning;
        }
        if ($verificationWarning !== null) {
            $payload['email_verification_warning'] = $verificationWarning;
        }
        if ($saved['signature_form_opened'] && ($allowance = SignedAllowance::forWorkspace($workspace)) !== null) {
            $payload['signed_allowance'] = $allowance;
        }
        $stripWarnings = $saved['warnings'];
        if (!empty($stripWarnings)) {
            $payload['plan_strip_warnings'] = $stripWarnings;
        }

        return $this->success($payload)->header('ETag', $form->definitionEtag());
    }

    /**
     * Claim the AI requests accumulated while the editor had no form id.
     *
     * The request validator checks ownership first; the lock closes the small
     * race between that check and this write so one completion cannot be filed
     * under two forms by concurrent saves. Ids this form already holds are
     * accepted again, for a save resent after its response was lost.
     *
     * @param  list<int>  $completionIds
     */
    private function attachAiCompletions(Form $form, User $user, array $completionIds): void
    {
        if ($completionIds === []) {
            return;
        }

        $completions = AiFormCompletion::query()
            ->where('user_id', $user->id)
            ->where(fn ($claim) => $claim->whereNull('form_id')->orWhere('form_id', $form->id))
            ->whereIn('id', $completionIds)
            ->lockForUpdate()
            ->get(['id', 'form_id']);

        if ($completions->count() !== count($completionIds)) {
            throw ValidationException::withMessages([
                'ai_form_completion_ids' => trans('validation.exists', [
                    'attribute' => 'ai_form_completion_ids',
                ]),
            ]);
        }

        AiFormCompletion::query()
            ->whereKey($completions->whereNull('form_id')->modelKeys())
            ->update(['form_id' => $form->id]);
    }

    public function update(UpdateFormRequest $request, Form $form, FormDefinitionOperations $definitions)
    {
        $currentUser = $this->currentUser() ?? $request->user();
        if (!$currentUser) {
            abort(401, trans('messages.workspace.unauthenticated'));
        }

        $this->authorize('update', $form);
        $expected = FormRevision::fromRequest($request, $form);

        $aiCompletionIds = array_map(
            'intval',
            $request->validated()['ai_form_completion_ids'] ?? []
        );
        $saved = DB::transaction(function () use ($definitions, $request, $form, $expected, $currentUser, $aiCompletionIds) {
            $saved = $definitions->replace($currentUser, $form, $expected, $request->definitionInput);
            $this->attachAiCompletions($form, $currentUser, $aiCompletionIds);

            return $saved;
        });

        if ($saved['cleanings'] !== []) {
            $message = trans('messages.form.updated_with_warnings');
        } else {
            $message = trans('messages.form.updated');
        }

        $updatePayload = [
            'message' => $message . ($form->visibility == 'draft' ? trans('messages.form.draft_warning_suffix') : ''),
            'form' => (new FormResource($form))->withJourneyContext('authoring')->setCleanings($saved['cleanings']),
            'status' => $saved['status'],
            'definition_revision' => $saved['definition_revision'],
            'etag' => $saved['etag'],
        ];
        $stripWarnings = $saved['warnings'];
        if (!empty($stripWarnings)) {
            $updatePayload['plan_strip_warnings'] = $stripWarnings;
        }
        if (($saved['signature_form_opened'] ?? false) && ($allowance = SignedAllowance::forWorkspace($form->workspace)) !== null) {
            $updatePayload['signed_allowance'] = $allowance;
        }
        // The first edit or publish of an auto-kept draft can be the account's
        // first authored form; the browser pixel reports it under the same id.
        $activationEventId = $form->activationEventId ?? $saved['form']?->activationEventId ?? null;
        if ($activationEventId !== null) {
            $updatePayload['marketing_event'] = $this->activationMarketingEvent($activationEventId);
        }

        return $this->success($updatePayload)->header('ETag', $form->definitionEtag());
    }

    private function activationMarketingEvent(string $eventId): array
    {
        return [
            'name' => \App\Service\Marketing\MetaConversions::ACTIVATED_ACCOUNT,
            'id' => $eventId,
            'data' => [
                'content_name' => 'First form created',
                'status' => 'activated',
            ],
        ];
    }

    public function destroy(Form $form)
    {
        $this->authorize('delete', $form);

        app(FormLifecycleOperations::class)->trash(
            $this->currentUser(), $form, FormRevision::fromRequest(request(), $form),
        );

        return $this->success([
            'message' => trans('messages.form.deleted'),
            'definition_revision' => $form->definition_revision,
            'etag' => $form->definitionEtag(),
        ])->header('ETag', $form->definitionEtag());
    }

    public function duplicate(Form $form, FormIntegrationDuplicator $integrationDuplicator)
    {
        $currentUser = $this->currentUser() ?? request()->user();
        if (!$currentUser) {
            abort(401, trans('messages.workspace.unauthenticated'));
        }

        $this->authorize('update', $form);

        // Plan-tier active-form quota soft-coercion mirrors `store()`: if the
        // source is public and the workspace is at the active-form cap, the
        // duplicate is created as `draft` and the response surfaces a
        // `plan_limit_warning`. Pro/Enterprise workspaces always duplicate
        // verbatim.
        $planWarning = null;
        $verificationWarning = null;
        $stripWarningRecords = [];
        $integrationOutcome = ['copied' => [], 'deactivated' => [], 'skipped' => []];
        $formCopy = app(FormDefinitionOperations::class)->locked(
            $currentUser, $form, FormRevision::fromRequest(request(), $form),
            function (Form $form) use ($currentUser, $integrationDuplicator, &$planWarning, &$verificationWarning, &$stripWarningRecords, &$integrationOutcome) {
            PlanPolicy::lockFormsForCapCheck($form->workspace);
            $copy = $form->replicate();
            // replicate() would otherwise hand the copy its source's own
            // parent, so a copy of a copy would claim to descend from the
            // grandparent and the AI history would be attributed one form too
            // far up the chain.
            $copy->copied_from_form_id = $form->id;
            if (Str::isUuid($copy->slug)) {
                $copy->slug = Str::uuid();
            } else {
                $copy->slug = null;
            }
            $copy->title = trans('messages.form.copy_prefix') . $copy->title;
            $copy->removed_properties = [];
            $copy->document_template = null;
            // Numbering restarts in a copy. Its fields keep their prefix and
            // padding, so the copy's first response reads like the source's
            // first one did, not like the source's next one.
            $copy->auto_increment_sequence = 0;
            $copy->auto_increment_state = null;
            // A copy keeps the custom domain only while Formy serves it for this workspace.
            if (!\App\Service\Forms\FormCustomDomainPolicy::verified($copy->custom_domain, $form->workspace)) {
                $copy->custom_domain = null;
            }

            // The replicated form inherits every Pro flag from its source.
            // When the destination workspace lacks those features (e.g. user
            // downgraded), strip them at write-time so the database state
            // matches the user's current entitlements and emit structured
            // plan_strip_warnings instead of relying on the read-time mask.
            $stripWarningRecords = PlanPolicy::coerceProFormFlagsOnModel($copy, $form->workspace);

            $limit = PlanPolicy::workspaceLimit($form->workspace, 'forms');
            if ($form->visibility === 'public' && !EmailVerificationGate::canPublishForms($currentUser)) {
                $copy->visibility = 'draft';
                $copy->published_at = null;
                $verificationWarning = EmailVerificationGate::buildPublishWarning([
                    'outcome' => 'saved_as_draft',
                    'surface' => 'forms.duplicate',
                    'source_form_id' => $form->id,
                ]);
            } elseif ($form->visibility === 'public' && $limit !== null && !PlanPolicy::canActivateForm($form->workspace)) {
                $copy->visibility = 'draft';
                $copy->published_at = null;
                $planWarning = PlanPolicy::buildLimitWarning(
                    limitCode: 'active_forms_soft',
                    feature: 'forms',
                    limit: (int) $limit,
                    current: PlanPolicy::activeFormCount($form->workspace),
                );
            }
            // Persist only after coercion: an intermediate public save would
            // record publication even when the copy must remain a draft.
            $copy->save();

            \App\Services\Pdf\FormDocumentTemplate::copyTo($form, $copy);

            // replicate() copies columns only, so integrations have to be
            // carried over explicitly — per the policy each one declares in
            // the registry, because some of them cannot be copied safely.
            $integrationOutcome = $integrationDuplicator->duplicate($form, $copy);

            // PDF layouts are the other form-scoped child record a user
            // authors by hand, and they are pure configuration: no external
            // object, no side effect on create. Their zones address form
            // properties by id and replicate() carries `properties` over
            // verbatim, so the coordinates still land on the same fields.
            $form->pdfTemplates()->lazyById()->each(function (PdfTemplate $template) use ($copy): void {
                $templateCopy = $template->replicate();
                $templateCopy->form_id = $copy->id;
                $templateCopy->save();
            });

            return $copy;
        });

        $payload = [
            'message' => trans('messages.form.duplicated'),
            'new_form' => (new FormResource($formCopy))->withJourneyContext('authoring'),
        ];
        if ($planWarning !== null) {
            $payload['plan_limit_warning'] = $planWarning;
        }
        if ($verificationWarning !== null) {
            $payload['email_verification_warning'] = $verificationWarning;
        }
        if (SignedAllowance::opensSignatureForm(null, $formCopy)
            && ($allowance = SignedAllowance::forWorkspace($formCopy->workspace)) !== null) {
            $payload['signed_allowance'] = $allowance;
        }
        $stripWarnings = PlanPolicy::buildStripWarnings($stripWarningRecords);
        if (!empty($stripWarnings)) {
            $payload['plan_strip_warnings'] = $stripWarnings;
            PlanPolicy::rememberStrippedFeatures($formCopy, $stripWarnings);
        }
        // Only when something did *not* come across as-is. Silence here would
        // read as "everything was copied", which is the failure mode this
        // whole policy exists to avoid.
        if (!empty($integrationOutcome['skipped']) || !empty($integrationOutcome['deactivated'])) {
            $payload['integration_copy_notice'] = [
                'deactivated' => $integrationOutcome['deactivated'],
                'skipped' => $integrationOutcome['skipped'],
            ];
        }

        return $this->success($payload)->header('ETag', $formCopy->definitionEtag());
    }

    public function regenerateLink(Form $form, $option)
    {
        $this->authorize('update', $form);

        app(FormDefinitionOperations::class)->locked(
            $this->currentUser(), $form, FormRevision::fromRequest(request(), $form),
            function (Form $locked) use ($option) {
                if ($option == 'slug') {
                    $locked->generateSlug();
                } elseif ($option == 'uuid') {
                    $locked->slug = Str::uuid();
                } else {
                    throw ValidationException::withMessages(['option' => 'The link type must be slug or uuid.']);
                }
                $locked->save();
            },
        );

        return $this->success([
            'message' => trans('messages.form.url_updated', ['url' => $form->share_url]),
            'form' => (new FormResource($form))->withJourneyContext('authoring'),
        ])->header('ETag', $form->definitionEtag());
    }

    /**
     * Acknowledge the record of what a save removed.
     *
     * Clears the whole list rather than one code: the notice names them
     * together, so dismissing it means the author read all of it. Anything
     * stripped afterwards writes a fresh record and is reported again.
     */
    public function dismissStrippedFeatures(Form $form)
    {
        $this->authorize('update', $form);

        if (!empty($form->plan_stripped_features)) {
            $form->plan_stripped_features = null;

            $timestamps = $form->timestamps;
            $form->timestamps = false;

            try {
                $form->saveQuietly();
            } finally {
                $form->timestamps = $timestamps;
            }
        }

        return $this->success(['form' => (new FormResource($form))->withJourneyContext('authoring')]);
    }

    /**
     * Upload a form asset
     */
    public function uploadAsset(UploadAssetRequest $request, UploadSecurityService $uploadSecurityService)
    {
        $fileNameParser = StorageFileNameParser::parse($request->url);
        if (!$fileNameParser->uuid || !$fileNameParser->getMovedFileName()) {
            throw ValidationException::withMessages([
                'url' => [trans('messages.form.invalid_file')],
            ]);
        }

        // Make sure we retrieve the file in tmp storage, move it to persistent
        $fileName = FileUploadPathService::getTmpFileUploadPath($fileNameParser->uuid);
        if (!Storage::exists($fileName)) {
            throw ValidationException::withMessages([
                'url' => [trans('messages.form.file_not_found')],
            ]);
        }
        if (Storage::size($fileName) > UploadAssetRequest::FORM_ASSET_MAX_SIZE) {
            throw ValidationException::withMessages([
                'url' => [trans('messages.form.file_too_large')],
            ]);
        }

        try {
            $inspection = $uploadSecurityService->inspectStoredFile($fileName, $request->url);
        } catch (\App\Exceptions\UploadSecurityException $exception) {
            throw ValidationException::withMessages([
                'url' => [$this->localizedUploadSecurityMessage($exception->getMessage())],
            ]);
        }

        // Form assets are images (cover, logo, select-option image) and the
        // audio played by an nf-audio block, so refuse anything the content
        // sniffer does not recognise as one of those. The route is deliberately
        // unauthenticated, which without this check makes it a general-purpose
        // file drop on our own S3 bucket.
        if (!$inspection->isImage && !$inspection->isAudio) {
            throw ValidationException::withMessages([
                'url' => [trans('messages.form.asset_must_be_image_or_audio')],
            ]);
        }

        // The name is the end of the URL a form saves, so it is kept short
        // enough to store and to render; see getAssetFileName().
        $assetFileName = $fileNameParser->getAssetFileName(
            MimeTypes::getDefault()->getExtensions($inspection->mimeType)[0] ?? null
        );
        if ($assetFileName === null) {
            throw ValidationException::withMessages([
                'url' => [trans('messages.form.invalid_file')],
            ]);
        }

        $newPath = self::ASSETS_UPLOAD_PATH . '/' . $assetFileName;
        if ($inspection->isSvg) {
            Storage::put($newPath, $inspection->sanitizedContents);
            Storage::delete($fileName);
        } elseif (ImageMetadataStripper::handles($inspection->mimeType)) {
            // Form assets are public: a cover photo must not carry where it was taken.
            Storage::put($newPath, (new ImageMetadataStripper())->strip((string) Storage::get($fileName), $inspection->mimeType));
            Storage::delete($fileName);
        } else {
            Storage::move($fileName, $newPath);
        }

        return $this->success([
            'message' => trans('messages.form.file_uploaded'),
            'url' => route('forms.assets.show', [$assetFileName]),
        ]);
    }

    /**
     * File uploads retrieval
     */
    public function viewFile(Form $form, $fileName)
    {
        $this->authorize('view', $form);

        $path = FileUploadPathService::getFileUploadPath($form->id, $fileName);
        if (!Storage::exists($path)) {
            return $this->error([
                'message' => trans('messages.form.file_not_found'),
            ]);
        }

        return redirect()->to(Storage::temporaryUrl($path, now()->addMinutes(5)));
    }

    /**
     * Updates a form's workspace
     */
    /**
     * Persist an immutable snapshot of the form's current editable attributes
     * and prune to the most recent versions per form.
     *
     * The retention rule lives in {@see FormVersionSnapshotter} so the bulk
     * text replace job writes the same history this path does.
     */
    private function snapshotFormVersion(Form $form, ?int $userId): void
    {
        app(FormVersionSnapshotter::class)->snapshot($form, $userId);
    }

    public function updateWorkspace(Form $form, Workspace $workspace)
    {
        $currentUser = $this->currentUser() ?? request()->user();
        if (!$currentUser) {
            abort(401, trans('messages.workspace.unauthenticated'));
        }

        $this->authorize('update', $form);
        $this->authorize('ownsWorkspace', $workspace);
        // A move adds a form to the destination, so it needs the write access
        // creating one there would. Membership alone let a readonly member
        // move their forms into a workspace they may only read.
        $this->authorize('create', [Form::class, $workspace]);

        // Hard-block moving a public form into a target workspace that is
        // already at its active-form cap. There's no useful soft fallback
        // here (silently flipping to draft inside another workspace is
        // surprising), so we throw the structured 403 and let the FE open
        // the upgrade modal.
        $stripWarningRecords = [];
        app(FormDefinitionOperations::class)->locked(
            $currentUser, $form, FormRevision::fromRequest(request(), $form),
            function (Form $form) use ($workspace, $currentUser, &$stripWarningRecords) {
            PlanPolicy::lockFormsForCapCheck($workspace);
            if ($form->visibility === 'public' && $form->workspace_id !== $workspace->id) {
                PlanPolicy::assertCanActivateForm($workspace);
            }
            // Cross-workspace move can drop a Pro form into a Free workspace.
            // Strip Pro-only flags at write-time so the database matches the
            // destination's entitlements (the read-time FormCleaner mask
            // would otherwise be the only thing hiding the leak).
            if ($form->workspace_id !== $workspace->id) {
                $stripWarningRecords = PlanPolicy::coerceProFormFlagsOnModel($form, $workspace);
                // A payment connection belongs to the workspace the form
                // leaves; responses already owing money keep theirs.
                $form->properties = PaymentBlock::withoutConnections($form->properties);
            }
            \App\Services\Pdf\FormDocumentTemplate::transferStorage($form, $workspace);
            // A custom domain belongs to a workspace; it moves only if the destination serves it too.
            if (!\App\Service\Forms\FormCustomDomainPolicy::verified($form->custom_domain, $workspace)) {
                $form->custom_domain = null;
            }
            $form->workspace_id = $workspace->id;
            $form->creator_id = $currentUser->id;
            $form->save();
        }, additionalWorkspaceIds: [$workspace->id]);

        $payload = [
            'message' => trans('messages.form.workspace_updated'),
            'form' => (new FormResource($form->load('workspace')))->withJourneyContext('authoring'),
        ];
        $stripWarnings = PlanPolicy::buildStripWarnings($stripWarningRecords);
        if (!empty($stripWarnings)) {
            $payload['plan_strip_warnings'] = $stripWarnings;
            PlanPolicy::rememberStrippedFeatures($form, $stripWarnings);
        }

        return $this->success($payload)->header('ETag', $form->definitionEtag());
    }

    /**
     * "Carry on editing from a computer", sent when the editor is opened on a
     * phone.
     *
     * The cooldown lives here rather than in the client because the client
     * cannot be the thing that decides how often we mail somebody: a second
     * tab, a second device, or a stale build would each get their own
     * allowance.
     *
     * Silently idempotent inside the window. The caller fires and forgets, and
     * an error for "we already told you" would be a lie about a request that
     * did exactly what it should. The honest answer is in `sent`, so a caller
     * that wants to say something to the person can.
     */
    public function mobileEditorEmail(Form $form)
    {
        $this->authorize('update', $form);

        // The person who opened the editor on their phone is the one who needs
        // the link, and they are not always the creator — a teammate opening a
        // colleague's form used to send the nudge to somebody sitting at a desk.
        $recipient = $this->currentUser() ?? $form->creator;

        if ($recipient === null) {
            return $this->success([
                'message' => trans('messages.form.email_sent'),
                'sent' => false,
            ]);
        }

        $cooldownHours = max(0, (int) config('formy.mobile_editor_email.cooldown_hours', 24));

        // Keyed by person, not by form.
        //
        // The old key carried the form id, which made the cooldown a property
        // of the form rather than of the inbox — so somebody tidying up two
        // forms on their phone one morning got two of these, and the guard
        // reported itself as working the whole time. An inbox does not care
        // that the second nudge was technically about a different form; it is
        // the same sentence arriving twice.
        //
        // This is also the narrow case the contact policy cannot cover on its
        // own: the email is `requested` — somebody opened the editor on a
        // phone and this is the answer — so it is deliberately outside the
        // budget. Mail we exempt from the budget still has to not repeat
        // itself, and that is what this key is for.
        $key = 'form.mobile-editor-email:' . $recipient->id;

        // `add` is the lock: it writes only when the key is absent, so two
        // concurrent mounts cannot both decide they are the first.
        $isFirst = $cooldownHours === 0
            || Cache::add($key, true, now()->addHours($cooldownHours));

        if ($isFirst) {
            $recipient->notify(new MobileEditorEmail($form->slug));
        }

        return $this->success([
            'message' => trans('messages.form.email_sent'),
            'sent' => $isFirst,
        ]);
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

    private function localizedUploadSecurityMessage(string $message): string
    {
        return match ($message) {
            'Unable to read the uploaded file.' => trans('messages.form.file_unreadable'),
            'File not found.' => trans('messages.form.file_not_found'),
            'This file type is not allowed.' => trans('messages.form.file_type_not_allowed'),
            'Invalid SVG file.' => trans('messages.form.invalid_svg'),
            default => trans('messages.form.invalid_file'),
        };
    }
}
