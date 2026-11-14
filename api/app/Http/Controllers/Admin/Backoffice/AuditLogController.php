<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Admin\Backoffice\Concerns\SortsBackofficeLists;
use App\Http\Controllers\Controller;
use App\Http\Resources\Admin\Backoffice\AuditLogResource;
use App\Models\AdminAuditLog;
use App\Models\Billing\Subscription;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection as EloquentCollection;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use Throwable;

/**
 * Read-only view over the platform event log. The table is append-only — there
 * is intentionally no delete/update endpoint here; retention is enforced by
 * `audit:prune` against a config, not by anything an operator can call.
 *
 * The log now spans everything from a guest opening a pricing page to a
 * moderator blocking an account, which changes what this endpoint has to do.
 * The old questions were narrow ("what did this admin do last Tuesday") and a
 * handful of filters answered them. The new ones are investigative — "show me
 * this visitor's whole journey", "what did people search for before they left",
 * "which forms changed this week and by whom" — and they share one property:
 * they must all run in SQL. A log that only narrows the page you happen to be
 * looking at is a log you cannot trust.
 */
class AuditLogController extends Controller
{
    use SortsBackofficeLists;

    public const PER_PAGE_DEFAULT = 50;
    public const PER_PAGE_MAX = 200;

    /**
     * How long the filter vocabulary (distinct actions/targets/actors) is
     * cached. The key carries the table's high-water mark, so a new audit row
     * invalidates it immediately and the TTL is only a floor on memory use.
     */
    public const FACET_TTL = 300;

    /** Upper bound on each facet list, so the payload cannot grow unbounded. */
    public const FACET_LIMIT = 200;

    /**
     * Target types this endpoint knows how to resolve into a human label.
     * Keys are the normalised (lower-cased, un-namespaced) form of whatever
     * `target_type` holds — writers store either a short name (`User`) or an
     * FQCN (`App\Models\User`) depending on how the logger was called.
     *
     * @var array<string, class-string>
     */
    private const TARGET_MODELS = [
        'user' => User::class,
        'form' => Form::class,
        'workspace' => Workspace::class,
        'subscription' => Subscription::class,
        'formsubmission' => FormSubmission::class,
        'formintegration' => FormIntegration::class,
    ];

    /**
     * @return array<string, array{0: string|\Closure, 1: string}>
     */
    public static function sorts(): array
    {
        return [
            'newest' => ['created_at', 'desc'],
            'oldest' => ['created_at', 'asc'],
            'action' => ['action', 'asc'],
            'action_desc' => ['action', 'desc'],
            'category' => ['category', 'asc'],
            'category_desc' => ['category', 'desc'],
        ];
    }

    public function __construct()
    {
        $this->middleware(['auth:api', 'admin']);
    }

    public function index(Request $request)
    {
        $request->validate($this->rules());

        $perPage = (int) $request->input('per_page', self::PER_PAGE_DEFAULT);

        $query = AdminAuditLog::query()->with('actor:id,name,email');

        $this->applyBackofficeSort($query, $request->input('sort'), self::sorts(), 'newest');
        $this->applyFilters($query, $request);

        // The counts have to reflect the same filters as the rows, minus the
        // page — an operator reading "3 failures" next to a page of successes
        // would be reading a number about a different query.
        $stats = $this->stats(clone $query);

        $paginator = $query->paginate($perPage)->withQueryString();

        $this->resolveTargets($paginator->getCollection());

        return AuditLogResource::collection($paginator)
            ->additional(['meta' => [
                'facets' => $this->facets(),
                'stats' => $stats,
            ]]);
    }

    /**
     * Everything one browser did, oldest first.
     *
     * Separate from `index` because it is a different question with a different
     * default order: the list answers "what happened", this answers "what did
     * *they* do, in order", and reading a journey newest-first is reading it
     * backwards. Capped rather than paginated — a session is a bounded story,
     * and an operator wants all of it on one screen or none of it.
     */
    public function session(Request $request, string $sessionId)
    {
        $request->validate([
            'limit' => 'nullable|integer|min:1|max:500',
        ]);

        if (preg_match('/^[A-Za-z0-9_-]{8,64}$/', $sessionId) !== 1) {
            return response()->json(['message' => 'Invalid session identifier.'], 422);
        }

        $logs = AdminAuditLog::query()
            ->with('actor:id,name,email')
            ->forSession($sessionId)
            ->orderBy('created_at')
            ->orderBy('id')
            ->limit((int) $request->input('limit', 200))
            ->get();

        $this->resolveTargets($logs);

        $first = $logs->first();
        $last = $logs->last();

        return AuditLogResource::collection($logs)->additional(['meta' => [
            'session_id' => $sessionId,
            'count' => $logs->count(),
            'started_at' => $first?->created_at?->toIso8601String(),
            'ended_at' => $last?->created_at?->toIso8601String(),
            // A journey's identity is the visitor, and the visitor may have
            // signed in halfway through — so both the anonymous and the
            // identified halves are reported rather than just the latest.
            'actors' => $logs->pluck('actor_id')->filter()->unique()->values(),
            'ips' => $logs->pluck('ip')->filter()->unique()->values(),
        ]]);
    }

