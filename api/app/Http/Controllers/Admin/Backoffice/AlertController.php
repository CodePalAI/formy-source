<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Admin\Backoffice\Concerns\SortsBackofficeLists;
use App\Http\Controllers\Controller;
use App\Http\Resources\Admin\Backoffice\AdminAlertResource;
use App\Models\AdminAlert;
use App\Models\User;
use App\Service\Admin\AdminAuditLogger;
use App\Service\Auth\AccountPhone;
use App\Service\Moderation\SpamReviewAlerts;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Throwable;

/**
 * The moderation queue behind `/admin/alerts`.
 *
 * It exists because automated abuse detection no longer blocks anyone. What was
 * once an irreversible, unattended action is now an item on this list, and the
 * list's only job is to make sure a real abuser is not lost in it: open alerts
 * sort first regardless of age, the unacknowledged count ships with every
 * response so the tab can carry a badge, and acknowledging is the one mutation
 * — rows are never edited or deleted, so the table stays a record of what the
 * detector believed and who decided otherwise.
 *
 * Acting on an alert (blocking the account) deliberately is *not* here. That
 * stays on the existing moderation endpoints, with their own audit entries, so
 * there is exactly one code path that can suspend a customer.
 */
class AlertController extends Controller
{
    use SortsBackofficeLists;

    public const PER_PAGE_DEFAULT = 25;
    public const PER_PAGE_MAX = 100;

