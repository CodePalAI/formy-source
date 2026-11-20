<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Admin\Backoffice\Concerns\SortsBackofficeLists;
use App\Http\Resources\Admin\Backoffice\FormSummaryResource;
use App\Http\Resources\FormResource;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Service\AI\AiProvenance;
use App\Service\AI\FormChat\FormChatResult;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;
use App\Service\Forms\SubmissionFilePathService;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\FormRevision;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Admin\AdminAuditLogger;
use App\Service\Plans\PlanPolicy;
use App\Service\Payments\PaymentBlock;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Arr;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Throwable;

/**
 * Admin-only paginated forms list. Includes soft-deleted (trashed)
 * forms so operators can locate and restore them without leaving the
 * backoffice; the existing `/moderator/forms/{slug}/restore` endpoint
 * is then used for the actual recovery action.
 *
 * Every row carries its usage (views + completed submissions) because the
 * first question asked about any form is "is anyone actually using it".
 * Both numbers are produced by the paginated query itself — `withCount`
 * plus the model's `withTotalViews` scope — rather than by reading the
 * `views_count` / `submissions_count` accessors per row, which would be an
 * N+1 across three tables *and* would serve each row from a 15-minute
 * cache, so a list refreshed after a support call would still show the old
 * numbers.
 */
class FormController extends Controller
{
    use SortsBackofficeLists;

    public const PER_PAGE_DEFAULT = 25;
    public const PER_PAGE_MAX = 100;

    /** Days of per-day usage history returned by the detail endpoint. */
    public const USAGE_WINDOW_DAYS = 30;

    /** Copies listed inline before the panel stops naming them individually. */
    public const LINEAGE_COPY_LIMIT = 10;

    /** Edits listed on the record page. */
    public const EDIT_HISTORY_LIMIT = 15;

    /**
     * Whitelisted orderings. Both directions are published for every column
     * the table renders: an operator hunting the least-used forms needs
     * `views_asc` just as much as the busiest ones, and a one-direction sort
     * silently turns a header click into a no-op on the second press.
     *
     * `total_views_count` and `submissions_count` are the aggregate aliases
     * selected by `index()`; ordering by an output alias is resolved by the
     * database and keeps the list a single query.
     *
     * @return array<string, array{0: string|\Closure, 1: string}>
     */
    public static function sorts(): array
    {
        return [
            'newest' => ['created_at', 'desc'],
            'oldest' => ['created_at', 'asc'],
            'title' => [self::orderByNullsLast('title', 'asc'), 'asc'],
            'title_desc' => [self::orderByNullsLast('title', 'desc'), 'desc'],
            'updated' => ['updated_at', 'desc'],
            'updated_oldest' => ['updated_at', 'asc'],
            'visibility' => ['visibility', 'asc'],
            'visibility_desc' => ['visibility', 'desc'],
            'creator' => [self::orderByRelated(self::CREATOR_LABEL_SQL, 'asc'), 'asc'],
            'creator_desc' => [self::orderByRelated(self::CREATOR_LABEL_SQL, 'desc'), 'desc'],
            'workspace' => [self::orderByRelated(self::WORKSPACE_LABEL_SQL, 'asc'), 'asc'],
            'workspace_desc' => [self::orderByRelated(self::WORKSPACE_LABEL_SQL, 'desc'), 'desc'],
            'views' => ['total_views_count', 'desc'],
            'views_asc' => ['total_views_count', 'asc'],
            'submissions' => ['submissions_count', 'desc'],
            'submissions_asc' => ['submissions_count', 'asc'],
        ];
    }

    /**
     * Correlated label lookups used for ordering. A join would be cheaper on
     * paper but would make the trait's `id` tie-breaker ambiguous (`forms.id`
     * vs `users.id`) and force every other clause to be qualified.
     */
    private const CREATOR_LABEL_SQL = '(select coalesce(users.name, users.email) from users where users.id = forms.creator_id)';

    private const WORKSPACE_LABEL_SQL = '(select workspaces.name from workspaces where workspaces.id = forms.workspace_id)';

    public function __construct()
    {
        $this->middleware(['auth:api', 'admin']);
    }

    /**
     * Rows with no value for the sort column sink to the bottom in *both*
     * directions. Postgres defaults to NULLS LAST on ASC and NULLS FIRST on
     * DESC, so an untitled form would otherwise jump to the top of the
     * descending sort and look like the most important row on the page.
     * `(col is null)` is used instead of `NULLS LAST` because MySQL — still a
     * supported target for this model — does not implement the latter.
     */
    private static function orderByNullsLast(string $column, string $direction): Closure
    {
        return function ($query) use ($column, $direction) {
            $query->orderByRaw('(' . $column . ' is null) asc')
                ->orderBy($column, $direction);
        };
    }

    private static function orderByRelated(string $expression, string $direction): Closure
    {
        return function ($query) use ($expression, $direction) {
            $query->orderByRaw('(' . $expression . ' is null) asc')
                ->orderByRaw($expression . ' ' . $direction);
        };
    }