    /**
     * @return array<string, mixed>
     */
    private function rules(): array
    {
        return [
            'actor_id' => 'nullable|integer|min:1',
            'actor_role' => 'nullable|in:all,' . AdminAuditLog::ROLE_ADMIN . ',' . AdminAuditLog::ROLE_MODERATOR,
            'actor_type' => 'nullable|in:all,' . implode(',', AdminAuditLog::actorTypes()),
            'category' => 'nullable|string|max:24',
            'exclude_category' => 'nullable|string|max:255',
            'action' => 'nullable|string|max:96',
            'target_type' => 'nullable|string|max:64',
            'target_id' => 'nullable|string|max:64',
            'workspace_id' => 'nullable|integer|min:1',
            'session_id' => 'nullable|string|max:64',
            'ip' => 'nullable|string|max:64',
            'country' => 'nullable|string|max:2',
            'device' => 'nullable|in:all,desktop,mobile,tablet,bot',
            'url' => 'nullable|string|max:255',
            'search_query' => 'nullable|string|max:255',
            'has_search' => 'nullable|boolean',
            'status' => 'nullable|in:all,' . AdminAuditLog::STATUS_SUCCESS . ',' . AdminAuditLog::STATUS_FAILURE,
            'from' => 'nullable|date',
            'to' => 'nullable|date|after_or_equal:from',
            'q' => 'nullable|string|max:255',
            'per_page' => 'nullable|integer|min:1|max:' . self::PER_PAGE_MAX,
            'sort' => $this->backofficeSortRule(self::sorts()),
        ];
    }

    /**
     * @param  Builder<AdminAuditLog>  $query
     */
    private function applyFilters(Builder $query, Request $request): void
    {
        $status = (string) $request->input('status', 'all');
        $actorRole = (string) $request->input('actor_role', 'all');
        $actorType = (string) $request->input('actor_type', 'all');
        $device = (string) $request->input('device', 'all');
        $q = trim((string) $request->input('q', ''));

        if ($actorId = $request->input('actor_id')) {
            $query->where('actor_id', $actorId);
        }

        if ($actorRole !== '' && $actorRole !== 'all') {
            $query->where('actor_role', $actorRole);
        }

        if ($actorType !== '' && $actorType !== 'all') {
            $query->where('actor_type', $actorType);
        }

        // Multi-select: `category=form,integration`. Comma-separated rather
        // than repeated keys so a filtered view stays a shareable URL.
        if ($categories = $this->list($request->input('category'), AdminAuditLog::categories())) {
            $query->whereIn('category', $categories);
        }

        /*
         * Exclusion is not the same control as selection, and this screen needs
         * both. Page views outnumber everything else by orders of magnitude, so
         * the common request is "all of it *except* navigation" — expressible
         * as a selection only by ticking nine boxes and re-ticking them every
         * time a category is added.
         */
        if ($excluded = $this->list($request->input('exclude_category'), AdminAuditLog::categories())) {
            $query->whereNotIn('category', $excluded);
        }

        if ($actions = $this->list($request->input('action'))) {
            $query->whereIn('action', $actions);
        }

        if ($targetType = $request->input('target_type')) {
            $query->whereIn('target_type', $this->targetTypeCandidates($targetType));
        }

        if (trim((string) $request->input('target_id', '')) !== '') {
            $query->where('target_id', trim((string) $request->input('target_id')));
        }

        if ($workspaceId = $request->input('workspace_id')) {
            $query->where('workspace_id', $workspaceId);
        }

        if (trim((string) $request->input('session_id', '')) !== '') {
            $query->where('session_id', trim((string) $request->input('session_id')));
        }

        if (trim((string) $request->input('ip', '')) !== '') {
            $query->where('ip', trim((string) $request->input('ip')));
        }

        if ($country = trim((string) $request->input('country', ''))) {
            $query->where('country', Str::upper($country));
        }

        if ($device !== '' && $device !== 'all') {
            $query->where('device', $device);
        }

        if ($url = trim((string) $request->input('url', ''))) {
            $this->applyLike($query, 'url', $url);
        }

        if ($searchQuery = trim((string) $request->input('search_query', ''))) {
            $this->applyLike($query, 'search_query', $searchQuery);
        }

        // "Show me only the rows that carry a search term" — the fastest route
        // to what visitors are actually looking for, without guessing a term.
        if ($request->boolean('has_search')) {
            $query->whereNotNull('search_query')->where('search_query', '!=', '');
        }

        if ($status !== 'all') {
            $query->where('status', $status);
        }

        if ($from = $this->boundary($request->input('from'), false)) {
            $query->where('created_at', '>=', $from);
        }

        if ($to = $this->boundary($request->input('to'), true)) {
            $query->where('created_at', '<=', $to);
        }

        if ($q !== '') {
            $this->applySearch($query, $q);
        }
    }