    /**
     * @return array<string, array{0: string|\Closure, 1: string}>
     */
    public static function sorts(): array
    {
        return [
            'newest' => ['created_at', 'desc'],
            'oldest' => ['created_at', 'asc'],
            'severity' => [fn (Builder $query) => $query
                // `critical` before `warning` before `info`, newest within each.
                ->orderByRaw("case severity when 'critical' then 0 when 'warning' then 1 else 2 end")
                ->orderBy('created_at', 'desc'), 'desc'],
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

        $query = AdminAlert::query()->with([
            'user:id,name,email,phone,blocked_at',
            'acknowledger:id,name,email',
        ]);

        $this->applyFilters($query, $request);

        /*
         * How many rows "acknowledge all" would actually take, under the
         * filters currently on screen and ignoring the status filter (only an
         * open alert can be acknowledged). The confirmation dialog is sized
         * from this rather than from the global open count, or it asks the
         * operator to approve a number the action will not match.
         */
        $matchingOpen = (clone $query)->unacknowledged()->count();

        // Open items lead the list whatever the secondary ordering is. An
        // unattended alert from last week outranks an already-handled one from
        // this morning, and a queue that buries its own backlog is not a queue.
        $query->orderByRaw('case when acknowledged_at is null then 0 else 1 end');
        $this->applyBackofficeSort($query, $request->input('sort'), self::sorts(), 'newest');

        $paginator = $query->paginate($perPage)->withQueryString();

        return AdminAlertResource::collection($paginator)
            ->additional(['meta' => [
                'stats' => $this->stats() + ['matching_open' => $matchingOpen],
                'types' => AdminAlert::types(),
                'severities' => AdminAlert::severities(),
            ]]);
    }

    /**
     * Just the counts, for the tab badge.
     *
     * Its own endpoint because the badge polls and the list does not: making
     * the console fetch a page of rows it never renders, on a timer, to read
     * one integer would be the expensive way to draw a dot.
     */
    public function summary()
    {
        return response()->json($this->stats());
    }

    /**
     * Mark an alert handled, or put it back on the queue.
     *
     * Reversible on purpose. Acknowledging is how an operator clears their
     * screen, and an irreversible clear makes people hesitate to use it — which
     * ends with a queue nobody grooms.
     */
    public function acknowledge(Request $request, AdminAlert $alert)
    {
        $request->validate([
            'acknowledged' => 'nullable|boolean',
        ]);

        $acknowledged = $request->boolean('acknowledged', true);

        $alert->forceFill($acknowledged
            ? ['acknowledged_at' => now(), 'acknowledged_by' => $request->user()->id]
            : ['acknowledged_at' => null, 'acknowledged_by' => null])->save();

        AdminAuditLogger::log(
            $acknowledged ? 'admin.alert_acknowledged' : 'admin.alert_reopened',
            targetType: $alert,
            summary: $acknowledged ? 'Alert acknowledged' : 'Alert reopened',
            meta: ['alert_type' => $alert->type, 'alert_user_id' => $alert->user_id],
        );

        $alert->load(['user:id,name,email,phone,blocked_at', 'acknowledger:id,name,email']);

        return response()->json([
            'alert' => new AdminAlertResource($alert),
            'stats' => $this->stats(),
        ]);
    }

    /**
     * Clear the open queue in one action — the "I have read all of these"
     * button. Scoped by exactly the filters the operator is looking at, so
     * clearing the screen can never clear a backlog that was never on it.
     */
    public function acknowledgeAll(Request $request)
    {
        $request->validate($this->rules());

        // `status` is meaningless here — only open alerts can be acknowledged —
        // so it is forced rather than taken from the request.
        $query = AdminAlert::query()->unacknowledged();
        $this->applyFilters($query, $request->merge(['status' => 'open']));

        $count = (clone $query)->count();

        $query->update([
            'acknowledged_at' => now(),
            'acknowledged_by' => $request->user()->id,
            'updated_at' => now(),
        ]);

        AdminAuditLogger::log(
            'admin.alert_acknowledged_all',
            summary: 'Alerts acknowledged in bulk',
            meta: [
                'count' => $count,
                'type' => $request->input('type', 'all'),
                'severity' => $request->input('severity', 'all'),
                'q' => $request->input('q'),
            ],
        );

        return response()->json([
            'acknowledged' => $count,
            'stats' => $this->stats(),
        ]);
    }

    /**
     * Whether uncertain spam verdicts ("needs review") reach this queue and
     * the operators' inbox. Abuse verdicts always do, whatever it says.
     */
    public function reviewSettings(SpamReviewAlerts $reviewAlerts)
    {
        return response()->json(['data' => $reviewAlerts->record()]);
    }

    public function updateReviewSettings(Request $request, SpamReviewAlerts $reviewAlerts)
    {
        $data = $request->validate([
            'enabled' => 'required|boolean',
        ]);

        $before = $reviewAlerts->record();
        $after = $reviewAlerts->update((bool) $data['enabled'], $request->user());

        AdminAuditLogger::log(
            'admin.spam_review_alerts_updated',
            summary: $after['enabled'] ? 'Spam review alerts switched on' : 'Spam review alerts switched off',
            meta: ['before' => $before['enabled'], 'after' => $after['enabled']],
        );

        return response()->json(['data' => $after]);
    }

    /**
     * @return array<string, int>
     */
    private function stats(): array
    {
        $row = AdminAlert::query()
            ->selectRaw(implode(', ', [
                'count(*) as total',
                'sum(case when acknowledged_at is null then 1 else 0 end) as unacknowledged',
                'sum(case when acknowledged_at is null and severity = ? then 1 else 0 end) as critical',
                'sum(case when created_at >= ? then 1 else 0 end) as last_24h',
            ]), [AdminAlert::SEVERITY_CRITICAL, now()->subDay()])
            ->first();

        return [
            'total' => (int) ($row->total ?? 0),
            'unacknowledged' => (int) ($row->unacknowledged ?? 0),
            'critical' => (int) ($row->critical ?? 0),
            'last_24h' => (int) ($row->last_24h ?? 0),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function rules(): array
    {
        return [
            'status' => 'nullable|in:all,open,acknowledged',
            'type' => 'nullable|string|max:64',
            'severity' => 'nullable|in:all,' . implode(',', AdminAlert::severities()),
            'user_id' => 'nullable|integer|min:1',
            'q' => 'nullable|string|max:255',
            'from' => 'nullable|date',
            'to' => 'nullable|date|after_or_equal:from',
            'per_page' => 'nullable|integer|min:1|max:' . self::PER_PAGE_MAX,
            'sort' => $this->backofficeSortRule(self::sorts()),
        ];
    }

    /**
     * @param  Builder<AdminAlert>  $query
     */
    private function applyFilters(Builder $query, Request $request): void
    {
        // Defaults to the open queue: the reason to open this tab is the work
        // that is left, not the history of work already done.
        $status = (string) $request->input('status', 'open');
        if ($status === 'open') {
            $query->unacknowledged();
        } elseif ($status === 'acknowledged') {
            $query->acknowledged();
        }

        $type = (string) $request->input('type', 'all');
        if ($type !== '' && $type !== 'all') {
            $query->where('type', $type);
        }

        $severity = (string) $request->input('severity', 'all');
        if ($severity !== '' && $severity !== 'all') {
            $query->where('severity', $severity);
        }

        if ($userId = $request->input('user_id')) {
            $query->where('user_id', $userId);
        }

        if ($from = $this->boundary($request->input('from'), false)) {
            $query->where('created_at', '>=', $from);
        }

        if ($to = $this->boundary($request->input('to'), true)) {
            $query->where('created_at', '<=', $to);
        }

        $term = trim((string) $request->input('q', ''));
        if ($term !== '') {
            // Matched against the snapshot columns, never the relation: the
            // account being searched for is often the one that has since been
            // deleted, and a join would drop exactly those rows.
            $like = $this->likePattern($term);
            $query->where(function (Builder $scope) use ($like, $term) {
                self::whereLike($scope, 'title', $like);
                self::whereLike($scope, 'reason', $like, 'or');
                self::whereLike($scope, 'user_name', $like, 'or');
                self::whereLike($scope, 'user_email', $like, 'or');

                // Alerts keep no phone snapshot, so a number finds the alerts
                // of the live account that holds it.
                if (AccountPhone::isSearchTerm($term)) {
                    $scope->orWhereIn('user_id', User::query()
                        ->select('id')
                        ->where(fn ($user) => AccountPhone::orWhereMatches($user, $term)));
                }
            });
        }
    }

    /**
     * Normalise a date-range boundary, the same way `AuditLogController` does.
     *
     * A bare `YYYY-MM-DD` covers the whole of that day — taken literally, `to`
     * would resolve to midnight and silently exclude the final day, which is
     * the day an operator filtering a moderation queue most wants.
     *
     * The result is converted into the application timezone before it reaches
     * the query builder. The builder formats a `DateTimeInterface` with the
     * connection's date format and does *not* shift the zone, so a boundary
     * that arrived as `+03:00` would otherwise be compared digit for digit
     * against UTC timestamps — three hours wrong at each end.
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
     * The escape character is spelled out because PostgreSQL and MySQL assume a
     * backslash while SQLite assumes none at all — leaving it to the driver
     * makes the same search behave differently in tests than in production.
     */
    private function likePattern(string $term): string
    {
        return '%' . str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $term) . '%';
    }

    /**
     * PostgreSQL's `like` is case-sensitive, so an operator pasting an address
     * out of a support ticket would find nothing while the same search passed
     * in the SQLite-backed tests. The operator is one of two literals, never
     * user input; the term stays a binding.
     */
    private static function whereLike($query, string $column, string $pattern, string $boolean = 'and')
    {
        $operator = $query->getConnection()->getDriverName() === 'pgsql' ? 'ilike' : 'like';

        return $query->whereRaw($column . ' ' . $operator . " ? escape '!'", [$pattern], $boolean);
    }
}