    public function index(Request $request)
    {
        $request->validate([
            'q' => 'nullable|string|max:255',
            'visibility' => 'nullable|in:all,public,draft,closed',
            'state' => 'nullable|in:all,active,trashed',
            'usage' => 'nullable|in:all,with_submissions,without_submissions',
            'workspace_id' => 'nullable|integer|min:1',
            'creator_id' => 'nullable|integer|min:1',
            'per_page' => 'nullable|integer|min:1|max:' . self::PER_PAGE_MAX,
            'sort' => $this->backofficeSortRule(self::sorts()),
        ]);

        $perPage = (int) $request->input('per_page', self::PER_PAGE_DEFAULT);
        $visibility = (string) $request->input('visibility', 'all');
        $state = (string) $request->input('state', 'active');
        $usage = (string) $request->input('usage', 'all');
        $workspaceId = $request->filled('workspace_id') ? (int) $request->input('workspace_id') : null;
        $creatorId = $request->filled('creator_id') ? (int) $request->input('creator_id') : null;
        $q = trim((string) $request->input('q', ''));

        $query = Form::query()
            ->with(['workspace:id,name', 'creator:id,name,email'])
            ->select('forms.*')
            ->withTotalViews()
            ->withCount(['submissions as submissions_count' => fn ($submissions) => $submissions
                ->where('status', FormSubmission::STATUS_COMPLETED)]);

        $this->applyBackofficeSort($query, $request->input('sort'), self::sorts(), 'newest');

        if ($state === 'trashed') {
            $query->onlyTrashed();
        } elseif ($state === 'all') {
            $query->withTrashed();
        }

        if ($visibility !== 'all') {
            $query->where('visibility', $visibility);
        }

        // Scopes the list to one workspace so the Workspaces and Overview tabs
        // can deep-link into it. An unknown id is not an error — the operator
        // followed a link to a workspace that has since been removed, and an
        // empty list with the scope still displayed says exactly that.
        if ($workspaceId !== null) {
            $query->where('forms.workspace_id', $workspaceId);
        }

        // Scopes the list to one author so the Users tab can answer "show me
        // everything this person built" precisely. Deliberately not a `q`
        // search on their email: an address is also matched against form
        // titles and workspace names, and a user whose email is empty or has
        // since changed would silently return the wrong set.
        if ($creatorId !== null) {
            $query->where('forms.creator_id', $creatorId);
        }

        // Answers "which forms is nobody using" without paging through the
        // whole table by eye. `whereHas` compiles to an EXISTS, so it stays
        // one query and is not affected by the sort's aggregate aliases.
        if ($usage === 'with_submissions') {
            $query->whereHas('submissions', fn ($submissions) => $submissions
                ->where('status', FormSubmission::STATUS_COMPLETED));
        } elseif ($usage === 'without_submissions') {
            $query->whereDoesntHave('submissions', fn ($submissions) => $submissions
                ->where('status', FormSubmission::STATUS_COMPLETED));
        }

        if ($q !== '') {
            $like = '%' . self::escapeLike($q) . '%';
            $query->where(function ($inner) use ($like) {
                self::whereLike($inner, 'forms.title', $like)
                    ->orWhere(fn ($slug) => self::whereLike($slug, 'forms.slug', $like))
                    ->orWhereHas('creator', function ($creator) use ($like) {
                        self::whereLike($creator, 'users.email', $like)
                            ->orWhere(fn ($name) => self::whereLike($name, 'users.name', $like));
                    })
                    ->orWhereHas('workspace', function ($workspace) use ($like) {
                        self::whereLike($workspace, 'workspaces.name', $like);
                    });
            });
        }

        $paginator = $query->paginate($perPage)->withQueryString();

        $collection = FormSummaryResource::collection($paginator);

        // The client cannot name the workspace from the rows when the filter
        // matches nothing, and a scoped list that renders as an unscoped one is
        // worse than no filter at all — so the scope is echoed back explicitly.
        $scope = [];

        if ($workspaceId !== null) {
            $scope['workspace'] = [
                'id' => $workspaceId,
                'name' => Workspace::query()->whereKey($workspaceId)->value('name'),
            ];
        }

        if ($creatorId !== null) {
            $creator = User::query()->whereKey($creatorId)->first(['id', 'name', 'email']);
            $scope['creator'] = [
                'id' => $creatorId,
                'name' => $creator?->name,
                'email' => $creator?->email,
            ];
        }

        if ($scope !== []) {
            $collection->additional(['meta' => ['scope' => $scope]]);
        }

        return $collection;
    }