    /**
     * Split a comma-separated filter, optionally restricted to a known
     * vocabulary so an arbitrary string never reaches the query.
     *
     * @param  array<int, string>|null  $allowed
     * @return array<int, string>
     */
    private function list(mixed $value, ?array $allowed = null): array
    {
        $raw = trim((string) $value);
        if ($raw === '' || $raw === 'all') {
            return [];
        }

        $items = array_values(array_filter(
            array_map('trim', explode(',', $raw)),
            static fn (string $item) => $item !== '' && $item !== 'all',
        ));

        if ($allowed !== null) {
            $items = array_values(array_intersect($items, $allowed));
        }

        return array_slice(array_unique($items), 0, 50);
    }

    /**
     * Free-text search across everything an operator plausibly pastes into the
     * box: part of an action key, the stored summary, an actor's name or email
     * (including one snapshotted from a since-deleted account), a URL, a
     * search term, an IP, a visitor id, or a bare target id copied out of
     * another tab.
     *
     * Postgres `LIKE` is case-sensitive, so `Dana@Example.com` would miss the
     * lower-cased address on file; SQLite's `LIKE` already folds ASCII case, so
     * the two engines agree. `%` and `_` are escaped — and the escape character
     * declared, which SQLite requires — or a search for `%` would quietly match
     * every row in the table.
     *
     * @param  Builder<AdminAuditLog>  $query
     */
    private function applySearch(Builder $query, string $q): void
    {
        $operator = $this->likeOperator($query);
        $like = $this->likeTerm($q);

        $query->where(function ($inner) use ($like, $operator, $q) {
            $inner->whereRaw("action {$operator} ? ESCAPE ?", [$like, '\\'])
                ->orWhereRaw("summary {$operator} ? ESCAPE ?", [$like, '\\'])
                ->orWhereRaw("ip {$operator} ? ESCAPE ?", [$like, '\\'])
                ->orWhereRaw("target_type {$operator} ? ESCAPE ?", [$like, '\\'])
                ->orWhereRaw("url {$operator} ? ESCAPE ?", [$like, '\\'])
                ->orWhereRaw("search_query {$operator} ? ESCAPE ?", [$like, '\\'])
                // The snapshotted identity, not just the relation: a guest row
                // has no actor to join to, and a deleted user's rows keep the
                // email here and nowhere else.
                ->orWhereRaw("actor_email {$operator} ? ESCAPE ?", [$like, '\\'])
                ->orWhereRaw("actor_name {$operator} ? ESCAPE ?", [$like, '\\'])
                ->orWhereHas('actor', function ($actor) use ($like, $operator) {
                    $actor->whereRaw("email {$operator} ? ESCAPE ?", [$like, '\\'])
                        ->orWhereRaw("name {$operator} ? ESCAPE ?", [$like, '\\']);
                })
                // Ids match exactly: `71` should find the rows about user 71,
                // not every id that happens to contain a 7.
                ->orWhere('target_id', $q)
                ->orWhere('session_id', $q);
        });
    }

    /**
     * @param  Builder<AdminAuditLog>  $query
     */
    private function applyLike(Builder $query, string $column, string $term): void
    {
        $query->whereRaw(
            "{$column} {$this->likeOperator($query)} ? ESCAPE ?",
            [$this->likeTerm($term), '\\'],
        );
    }