    /**
     * Neutralise LIKE metacharacters in an operator's search term.
     *
     * `!` rather than the more familiar backslash: SQLite has no default LIKE
     * escape character at all, Postgres defaults to backslash, and MySQL
     * additionally re-processes backslashes inside string literals. Declaring
     * `ESCAPE '!'` explicitly (see `whereLike`) is the one form all three read
     * identically, so a search for `50%` means "fifty percent" everywhere.
     *
     * The escape character itself has to be doubled first, or a search for a
     * literal `!` would escape whatever follows it.
     */
    private static function escapeLike(string $term): string
    {
        return str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $term);
    }

    /**
     * `column LIKE ? ESCAPE '!'`, with the pattern bound rather than inlined.
     *
     * Postgres' `LIKE` is case-sensitive, so an operator pasting `Contact Form`
     * or a capitalised name straight out of a support ticket would match
     * nothing in production — while the SQLite-backed tests passed, because
     * SQLite's `LIKE` is case-insensitive for ASCII. The operator is therefore
     * chosen by driver, the same way `UserController`, `AuditLogController` and
     * `SubscriptionController` do it. Every search column on this list — title,
     * slug, creator email/name and workspace name — runs through here, so there
     * is one place to get it right.
     */
    private static function whereLike($query, string $column, string $pattern, string $boolean = 'and')
    {
        $operator = $query->getConnection()->getDriverName() === 'pgsql' ? 'ilike' : 'like';

        return $query->whereRaw($column . ' ' . $operator . " ? escape '!'", [$pattern], $boolean);
    }

    /**
     * Read-only view of a single form for backoffice operators. Resolves
     * by slug (including soft-deleted rows so trashed forms remain
     * inspectable) and returns the full renderable structure via
     * FormResource in admin view mode, plus an `admin` block carrying the
     * operational facts an operator would otherwise have to ask the
     * customer for: real usage, effective lifecycle state, and the handful
     * of settings that generate most support tickets.
     *
     * This is strictly view-only: owner-only operational data (submissions
     * URL, password, integration secrets) is never exposed because the
     * admin is not the form owner.
     */
    public function show(Request $request, string $slug)
    {
        $form = Form::withTrashed()
            ->with(['workspace', 'creator:id,name,email'])
            ->where('slug', $slug)
            ->first();

        // `reason` lets the console tell "no such form" apart from "the form
        // exists but is unrenderable", which are two very different answers
        // to give someone on a support call. Both are 404s to anything that
        // only reads the status code.
        if ($form === null) {
            return response()->json([
                'message' => trans('messages.public_form.not_found'),
                'reason' => 'form_missing',
            ], 404);
        }

        // FormResource needs a workspace to compute limits/branding. Orphaned
        // forms (workspace hard-deleted) can't be rendered.
        if ($form->workspace === null) {
            return response()->json([
                'message' => trans('messages.public_form.not_found'),
                'reason' => 'workspace_missing',
                'admin' => [
                    'id' => $form->id,
                    'slug' => $form->slug,
                    'title' => $form->title,
                    'workspace_id' => $form->workspace_id,
                    'creator_id' => $form->creator_id,
                ],
            ], 404);
        }

        // Merged rather than `additional()`: the latter would wrap the whole
        // payload in a `data` key the form renderer does not expect.
        return array_merge(
            (new FormResource($form))->asAdminView()->resolve($request),
            ['admin' => $this->operatorSummary($form)],
        );
    }

    /**
     * The operator-facing half of the detail page.
     *
     * Usage is recomputed here rather than read off `$form->views_count` /
     * `$form->submissions_count`, both of which are served from a 15-minute
     * cache — an operator who reloads a form page after telling a customer
     * "I see no submissions" must not be shown the same stale zero.
     *
     * @return array<string, mixed>
     */
    private function operatorSummary(Form $form): array
    {
        $since = Carbon::now()->subDays(self::USAGE_WINDOW_DAYS - 1)->startOfDay();

        $totals = Form::withTrashed()
            ->select('forms.id')
            ->withTotalViews()
            ->whereKey($form->id)
            ->withCount(['submissions as submissions_count' => fn ($submissions) => $submissions
                ->where('status', FormSubmission::STATUS_COMPLETED)])
            ->first();

        $views = (int) ($totals?->getAttribute('total_views_count') ?? 0);
        $submissions = (int) ($totals?->getAttribute('submissions_count') ?? 0);

        $series = $this->usageSeries($form, $since);
        $properties = is_array($form->properties) ? $form->properties : [];

        $lastSubmissionAt = $form->submissions()
            ->where('status', FormSubmission::STATUS_COMPLETED)
            ->max('created_at');

        return [
            'usage' => [
                'views' => $views,
                'submissions' => $submissions,
                // Null rather than 0 when nothing has been viewed: "0%
                // completion" reads as a broken form, "no data yet" does not.
                'completion_rate' => $views > 0 ? round($submissions / $views * 100, 1) : null,
                'last_submission_at' => $lastSubmissionAt ? Carbon::parse($lastSubmissionAt)->toIso8601String() : null,
                'window_days' => self::USAGE_WINDOW_DAYS,
                'window' => [
                    'views' => array_sum(array_column($series, 'views')),
                    'submissions' => array_sum(array_column($series, 'submissions')),
                ],
                'series' => $series,
            ],
            'state' => $this->lifecycleState($form, $submissions),
            'ownership' => [
                'workspace' => $form->workspace ? [
                    'id' => $form->workspace->id,
                    'name' => $form->workspace->name,
                ] : null,
                'creator' => $form->creator ? [
                    'id' => $form->creator->id,
                    'name' => $form->creator->name,
                    'email' => $form->creator->email,
                ] : null,
            ],
            'structure' => [
                'blocks' => count($properties),
                'fields' => count(array_filter($properties, [self::class, 'isInputBlock'])),
                'required_fields' => count(array_filter(
                    $properties,
                    fn ($block) => self::isInputBlock($block) && ($block['required'] ?? false),
                )),
                'pages' => 1 + count(array_filter(
                    $properties,
                    fn ($block) => is_array($block) && ($block['type'] ?? null) === 'nf-page-break',
                )),
            ],
            'ai' => $this->aiProvenance($form),
            'lineage' => $this->lineage($form),
            'fields' => $this->fieldInventory($form),
            'edits' => $this->editHistory($form),
            'integrations' => $this->integrationDiagnostics($form),
        ];
    }

    /**
     * Whether this integration is one of the few that needs a connected account.
     */
    /**
     * Every field that can carry a file, and not one of them required.
     *
     * False when the form collects nothing at all: that is a louder problem
     * with its own line, and reporting both would leave the reader deciding
     * which of two warnings describes the same form.
     *
     * @param  array<int, mixed> $properties
     */
    private static function fileFieldsAllOptional(array $properties): bool
    {
        $fileFields = array_filter($properties, [SubmissionFilePathService::class, 'carriesUploads']);

        if ($fileFields === []) {
            return false;
        }

        foreach ($fileFields as $property) {
            if (!empty($property['required'])) {
                return false;
            }
        }

        return true;
    }

    private static function requiresOAuth(?string $integrationId): bool
    {
        // Read from the registry file rather than the deployment-filtered list:
        // an integration switched off at this install is exactly the kind whose
        // stored rows somebody is trying to explain, and it should not report
        // that it needs no account simply because it is currently unavailable.
        $registry = json_decode(
            file_get_contents(resource_path('data/forms/integrations.json')),
            true
        ) ?: [];

        $class = 'App\\Integrations\\Handlers\\'
            . ($registry[$integrationId ?? '']['file_name'] ?? '');

        return class_exists($class) && $class::isOAuthRequired();
    }

    /**
     * What each of this form's integrations is set to do, and what it last did.
     *
     * Support could previously see that a form had fields and submissions, but
     * nothing about why an integration had not delivered — so "I set up Drive
     * and no folder appeared" could only be answered from the database. Every
     * question that report raises is answered here: is it switched on, does the
     * form collect what it needs, and what did the last run actually say.
     *
     * @return list<array<string, mixed>>
     */
    private function integrationDiagnostics(Form $form): array
    {
        $properties = is_array($form->properties) ? $form->properties : [];

        return $form->integrations()
            ->with(['events' => fn ($events) => $events->latest()->limit(1)])
            ->get()
            ->map(function (FormIntegration $integration) use ($properties) {
                $last = $integration->events->first();

                return [
                    'integration_id' => $integration->integration_id,
                    'status' => $integration->status,
                    'created_at' => optional($integration->created_at)->toIso8601String(),
                    // Only three of the fourteen integrations use an account,
                    // so a bare "no account connected" flagged email, webhook
                    // and the rest — every healthy form, in a panel whose whole
                    // job is to point at the unhealthy one.
                    'requires_oauth' => self::requiresOAuth($integration->integration_id),
                    'has_oauth' => $integration->oauth_id !== null,
                    // The two conditions that make an integration silently do
                    // nothing while looking perfectly configured.
                    'form_collects_files' => count(array_filter(
                        $properties,
                        [SubmissionFilePathService::class, 'carriesUploads']
                    )) > 0,
                    // A form that *can* take a file but never insists on one
                    // produces the same silence for a different reason, and it
                    // is the reason support keeps meeting: the quickest way to
                    // test a setup is to submit something fast, which is
                    // exactly the response that carries nothing to file.
                    'file_fields_all_optional' => self::fileFieldsAllOptional($properties),
                    'has_logic' => !empty($integration->logic),
                    'last_event' => $last === null ? null : [
                        'status' => $last->status,
                        // `data` is cast to an object, so it is read as one.
                        'reason' => data_get($last->data, 'reason'),
                        // The reason sentences interpolate, so the values have
                        // to travel with them. Allowlisted rather than passed
                        // whole: a reason added later that names recipients or
                        // answers would otherwise reach this console on the day
                        // it ships, without anyone deciding that it should.
                        'values' => Arr::only(
                            (array) ($last->data ?? []),
                            ['folder', 'delivered', 'attempted', 'columns']
                        ),
                        'at' => optional($last->created_at)->toIso8601String(),
                    ],
                ];
            })
            ->values()
            ->all();
    }

    /**
     * What this form's AI history is, and how sure we are of each part of it.
     *
     * The old version of this panel asked one question — which completions
     * carry this form's id — and presented the answer as the whole truth. It
     * was not. `form_id` has only existed since 2026-08-29, it is reported by
     * the browser tab that happened to be open at save time, and duplication
     * leaves it behind entirely. An empty list therefore meant "no record",
     * while the panel said "built by hand".
     *
     * So the answer is graded. `AiProvenance` proves what it can from block
     * ids, which are the same identifiers rather than similar ones, and
     * everything it cannot prove stays labelled as a lead. The operator is
     * never shown a guess wearing the clothes of a record.
     *
     * Prompts, the user-facing chat reply, and bounded execution metadata only.
     * Never the model context or the full result: both can contain the entire
     * form.
     *
     * @return array<string, mixed>
     */
    private function aiProvenance(Form $form): array
    {
        $linked = $form->aiCompletions()
            ->with('user:id,name,email')
            ->latest('created_at')
            ->latest('id')
            ->get(self::AI_COMPLETION_COLUMNS);

        $formBlockIds = AiProvenance::blockIdsOfForm($form);

        // A recorded link says the request was made against this form. It does
        // not say the request produced anything, so it is checked rather than
        // repeated: a failed generation and a chat turn that changed nothing
        // both leave a perfectly valid link behind.
        $authoredCount = 0;

        $graded = $linked
            ->map(function ($completion) use ($formBlockIds, &$authoredCount) {
                $shared = count(array_intersect(
                    AiProvenance::resultBlockIdsOf($completion),
                    $formBlockIds
                ));

                if ($shared > 0) {
                    $authoredCount++;
                }

                return [
                    'completion' => $completion,
                    'grade' => AiProvenance::GRADE_LINKED,
                    'shared' => $shared,
                ];
            })
            ->values();

        $matchedCount = 0;
        $targetedCount = 0;
        $possible = collect();

        foreach (AiProvenance::unlinkedNear($form) as $completion) {
            ['grade' => $grade, 'shared_block_ids' => $shared] =
                AiProvenance::gradeUnlinked($completion, $formBlockIds);

            if ($grade === AiProvenance::GRADE_MATCHED || $grade === AiProvenance::GRADE_TARGETED) {
                $grade === AiProvenance::GRADE_MATCHED ? $matchedCount++ : $targetedCount++;
                $graded->push([
                    'completion' => $completion,
                    'grade' => $grade,
                    'shared' => $shared,
                ]);

                continue;
            }

            $possible->push($this->aiCompletionRow($completion, $grade));
        }

        // Proven-by-content rows sit with the recorded ones because they are
        // the same kind of fact, ordered together so the history reads as one
        // sequence rather than two lists the reader has to interleave. Sorted
        // on the timestamp rather than the formatted string: the ISO form
        // carries a UTC offset, and Israel changes offset twice a year.
        $items = $graded
            ->sortByDesc(fn ($entry) => [
                $entry['completion']->created_at?->getTimestamp() ?? 0,
                (int) $entry['completion']->id,
            ])
            ->map(fn ($entry) => $this->aiCompletionRow(
                $entry['completion'],
                $entry['grade'],
                $entry['shared'],
            ))
            ->values()
            ->all();

        return [
            // Counts what the history can show, not what the link table holds:
            // a matched row is in `items` without a link, so counting links
            // alone would report a total smaller than the list beneath it and
            // make the "showing N of M" line read backwards.
            'total' => $form->aiCompletions()->count() + $matchedCount + $targetedCount,
            'items' => $items,
            'candidates' => $possible->values()->all(),
            'counts' => [
                'linked' => $linked->count(),
                'matched' => $matchedCount,
                'targeted' => $targetedCount,
                'possible' => $possible->count(),
            ],
            'lead_window_hours' => AiProvenance::LEAD_WINDOW_HOURS,
            'verdict' => $this->aiVerdict(
                $authoredCount + $matchedCount,
                $linked->count() + $targetedCount,
                $possible->count(),
            ),
        ];
    }

    /**
     * The one-line answer to "was this built with AI?".
     *
     * Four values because there are four different truths and three of them are
     * routinely rounded to the wrong one.
     *
     * `confirmed` requires surviving output: the form still carries blocks a
     * request produced. `assisted` is the honest answer when AI provably ran
     * against this form but nothing it wrote is here — a failed generation, a
     * chat turn that changed nothing, or output since deleted. `unproven` says
     * we found the author's AI activity but cannot tie it to the form, which is
     * a different statement from `none` and must not be rounded to either.
     */
    private function aiVerdict(int $authored, int $associated, int $possible): string
    {
        if ($authored > 0) {
            return 'confirmed';
        }

        if ($associated > 0) {
            return 'assisted';
        }

        return $possible > 0 ? 'unproven' : 'none';
    }

    /**
     * Columns the provenance panel is allowed to read.
     *
     * Named rather than `select('*')` so that a column added to this table
     * later — a raw result, a stored context, a document path — cannot reach an
     * admin screen simply by existing.
     *
     * @var list<string>
     */
    private const AI_COMPLETION_COLUMNS = [
        'id', 'form_id', 'user_id', 'form_prompt', 'type', 'status',
        'created_at', 'updated_at', 'error', 'generation_params',
        'source_completion_id', 'refunded_at', 'refund_reason',
        'attachments_expire_at',
        'result->execution as execution',
        // Read to grade the row, never emitted. `aiCompletionRow()` names every
        // field it returns, so these two stay inside this class: without them a
        // recorded link could only be repeated, not checked, and a failed
        // generation would report itself as having built the form.
        'result', 'context',
    ];

    /**
     * One completion, rendered as the facts an operator can act on.
     *
     * @return array<string, mixed>
     */
    private function aiCompletionRow(
        AiFormCompletion $completion,
        string $grade,
        int $sharedBlockIds = 0,
    ): array {
        $started = $completion->created_at;
        $finished = $completion->updated_at;
        $settled = in_array($completion->status, [
            AiFormCompletion::STATUS_COMPLETED,
            AiFormCompletion::STATUS_FAILED,
        ], true);

        return [
            'id' => $completion->id,
            'grade' => $grade,
            'shared_block_ids' => $sharedBlockIds,
            'prompt' => $completion->form_prompt,
            'type' => $completion->type,
            'status' => $completion->status,
            'execution' => FormChatResult::auditMetadata($this->aiExecution($completion)),
            'created_at' => $started?->toIso8601String(),
            // Only meaningful once the job has stopped moving: on a pending row
            // `updated_at` is the moment it was queued, and reporting that as a
            // duration would describe every waiting job as instant. A settled
            // row whose timestamps are equal was never actually timed — no
            // generation runs in under a millisecond — so that reads as unknown
            // rather than as a measurement of zero.
            'duration_ms' => $settled && $started && $finished
                ? (max(0, (int) round($started->diffInMilliseconds($finished))) ?: null)
                : null,
            'error' => $completion->error,
            // Only the reply text the author saw. The stored result may also
            // contain the complete form, settings patches and internal
            // execution details; those stay server-side.
            'assistant' => $this->aiConversationReply($completion),
            // Whether the author paid for this turn, and whether they got it
            // back. Between them these answer the quota disputes that currently
            // require reading the table by hand.
            'charged' => $completion->wasCharged(),
            'refunded' => $completion->wasRefunded() ? [
                'at' => $completion->refunded_at?->toIso8601String(),
                'reason' => $completion->refund_reason,
            ] : null,
            // A generation built from an uploaded document rides on the read
            // that preceded it; without this the pair reads as two unrelated
            // requests, one of which mysteriously cost nothing.
            'source_completion_id' => $completion->source_completion_id,
            'plan_features' => $this->aiPlanFeatures($completion),
            'attachments' => $this->aiAttachments($completion),
            // What a document import covered. "Only the first page came back"
            // is answered by the pages the reader read and the questions that
            // landed, not by re-reading the file.
            'import' => $this->aiImportFacts($completion),
            'actor' => $completion->user ? [
                'id' => $completion->user->id,
                'name' => $completion->user->name,
                'email' => $completion->user->email,
            ] : null,
        ];
    }

    /**
     * Admin attachment metadata only. Never return storage paths.
     *
     * @return list<array<string, mixed>>
     */
    private function aiAttachments(AiFormCompletion $completion): array
    {
        $context = $completion->context ?? [];
        $expiresAt = $completion->attachments_expire_at;
        $purgedAt = is_string($context['attachments_purged_at'] ?? null)
            ? $context['attachments_purged_at']
            : null;
        $available = $expiresAt !== null && $expiresAt->isFuture() && $purgedAt === null;

        if ($completion->type === AiFormCompletion::TYPE_FORM_DOCUMENT) {
            $name = (string) ($context['file_name'] ?? '');
            if ($name === '') {
                return [];
            }

            return [[
                'id' => 'document',
                'name' => $name,
                'mime_type' => (string) ($context['mime_type'] ?? 'application/octet-stream'),
                'size' => (int) ($context['file_size'] ?? 0),
                'available' => $available,
                'expires_at' => $expiresAt?->toIso8601String(),
                'purged_at' => $purgedAt,
            ]];
        }

        $attachments = is_array($context['attachments'] ?? null) ? $context['attachments'] : [];

        return array_values(array_filter(array_map(
            function ($attachment) use ($available, $expiresAt, $purgedAt): ?array {
                if (! is_array($attachment)) {
                    return null;
                }

                return [
                    'id' => (string) ($attachment['id'] ?? ''),
                    'name' => (string) ($attachment['name'] ?? ''),
                    'mime_type' => (string) ($attachment['mime_type'] ?? 'application/octet-stream'),
                    'size' => (int) ($attachment['size'] ?? 0),
                    'available' => $available,
                    'expires_at' => $expiresAt?->toIso8601String(),
                    'purged_at' => $purgedAt,
                ];
            },
            $attachments,
        )));
    }

    /**
     * The user-facing half of a conversational AI turn.
     *
     * Whole-form, field and formula completions store generated payloads rather
     * than a chat reply, so their result must never be treated as prose. Chat
     * completions have an explicit summary/answer contract; returning only
     * those strings and the already-bounded limitations reconstructs the
     * conversation without exposing the form snapshot or model operations.
     *
     * @return array{
     *   summary: string|null,
     *   answer: string|null,
     *   changes: list<array{type: string, name: string, field_type: string|null}>,
     *   limitations: list<string>
     * }|null
     */
    private function aiConversationReply(AiFormCompletion $completion): ?array
    {
        if ($completion->type !== AiFormCompletion::TYPE_FORM_CHAT) {
            return null;
        }

        $result = $completion->getAttribute('result');
        if (is_string($result)) {
            $result = json_decode($result, true);
        }

        if (! is_array($result)) {
            return null;
        }

        $summary = is_string($result['summary'] ?? null) ? trim($result['summary']) : null;
        $answer = is_string($result['answer'] ?? null) ? trim($result['answer']) : null;
        $changes = collect(is_array($result['changes'] ?? null) ? $result['changes'] : [])
            ->filter(fn ($change) => is_array($change) && is_string($change['type'] ?? null))
            ->map(fn ($change) => [
                'type' => $change['type'],
                'name' => is_scalar($change['name'] ?? null) ? (string) $change['name'] : '',
                'field_type' => is_string($change['field_type'] ?? null) ? $change['field_type'] : null,
            ])
            ->values()
            ->all();
        $limitations = array_values(array_filter(
            is_array($result['limitations'] ?? null) ? $result['limitations'] : [],
            static fn ($value) => is_string($value) && trim($value) !== ''
        ));

        if (($summary === null || $summary === '')
            && ($answer === null || $answer === '')
            && $changes === []
            && $limitations === []) {
            return null;
        }

        return [
            'summary' => $summary !== '' ? $summary : null,
            'answer' => $answer !== '' ? $answer : null,
            'changes' => $changes,
            'limitations' => $limitations,
        ];
    }

    /**
     * The counts behind a document import, or null when the row imported none.
     *
     * @return array{questions: ?int, fields: ?int, limit: ?int, over_limit: bool, pages_read: ?int, pages_total: ?int}|null
     */
    private function aiImportFacts(AiFormCompletion $completion): ?array
    {
        $result = $completion->getAttribute('result');
        if (is_string($result)) {
            $result = json_decode($result, true);
        }
        if (! is_array($result)) {
            return null;
        }

        $receipt = is_array($result['document_import'] ?? null) ? $result['document_import'] : null;
        $report = is_array($result['import_report'] ?? null) ? $result['import_report'] : null;
        if ($receipt === null && $report === null) {
            return null;
        }

        $int = static fn (mixed $value): ?int => is_int($value) ? $value : null;

        return [
            'questions' => $int($receipt['imported'] ?? null),
            'fields' => $int($receipt['fields'] ?? null),
            'limit' => $int($receipt['limit'] ?? null),
            'over_limit' => ($receipt['over_limit'] ?? false) === true,
            'pages_read' => $int($receipt['pages_read'] ?? $report['pages_read'] ?? null),
            'pages_total' => $int($receipt['pages_total'] ?? $report['pages_total'] ?? null),
        ];
    }

    /**
     * The chat turn's audit block, from whichever shape the row arrived in.
     *
     * Linked rows are selected with a `result->execution` alias; unlinked ones
     * are loaded whole so their block ids can be read, and then carry the full
     * `result` instead. Reading only the alias would silently blank the
     * execution counts on exactly the rows this panel added.
     */
    private function aiExecution(AiFormCompletion $completion): mixed
    {
        $alias = $completion->getAttribute('execution');

        if ($alias !== null) {
            return $alias;
        }

        $result = $completion->getAttribute('result');

        if (is_string($result)) {
            $result = json_decode($result, true);
        }

        return is_array($result) ? ($result['execution'] ?? null) : null;
    }

    /**
     * The entitlements the generation ran under.
     *
     * "The AI refused to add a payment block" is answered by what the account
     * could do at the time, not by what it can do now. Only the boolean
     * capability map and the field cap are published; the rest of
     * `generation_params` is prompt-shaping input, not an operator fact.
     *
     * @return array<string, mixed>|null
     */
    private function aiPlanFeatures(AiFormCompletion $completion): ?array
    {
        $params = $completion->generation_params;

        if (!is_array($params)) {
            return null;
        }

        $features = $params[GeneratedFormCapabilities::PARAM_KEY] ?? null;
        $enabled = is_array($features)
            ? array_keys(array_filter($features, static fn ($value) => $value === true))
            : [];

        if ($enabled === [] && !isset($params['field_limit'])) {
            return null;
        }

        return [
            'enabled' => array_values($enabled),
            'field_limit' => isset($params['field_limit']) ? (int) $params['field_limit'] : null,
        ];
    }

    /**
     * Where this form came from and what came from it.
     *
     * A duplicate carries its source's blocks, wording, and settings but none
     * of its history, so without this the copy of an AI-built form reports
     * itself as hand-written and the operator reading the panel believes it.
     *
     * @return array<string, mixed>
     */
    private function lineage(Form $form): array
    {
        $parent = $form->copiedFrom;

        return [
            'copied_from' => $parent === null ? null : [
                'id' => $parent->id,
                'slug' => $parent->slug,
                'title' => $parent->title,
                'deleted' => $parent->deleted_at !== null,
                // Whether following the thread is worth the operator's click.
                'ai_completions' => $parent->aiCompletions()->count(),
            ],
            'copies' => $form->copies()
                ->latest('created_at')
                ->limit(self::LINEAGE_COPY_LIMIT)
                ->get(['id', 'slug', 'title', 'created_at'])
                ->map(fn (Form $copy) => [
                    'id' => $copy->id,
                    'slug' => $copy->slug,
                    'title' => $copy->title,
                    'created_at' => $copy->created_at?->toIso8601String(),
                ])
                ->all(),
            'copies_total' => $form->copies()->count(),
        ];
    }

    /**
     * Who changed this form, and when.
     *
     * `form_versions` already snapshots every update, but nothing read it from
     * the support side — so "it worked yesterday" could only be answered by
     * asking the customer what they changed. The snapshot itself is not
     * published: it is a whole form, and the question here is who and when.
     *
     * @return array<string, mixed>
     */
    private function editHistory(Form $form): array
    {
        return [
            'total' => $form->versions()->count(),
            'items' => $form->versions()
                ->with('creator:id,name,email')
                ->limit(self::EDIT_HISTORY_LIMIT)
                ->get(['id', 'form_id', 'creator_id', 'created_at'])
                ->map(fn ($version) => [
                    'id' => $version->id,
                    'at' => $version->created_at?->toIso8601String(),
                    'actor' => $version->creator ? [
                        'id' => $version->creator->id,
                        'name' => $version->creator->name,
                        'email' => $version->creator->email,
                    ] : null,
                ])
                ->all(),
        ];
    }

    /**
     * Every block this form collects, in order.
     *
     * The read-only preview above already renders all of this, but a preview
     * cannot be scanned for "which field is the one called `email_2`" or read
     * at all on a form with a hundred blocks. This is the same content in the
     * form an operator matching a support screenshot to a field id needs.
     *
     * @return list<array<string, mixed>>
     */
    private function fieldInventory(Form $form): array
    {
        $properties = is_array($form->properties) ? $form->properties : [];
        $inventory = [];

        foreach ($properties as $index => $block) {
            if (!is_array($block)) {
                continue;
            }

            $type = $block['type'] ?? null;

            $inventory[] = [
                'index' => $index,
                'id' => is_string($block['id'] ?? null) ? $block['id'] : null,
                'name' => $block['name'] ?? null,
                'type' => is_string($type) ? $type : null,
                'input' => self::isInputBlock($block),
                'required' => (bool) ($block['required'] ?? false),
                'hidden' => (bool) ($block['hidden'] ?? false),
                'disabled' => (bool) ($block['disabled'] ?? false),
                'has_logic' => !empty($block['logic']),
            ];
        }

        return $inventory;
    }

    /**
     * Per-day usage for the trailing window.
     *
     * Views come from the daily rollup plus any not-yet-rolled-up rows in
     * `form_views`, which is exactly how `views_count` is defined, so the
     * chart and the headline number cannot disagree. Submissions are counted
     * from the submissions table rather than from the rollup's own
     * `submissions` figure for the same reason — the rollup is an estimate,
     * the rows are the truth, and the headline count uses the rows.
     *
     * @return array<int, array{date: string, views: int, submissions: int}>
     */
    private function usageSeries(Form $form, Carbon $since): array
    {
        $statistics = $form->statistics()
            ->where('date', '>=', $since->toDateString())
            ->pluck('data', 'date');

        $liveViews = $form->views()
            ->where('created_at', '>=', $since)
            ->selectRaw('date(created_at) as day, count(*) as total')
            ->groupBy('day')
            ->pluck('total', 'day');

        $submissions = $form->submissions()
            ->where('status', FormSubmission::STATUS_COMPLETED)
            ->where('created_at', '>=', $since)
            ->selectRaw('date(created_at) as day, count(*) as total')
            ->groupBy('day')
            ->pluck('total', 'day');

        $normalise = fn ($collection) => collect($collection)
            ->mapWithKeys(fn ($value, $key) => [Carbon::parse((string) $key)->toDateString() => (int) $value]);

        $liveViews = $normalise($liveViews);
        $submissions = $normalise($submissions);
        $statistics = collect($statistics)
            ->mapWithKeys(function ($data, $key) {
                $decoded = is_string($data) ? json_decode($data, true) : $data;

                return [Carbon::parse((string) $key)->toDateString() => (int) ($decoded['views'] ?? 0)];
            });

        // Dense, zero-filled: gaps in a sparse series read as "no data" when
        // they actually mean "nobody opened the form that day".
        $days = [];
        for ($offset = 0; $offset < self::USAGE_WINDOW_DAYS; $offset++) {
            $date = $since->copy()->addDays($offset)->toDateString();
            $days[] = [
                'date' => $date,
                'views' => ($statistics[$date] ?? 0) + ($liveViews[$date] ?? 0),
                'submissions' => $submissions[$date] ?? 0,
            ];
        }

        return $days;
    }

    /**
     * The state the form is *actually* in, which is frequently not what the
     * `visibility` column says: a form marked public stops accepting answers
     * once its closing date passes or its submission quota fills up, and a
     * soft-deleted form is not reachable at all regardless of visibility.
     * Showing the raw column is how an operator ends up debugging a form
     * that closed itself three weeks ago.
     *
     * @return array<string, mixed>
     */
    private function lifecycleState(Form $form, int $submissions): array
    {
        $closesAt = $form->closes_at;
        $closedByDate = $closesAt !== null && Carbon::now()->gt(Carbon::parse($closesAt));
        $limit = $form->max_submissions_count ? (int) $form->max_submissions_count : null;
        $limitReached = $limit !== null && $submissions >= $limit;

        return [
            'effective' => self::effectiveState(
                deleted: $form->deleted_at !== null,
                visibility: (string) $form->visibility,
                closedByDate: $closedByDate,
                limitReached: $limitReached,
            ),
            'visibility' => $form->visibility,
            'deleted_at' => optional($form->deleted_at)?->toIso8601String(),
            'closes_at' => $closesAt,
            'closed_by_date' => $closedByDate,
            'max_submissions_count' => $limit,
            'limit_reached' => $limitReached,
            'has_password' => (bool) $form->has_password,
            'use_captcha' => (bool) $form->use_captcha,
            'captcha_provider' => $form->use_captcha ? $form->captcha_provider : null,
            'can_be_indexed' => (bool) $form->can_be_indexed,
            'editable_submissions' => (bool) $form->editable_submissions,
            'custom_domain' => $form->custom_domain,
        ];
    }

    /**
     * Single source of truth for the lifecycle vocabulary, shared with
     * `FormSummaryResource` so a row and its detail page can never disagree.
     */
    public static function effectiveState(
        bool $deleted,
        string $visibility,
        bool $closedByDate,
        bool $limitReached,
    ): string {
        if ($deleted) {
            return 'deleted';
        }

        // A draft is not reachable by respondents at all, so a closing date
        // or a full quota on top of it changes nothing an operator can act on.
        if ($visibility !== 'public') {
            return $visibility === 'closed' ? 'closed' : 'draft';
        }

        if ($closedByDate) {
            return 'closed_by_date';
        }

        if ($limitReached) {
            return 'limit_reached';
        }

        return 'public';
    }

    /**
     * Layout blocks (`nf-text`, `nf-page-break`, dividers, images) are not
     * questions; counting them as fields overstates how big a form is.
     */
    private static function isInputBlock(mixed $block): bool
    {
        $type = is_array($block) ? ($block['type'] ?? null) : null;

        return is_string($type) && !str_starts_with($type, 'nf-');
    }

    /**
     * Clone a customer's form into the acting admin's own workspace so it can
     * be inspected, edited, and submitted against for support/debugging
     * without ever touching the customer's form.
     *
     * The copy is deliberately inert: it lands as a `draft`, gets a fresh
     * slug, drops the source's submissions, views, integrations, folder,
     * custom domain, analytics tag and access password, and has any Pro flag
     * the admin's own workspace isn't entitled to stripped at write time.
     */
    public function clone(Request $request, string $slug, FormDefinitionOperations $definitions)
    {
        $request->validate([
            'workspace_id' => 'nullable|integer',
        ]);

        $admin = $request->user();

        $form = Form::withTrashed()
            ->with('workspace')
            ->where('slug', $slug)
            ->firstOrFail();

        $target = $this->resolveTargetWorkspace($admin, $request->input('workspace_id'), $form);
        $this->authorize('cloneAsAdmin', $form);
        $expected = FormRevision::fromRequest($request, $form);

        $stripWarningRecords = [];

        try {
            $copy = $definitions->locked($admin, $form, $expected, function (Form $form) use ($admin, $target, &$stripWarningRecords) {
                $copy = $form->replicate();

                $copy->workspace_id = $target->id;
                $copy->creator_id = $admin->id;
                $copy->deleted_at = null;
                // Where this copy came from, so the support record can say so
                // and can show the customer's AI history as inherited rather
                // than reporting that the clone was written by hand.
                $copy->copied_from_form_id = $form->id;

                // replicate() carries the source's loaded relations over, and
                // reassigning workspace_id does not refresh them. Without this the
                // serialized copy would describe the *customer's* workspace — plan
                // tier, entitlements, limits and all — back to the admin.
                $copy->setRelation('workspace', $target);

                // Never inherit anything that could reach the customer's
                // respondents, their analytics, or collide with their
                // published form.
                $copy->visibility = 'draft';
                $copy->published_at = null;
                $copy->custom_domain = null;
                $copy->password = null;
                $copy->folder_id = null;
                $copy->pinned_at = null;
                $copy->removed_properties = [];
                // The customer's measurement id would otherwise receive every
                // pageview and test submission the admin makes on the copy.
                // Empty array, not null: the column is NOT NULL.
                $copy->analytics = [];
                // Submission numbering restarts; carrying the source's counter
                // over makes the first test answer look like answer #4,318.
                $copy->auto_increment_sequence = 0;
                $copy->auto_increment_state = null;

                // Set before the slug is resolved: HasSlug derives the slug from
                // the title on insert only, so titling the copy afterwards (as
                // this used to) left it wearing a slug spelled like the
                // customer's form.
                $copy->title = trans('messages.form.admin_clone_prefix') . $form->title;

                // Mirrors FormController::duplicate — UUID slugs stay UUIDs,
                // human slugs are regenerated by HasSlug on insert. Nulling is
                // what tells HasSlug the copied slug was not a deliberate
                // choice; the generator appends a random suffix and Spatie
                // still de-duplicates, so the new slug is unique either way.
                $copy->slug = Str::isUuid($copy->slug) ? (string) Str::uuid() : null;

                $stripWarningRecords = PlanPolicy::coerceProFormFlagsOnModel($copy, $target);

                // The customer's payment terminal stays theirs: a copy in
                // another workspace has to be pointed at one of its own.
                if ($target->id !== $form->workspace_id) {
                    $copy->properties = PaymentBlock::withoutConnections($copy->properties);
                }

                // One save, so the row is never briefly visible carrying Pro
                // flags this workspace is not entitled to and the `saved`
                // listeners run once instead of twice.
                $copy->save();

                return $copy;
            }, 'cloneAsAdmin', [$target->id]);
        } catch (Throwable $exception) {
            // A clone that blew up halfway is exactly the event an operator
            // will later swear never happened.
            AdminAuditLogger::logFailure(
                'form.admin_clone',
                targetType: $form,
                summary: 'Form clone failed',
                meta: [
                    'source_form_id' => $form->id,
                    'source_slug' => $form->slug,
                    'target_workspace_id' => $target->id,
                    'error' => mb_substr($exception->getMessage(), 0, 500),
                ],
            );

            throw $exception;
        }

        AdminAuditLogger::log(
            'form.admin_clone',
            targetType: $form,
            summary: 'Cloned form into admin workspace',
            meta: [
                'source_form_id' => $form->id,
                'source_slug' => $form->slug,
                'source_workspace_id' => $form->workspace_id,
                'clone_form_id' => $copy->id,
                'clone_slug' => $copy->slug,
                'clone_workspace_id' => $target->id,
            ],
        );

        $payload = [
            'message' => trans('messages.form.admin_cloned'),
            'new_form' => new FormResource($copy),
        ];

        $stripWarnings = PlanPolicy::buildStripWarnings($stripWarningRecords);
        if (!empty($stripWarnings)) {
            $payload['plan_strip_warnings'] = $stripWarnings;
        }

        return $this->success($payload)->header('ETag', $copy->definitionEtag());
    }

    /**
     * Pick the workspace the clone lands in. An explicit `workspace_id` must
     * be one the admin actually belongs to with write access — admin rights
     * grant visibility over other people's forms, never write access to other
     * people's workspaces. Rejections are audited: an admin trying to write
     * into a workspace they do not belong to is worth a record.
     */
    private function resolveTargetWorkspace($admin, $workspaceId, ?Form $form = null): Workspace
    {
        if ($workspaceId !== null) {
            $workspace = $admin->workspaces()->where('workspaces.id', $workspaceId)->first();
            $this->abortCloneIf(
                $workspace === null,
                403,
                trans('messages.form.admin_clone_workspace_forbidden'),
                $form,
                ['requested_workspace_id' => (int) $workspaceId, 'reason' => 'not_a_member'],
            );
        } else {
            $workspace = $admin->workspaces()->orderBy('workspaces.id')->first();
            $this->abortCloneIf(
                $workspace === null,
                422,
                trans('messages.form.admin_clone_no_workspace'),
                $form,
                ['reason' => 'no_workspace'],
            );
        }

        $this->abortCloneIf(
            $workspace->isReadonlyUser($admin),
            403,
            trans('messages.form.admin_clone_workspace_forbidden'),
            $form,
            ['requested_workspace_id' => $workspace->id, 'reason' => 'readonly_member'],
        );

        return $workspace;
    }

    /**
     * @param  array<string, mixed>  $meta
     */
    private function abortCloneIf(bool $condition, int $status, string $message, ?Form $form, array $meta): void
    {
        if (!$condition) {
            return;
        }

        AdminAuditLogger::logFailure(
            'form.admin_clone',
            targetType: $form,
            summary: 'Form clone rejected',
            meta: $meta + ['status' => $status],
        );

        abort($status, $message);
    }
}