    /**
     * @param  Builder<AdminAuditLog>  $query
     */
    private function likeOperator(Builder $query): string
    {
        return $query->getConnection()->getDriverName() === 'pgsql' ? 'ILIKE' : 'LIKE';
    }

    private function likeTerm(string $term): string
    {
        return '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $term) . '%';
    }

    /**
     * Totals for the current filter, so the header can say what the operator is
     * looking at without a second round trip and without lying about scope.
     *
     * The eager-loaded relation and the ordering are stripped first: neither
     * survives a `GROUP BY` meaningfully, and Postgres rejects an `ORDER BY`
     * on a column that is not grouped.
     *
     * @param  Builder<AdminAuditLog>  $query
     * @return array{total: int, failures: int, by_category: array<string, int>, actors: int, sessions: int}
     */
    private function stats(Builder $query): array
    {
        $base = $query->setEagerLoads([])->reorder();

        $byCategory = (clone $base)
            ->select('category')
            ->selectRaw('count(*) as aggregate')
            ->groupBy('category')
            ->pluck('aggregate', 'category')
            ->map(fn ($count) => (int) $count)
            ->all();

        return [
            'total' => array_sum($byCategory),
            'failures' => (int) (clone $base)->where('status', AdminAuditLog::STATUS_FAILURE)->count(),
            'by_category' => $byCategory,
            'actors' => (int) (clone $base)->distinct()->count('actor_id'),
            'sessions' => (int) (clone $base)->whereNotNull('session_id')->distinct()->count('session_id'),
        ];
    }

    /**
     * Interpret a range boundary.
     *
     * A bare `YYYY-MM-DD` covers the whole of that day; anything carrying a time
     * — which is what the console sends, so that "last Tuesday" means Tuesday in
     * the operator's own timezone rather than in UTC — is taken at face value.
     *
     * The result is converted into the application timezone before it reaches
     * the query builder. The builder formats a `DateTimeInterface` with the
     * connection's date format and does *not* shift the zone, so a boundary that
     * arrived as `+03:00` would otherwise be compared, digit for digit, against
     * UTC timestamps — three hours of the range silently wrong at each end.
     */
    private function boundary(mixed $value, bool $endOfDay): ?Carbon
    {
        $raw = trim((string) $value);
        if ($raw === '') {
            return null;
        }

        try {
            $parsed = Carbon::parse($raw);
        } catch (Throwable) {
            return null;
        }

        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $raw)) {
            $parsed = $endOfDay ? $parsed->endOfDay() : $parsed->startOfDay();
        }

        return $parsed->setTimezone(config('app.timezone') ?: 'UTC');
    }

    /**
     * `target_type` is written inconsistently — `user`, `User` and
     * `App\Models\User` all appear in the table — so a filter has to match every
     * spelling. An `IN` list keeps the `(target_type, target_id)` index usable,
     * which a `lower()` comparison would not.
     *
     * @return array<int, string>
     */
    private function targetTypeCandidates(string $type): array
    {
        $normalized = self::normalizeTargetType($type);
        if ($normalized === null) {
            return [$type];
        }

        $candidates = [$type, $normalized, Str::studly($normalized)];
        if (isset(self::TARGET_MODELS[$normalized])) {
            $candidates[] = self::TARGET_MODELS[$normalized];
        }

        return array_values(array_unique($candidates));
    }

    /**
     * `App\Models\Forms\Form`, `Form` and `form` all mean the same thing.
     */
    public static function normalizeTargetType(?string $type): ?string
    {
        $raw = trim((string) $type);
        if ($raw === '') {
            return null;
        }

        return Str::lower(Str::afterLast($raw, '\\')) ?: null;
    }

    /**
     * Resolve each row's target into something an operator can read and click.
     *
     * Audit rows outlive their subjects, so "the workspace is gone" is a normal
     * outcome and has to be reported as such rather than rendered as a bare id.
     * Resolution is batched — one query per distinct target type per page, not
     * one per row — so this stays flat as the page size grows.
     *
     * @param  EloquentCollection<int, AdminAuditLog>  $logs
     */
    private function resolveTargets(EloquentCollection $logs): void
    {
        /** @var array<string, array<string, string>> $wanted */
        $wanted = [];

        foreach ($logs as $log) {
            $kind = self::normalizeTargetType($log->target_type);
            $log->setAttribute('target_kind', $kind);
            // `unknown` = a type this endpoint cannot resolve, which is not the
            // same claim as `missing` (looked for it; it is gone).
            $log->setAttribute('target_state', $kind === null ? null : 'unknown');

            if ($kind === null || !isset(self::TARGET_MODELS[$kind])) {
                continue;
            }

            $id = trim((string) $log->target_id);
            if ($id === '') {
                continue;
            }

            $wanted[$kind][$id] = $id;
        }

        foreach ($wanted as $kind => $ids) {
            $resolved = $this->lookupTargets($kind, array_values($ids));

            foreach ($logs as $log) {
                if ($log->getAttribute('target_kind') !== $kind) {
                    continue;
                }

                $id = trim((string) $log->target_id);
                if ($id === '') {
                    continue;
                }

                $hit = $resolved[$id] ?? null;
                $log->setAttribute('target_state', $hit ? 'found' : 'missing');
                $log->setAttribute('target_label', $hit['label'] ?? null);
                $log->setAttribute('target_reference', $hit['reference'] ?? null);
                $log->setAttribute('target_trashed', (bool) ($hit['trashed'] ?? false));
                $log->setAttribute('target_phone', $hit['phone'] ?? null);
            }
        }
    }

    /**
     * @param  array<int, string>  $ids
     * @return array<string, array{label: string, reference: string|null, trashed: bool}>
     */
    private function lookupTargets(string $kind, array $ids): array
    {
        $numeric = array_values(array_filter($ids, static fn ($id) => ctype_digit($id)));

        return match ($kind) {
            'user' => $numeric === [] ? [] : User::query()
                ->whereIn('id', $numeric)
                ->get(['id', 'name', 'email', 'phone'])
                ->mapWithKeys(fn (User $user) => [(string) $user->id => [
                    'label' => (string) ($user->name ?: $user->email),
                    'reference' => $user->email,
                    'trashed' => false,
                    // The account mobile travels with the target so a support
                    // follow-up does not need a second lookup.
                    'phone' => $user->phone,
                ]])->all(),

            // A trashed form still explains the row, so soft deletes resolve and
            // are flagged rather than reported as missing entirely.
            'form' => $numeric === [] ? [] : Form::withTrashed()
                ->whereIn('id', $numeric)
                ->get(['id', 'title', 'slug', 'deleted_at'])
                ->mapWithKeys(fn (Form $form) => [(string) $form->id => [
                    'label' => (string) ($form->title ?: $form->slug),
                    'reference' => $form->slug,
                    'trashed' => $form->deleted_at !== null,
                ]])->all(),

            'workspace' => $numeric === [] ? [] : Workspace::query()
                ->whereIn('id', $numeric)
                ->get(['id', 'name'])
                ->mapWithKeys(fn (Workspace $workspace) => [(string) $workspace->id => [
                    'label' => (string) ($workspace->name ?: ('#' . $workspace->id)),
                    'reference' => $workspace->name,
                    'trashed' => false,
                ]])->all(),

            // A submission has no name of its own; the form it belongs to is
            // the only thing that makes the row mean anything, so the label
            // borrows it and the link points there.
            'formsubmission' => $numeric === [] ? [] : FormSubmission::query()
                ->with('form:id,title,slug')
                ->whereIn('id', $numeric)
                ->get(['id', 'form_id'])
                ->mapWithKeys(fn (FormSubmission $submission) => [(string) $submission->id => [
                    'label' => (string) ($submission->form?->title ?: ('#' . $submission->id)),
                    'reference' => $submission->form?->slug,
                    'trashed' => false,
                ]])->all(),

            'formintegration' => $numeric === [] ? [] : FormIntegration::withTrashed()
                ->with('form:id,title,slug')
                ->whereIn('id', $numeric)
                ->get(['id', 'form_id', 'integration_id', 'deleted_at'])
                ->mapWithKeys(fn (FormIntegration $integration) => [(string) $integration->id => [
                    'label' => (string) ($integration->integration_id ?: ('#' . $integration->id)),
                    'reference' => $integration->form?->slug,
                    'trashed' => $integration->deleted_at !== null,
                ]])->all(),

            'subscription' => $this->lookupSubscriptions($ids, $numeric),

            default => [],
        };
    }

    /**
     * Paddle ids (`sub_…`) land in `target_id` as often as the local primary
     * key does, so both spellings resolve to the same row.
     *
     * @param  array<int, string>  $ids
     * @param  array<int, string>  $numeric
     * @return array<string, array{label: string, reference: string|null, trashed: bool}>
     */
    private function lookupSubscriptions(array $ids, array $numeric): array
    {
        $paddleIds = array_values(array_diff($ids, $numeric));
        if ($numeric === [] && $paddleIds === []) {
            return [];
        }

        $rows = Subscription::query()
            ->where(function ($inner) use ($numeric, $paddleIds) {
                if ($numeric !== []) {
                    $inner->orWhereIn('id', $numeric);
                }
                if ($paddleIds !== []) {
                    $inner->orWhereIn('paddle_id', $paddleIds);
                }
            })
            ->get(['id', 'paddle_id', 'status', 'type']);

        $map = [];
        foreach ($rows as $row) {
            $entry = [
                'label' => (string) ($row->paddle_id ?: ('#' . $row->id)),
                'reference' => $row->paddle_id,
                'trashed' => false,
            ];
            $map[(string) $row->id] = $entry;
            if ($row->paddle_id) {
                $map[(string) $row->paddle_id] = $entry;
            }
        }

        return $map;
    }

    /**
     * The filter vocabulary: the distinct actions, categories, target types,
     * actors, devices and countries that actually appear in the log.
     *
     * Free text was the wrong control for `action` — it is matched exactly, so
     * typing `user` returned nothing at all and read as an empty log. These
     * lists let the console offer the real values instead of asking an operator
     * to remember a dotted key.
     *
     * They are deliberately *not* narrowed by the current filters: someone
     * mid-filter still has to be able to switch to any other actor.
     *
     * The cache key used to carry `max(id)` — an exact version stamp for an
     * append-only table, so a new row showed up on the next request instead of
     * after a TTL. That stopped being affordable the moment this table started
     * receiving page views: a new row now arrives more or less continuously, so
     * the key changed on nearly every request, the cache never hit, and each
     * miss ran six `DISTINCT` scans over the largest table in the database
     * while writing yet another cache entry that would never be read.
     *
     * A flat TTL trades a few minutes of staleness in a filter dropdown — the
     * least consequential thing on the screen — for a bounded amount of work.
     *
     * @return array<string, mixed>
     */
    private function facets(): array
    {
        return Cache::remember('backoffice:audit:facets:v3', self::FACET_TTL, function () {
            $actions = AdminAuditLog::query()
                ->select('action')
                ->distinct()
                ->orderBy('action')
                ->limit(self::FACET_LIMIT)
                ->pluck('action')
                ->all();

            $categories = AdminAuditLog::query()
                ->select('category')
                ->distinct()
                ->whereNotNull('category')
                ->limit(self::FACET_LIMIT)
                ->pluck('category')
                ->filter()
                ->unique()
                ->sort()
                ->values()
                ->all();

            $targetTypes = AdminAuditLog::query()
                ->select('target_type')
                ->distinct()
                ->whereNotNull('target_type')
                ->limit(self::FACET_LIMIT)
                ->pluck('target_type')
                ->map(fn ($type) => self::normalizeTargetType($type))
                ->filter()
                ->unique()
                ->sort()
                ->values()
                ->all();

            $actorIds = AdminAuditLog::query()
                ->select('actor_id')
                ->distinct()
                ->whereNotNull('actor_id')
                ->limit(self::FACET_LIMIT)
                ->pluck('actor_id')
                ->all();

            $actors = $actorIds === [] ? [] : User::query()
                ->whereIn('id', $actorIds)
                ->orderBy('name')
                ->get(['id', 'name', 'email'])
                ->map(fn (User $user) => [
                    'id' => $user->id,
                    'name' => $user->name,
                    'email' => $user->email,
                ])
                ->all();

            return [
                'actions' => $actions,
                'categories' => $categories,
                'target_types' => $targetTypes,
                'actors' => $actors,
                'devices' => $this->distinct('device'),
                'countries' => $this->distinct('country'),
            ];
        });
    }

    /**
     * @return array<int, string>
     */
    private function distinct(string $column): array
    {
        return AdminAuditLog::query()
            ->select($column)
            ->distinct()
            ->whereNotNull($column)
            ->orderBy($column)
            ->limit(self::FACET_LIMIT)
            ->pluck($column)
            ->filter()
            ->values()
            ->all();
    }
}
