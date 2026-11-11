<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Admin\Backoffice\Concerns\SortsBackofficeLists;
use App\Http\Controllers\Controller;
use App\Http\Resources\Admin\Backoffice\EmailMessageResource;
use App\Models\Email\EmailMessage;
use App\Service\Admin\AdminAuditLogger;
use App\Service\Email\EmailDeliverabilityGuard;
use App\Service\Email\EmailResender;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

/**
 * Admin-only view of every email the product has sent.
 *
 * Filtering and ordering happen in SQL throughout, for the reason spelled out
 * on {@see SubscriptionController}: narrowing a page in PHP makes the total
 * count, the page boundaries and any export disagree with each other.
 *
 * The rates in {@see self::summary()} are the numbers an operator makes
 * decisions on, so their denominator is deliberate. Suppressed and shadow rows
 * are excluded via `attempted()`: a message we chose not to send is not a
 * delivery failure, and counting it as one would make a working unsubscribe
 * list look like a deliverability problem.
 */
class EmailMessageController extends Controller
{
    use SortsBackofficeLists;

    public const PER_PAGE_DEFAULT = 25;
    public const PER_PAGE_MAX = 100;

    /**
     * Windows the summary can be asked for, in days.
     *
     * Capped at a year because the ledger's own retention is 400 days; offering
     * "all time" would return a number that silently changes meaning as old
     * rows are pruned.
     */
    public const WINDOWS = [1, 7, 30, 90, 365];

    /**
     * @return array<string, array{0: string|\Closure, 1: string}>
     */
    public static function sorts(): array
    {
        return [
            'newest' => ['email_messages.created_at', 'desc'],
            'oldest' => ['email_messages.created_at', 'asc'],
            // What "sort by status" is actually asking for: the messages in
            // trouble, first. Alphabetical order would put `bounced` above
            // `delivered` by accident and `complained` below it.
            'severity' => [fn ($query) => self::orderBySeverity($query), 'desc'],
            'most_opened' => ['email_messages.open_count', 'desc'],
            'recipient' => ['email_messages.to_email', 'asc'],
        ];
    }

    public function __construct()
    {
        $this->middleware(['auth:api', 'admin']);
    }

    public function index(Request $request)
    {
        $request->validate([
            'q' => 'nullable|string|max:255',
            'status' => 'nullable|in:' . implode(',', array_merge(['all', 'attention'], EmailMessage::STATUSES)),
            'category' => 'nullable|in:' . implode(',', array_merge(['all'], EmailMessage::CATEGORIES)),
            'template_key' => 'nullable|string|max:191',
            'user_id' => 'nullable|integer',
            'days' => 'nullable|integer|in:' . implode(',', self::WINDOWS),
            'per_page' => 'nullable|integer|min:1|max:' . self::PER_PAGE_MAX,
            'sort' => $this->backofficeSortRule(self::sorts()),
        ]);

        $query = EmailMessage::query()
            ->select('email_messages.*')
            ->with(['user:id,name,email']);

        $this->applyFilters($query, $request);
        $this->applyBackofficeSort($query, $request->input('sort'), self::sorts(), 'newest', 'email_messages.id');

        $paginator = $query
            ->paginate((int) $request->input('per_page', self::PER_PAGE_DEFAULT))
            ->withQueryString();

        return EmailMessageResource::collection($paginator);
    }

    public function show(string $uuid)
    {
        $message = EmailMessage::query()
            ->where('uuid', $uuid)
            ->with(['user:id,name,email', 'body', 'events' => fn ($events) => $events
                // Ascending, and tie-broken by id: several provider events can
                // share a timestamp to the second, and a timeline that reorders
                // itself between refreshes is not a timeline.
                ->orderBy('occurred_at')
                ->orderBy('id')])
            ->firstOrFail();

        return (new EmailMessageResource($message))->withActions();
    }

    /**
     * Send this email again.
     *
     * Creates a new message rather than reviving this one, so the original's
     * delivery history stays intact and the copy gets its own. Everything that
     * guards a normal send guards this: suppression, consent, the breaker.
     */
    public function resend(string $uuid, EmailResender $resender)
    {
        $message = EmailMessage::query()
            ->with('user:id,name,email')
            ->where('uuid', $uuid)
            ->firstOrFail();

        $result = $resender->resend($message, auth()->user());

        if (! $result['ok']) {
            return response()->json([
                'message' => $this->resendFailureMessage($result['reason']),
                'reason' => $result['reason'],
                'missing' => $result['missing'] ?? [],
            ], 422);
        }

        AdminAuditLogger::log(
            action: 'email.message.resent',
            actor: auth()->user(),
            targetType: 'email_message',
            targetId: $uuid,
            summary: 'שליחה חוזרת של מייל אל '.$message->to_email,
            meta: ['template_key' => $message->template_key],
        );

        return (new EmailMessageResource($message->fresh(['user'])))->withActions();
    }

    private function resendFailureMessage(?string $reason): string
    {
        return match ($reason) {
            EmailResender::REASON_NOT_TEMPLATED => 'המייל הזה לא נשלח מתבנית, ולכן אי אפשר לשלוח אותו שוב מכאן.',
            EmailResender::REASON_NO_TEMPLATE => 'התבנית שהמייל נשלח ממנה כבר לא קיימת.',
            EmailResender::REASON_TEMPLATE_INACTIVE => 'התבנית לא פעילה. יש להפעיל אותה לפני שליחה חוזרת.',
            EmailResender::REASON_NEVER_SENT => 'המייל הזה לא נשלח מלכתחילה, ולכן אין מה לשלוח שוב.',
            EmailResender::REASON_LIMIT => 'הגעת למספר השליחות החוזרות המותר עבור המייל הזה.',
            EmailResender::REASON_CONTEXT_LOST => 'חלק מהנתונים שהמייל מציג כבר לא זמינים, ושליחה תיצור מייל חסר.',
            default => 'לא ניתן לשלוח את המייל הזה שוב. ייתכן שהנמען הסיר את עצמו מרשימת התפוצה.',
        };
    }

    /**
     * Headline counts and rates for the dashboard.
     *
     * One grouped query rather than one per status: this is polled by an
     * always-visible console and the table is the largest one in the product.
     */
    public function summary(Request $request)
    {
        $request->validate([
            'days' => 'nullable|integer|in:' . implode(',', self::WINDOWS),
            'category' => 'nullable|in:' . implode(',', array_merge(['all'], EmailMessage::CATEGORIES)),
        ]);

        $since = $this->since($request);
        $category = (string) $request->input('category', 'all');

        $base = EmailMessage::query()->where('created_at', '>=', $since);

        if ($category !== 'all') {
            $base->where('category', $category);
        }

        $byStatus = (clone $base)
            ->selectRaw('status, count(*) as aggregate')
            ->groupBy('status')
            ->pluck('aggregate', 'status')
            ->map(fn ($count) => (int) $count)
            ->all();

        $counts = [];
        foreach (EmailMessage::STATUSES as $status) {
            $counts[$status] = $byStatus[$status] ?? 0;
        }

        // Excludes suppressed/shadow/cancelled — see the class docblock.
        $attempted = (clone $base)->attempted()->count();

        return response()->json([
            'window_days' => (int) $request->input('days', 30),
            'category' => $category,
            'total' => array_sum($counts),
            'attempted' => $attempted,
            'counts' => $counts,
            'rates' => [
                'delivered' => $this->rate($counts['delivered'] ?? 0, $attempted),
                'bounced' => $this->rate($counts['bounced'] ?? 0, $attempted),
                'complained' => $this->rate($counts['complained'] ?? 0, $attempted),
                'failed' => $this->rate($counts['failed'] ?? 0, $attempted),
            ],
            'engagement' => $this->engagement($base),
            'top_templates' => $this->topTemplates($since, $category),
            // Reported on its own fixed window rather than the one the operator
            // picked. The breaker acts on seven days; showing its verdict next
            // to a 90-day rate would invite the reasonable conclusion that the
            // numbers disagree.
            'deliverability' => $this->deliverabilityPayload(app(EmailDeliverabilityGuard::class)),
        ]);
    }

    /**
     * The reputation breaker: where the rates stand and whether sending is
     * currently held.
     */
    public function deliverability(EmailDeliverabilityGuard $guard)
    {
        return response()->json($this->deliverabilityPayload($guard));
    }

    /**
     * Hold bulk sending by hand.
     *
     * Worth having as a button and not only as an automatic trip: the operator
     * often knows before the numbers do — a campaign was sent to the wrong
     * segment, a customer forwarded a complaint — and waiting for the bounce
     * rate to confirm it is waiting for the damage.
     */
    public function pauseDeliverability(Request $request, EmailDeliverabilityGuard $guard)
    {
        $request->validate(['reason' => 'nullable|string|max:191']);

        $state = $guard->pause(
            EmailDeliverabilityGuard::REASON_MANUAL,
            $guard->snapshot(),
            $request->user(),
        );

        AdminAuditLogger::log(
            action: 'email.deliverability.pause',
            summary: 'השהיית שליחת דיוור המונית',
            meta: ['reason' => $request->input('reason'), 'state' => $state],
        );

        return response()->json($this->deliverabilityPayload($guard));
    }

    public function resumeDeliverability(Request $request, EmailDeliverabilityGuard $guard)
    {
        $previous = $guard->pauseState();

        $guard->resume($request->user());

        AdminAuditLogger::log(
            action: 'email.deliverability.resume',
            summary: 'חידוש שליחת דיוור המונית',
            meta: ['previous' => $previous],
        );

        return response()->json($this->deliverabilityPayload($guard));
    }

    /**
     * @return array<string, mixed>
     */
    private function deliverabilityPayload(EmailDeliverabilityGuard $guard): array
    {
        $state = $guard->pauseState();

        return [
            'enabled' => $guard->enabled(),
            'paused' => $state !== null,
            'state' => $state,
            'protected_categories' => $guard->protectedCategories(),
            'snapshot' => $guard->snapshot(),
        ];
    }

    /**
     * Per-template volume and health.
     *
     * This is the screen's real payload: it turns "3% of mail bounced" into
     * "*this* template bounces", which is the only form of that fact anyone can
     * act on.
     */
    private function topTemplates(Carbon $since, string $category): array
    {
        $query = EmailMessage::query()
            ->where('created_at', '>=', $since)
            ->whereNotNull('template_key')
            ->groupBy('template_key')
            ->select('template_key')
            ->selectRaw('count(*) as total')
            ->selectRaw('sum(case when status = ? then 1 else 0 end) as delivered', [EmailMessage::STATUS_DELIVERED])
            ->selectRaw('sum(case when status = ? then 1 else 0 end) as bounced', [EmailMessage::STATUS_BOUNCED])
            ->selectRaw('sum(case when status = ? then 1 else 0 end) as complained', [EmailMessage::STATUS_COMPLAINED])
            ->selectRaw('sum(case when first_opened_at is not null then 1 else 0 end) as opened')
            ->orderByDesc('total')
            ->limit(20);

        if ($category !== 'all') {
            $query->where('category', $category);
        }

        return $query->get()->map(fn ($row) => [
            'template_key' => $row->template_key,
            'total' => (int) $row->total,
            'delivered' => (int) $row->delivered,
            'bounced' => (int) $row->bounced,
            'complained' => (int) $row->complained,
            'opened' => (int) $row->opened,
        ])->all();
    }

    /**
     * Open and click rates.
     *
     * Measured against delivered mail, not everything sent: an email that
     * bounced was never in a position to be opened, and including it in the
     * denominator understates engagement in exactly the situation — a
     * deliverability problem — where the two numbers most need to stay
     * distinguishable.
     */
    private function engagement($base): array
    {
        $delivered = (clone $base)->whereNotNull('delivered_at')->count();

        return [
            'delivered' => $delivered,
            'opened' => $opened = (clone $base)->whereNotNull('first_opened_at')->count(),
            'clicked' => $clicked = (clone $base)->whereNotNull('first_clicked_at')->count(),
            'open_rate' => $this->rate($opened, $delivered),
            'click_rate' => $this->rate($clicked, $delivered),
        ];
    }

    private function applyFilters($query, Request $request): void
    {
        $status = (string) $request->input('status', 'all');
        $category = (string) $request->input('category', 'all');
        $templateKey = trim((string) $request->input('template_key', ''));
        $userId = $request->input('user_id');
        $q = trim((string) $request->input('q', ''));

        $query->where('email_messages.created_at', '>=', $this->since($request));

        if ($status === 'attention') {
            // The rows an operator would want to see without knowing which of
            // the failure modes to look for.
            $query->whereIn('email_messages.status', [
                EmailMessage::STATUS_BOUNCED,
                EmailMessage::STATUS_COMPLAINED,
                EmailMessage::STATUS_FAILED,
            ]);
        } elseif ($status !== 'all' && $status !== '') {
            $query->where('email_messages.status', $status);
        }

        if ($category !== 'all' && $category !== '') {
            $query->where('email_messages.category', $category);
        }

        if ($templateKey !== '') {
            $query->where('email_messages.template_key', $templateKey);
        }

        if ($userId !== null && $userId !== '') {
            $query->where('email_messages.user_id', (int) $userId);
        }

        if ($q !== '') {
            // Same case/escape reconciliation as the other backoffice searches:
            // Postgres LIKE is case-sensitive and SQLite has no default escape
            // character, so both are stated explicitly rather than assumed.
            $like = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $q) . '%';
            $operator = $query->getConnection()->getDriverName() === 'pgsql' ? 'ILIKE' : 'LIKE';

            $query->where(function ($inner) use ($like, $operator) {
                $inner->whereRaw("email_messages.to_email {$operator} ? ESCAPE ?", [$like, '\\'])
                    ->orWhereRaw("email_messages.subject {$operator} ? ESCAPE ?", [$like, '\\'])
                    ->orWhereRaw("email_messages.template_key {$operator} ? ESCAPE ?", [$like, '\\'])
                    // Exact, not fuzzy: an operator pasting a provider id from
                    // an SES console or a support ticket wants that one row.
                    ->orWhere('email_messages.provider_message_id', trim($like, '%'));
            });
        }
    }

    /**
     * Defaults to 30 days.
     *
     * A window is always applied, even unfiltered, because this table grows
     * without bound and an accidental full scan on the largest table in the
     * product is a production incident rather than a slow page.
     */
    private function since(Request $request): Carbon
    {
        $days = (int) $request->input('days', 30);

        return Carbon::now()->subDays(in_array($days, self::WINDOWS, true) ? $days : 30);
    }

    private static function orderBySeverity($query): void
    {
        $order = [
            EmailMessage::STATUS_COMPLAINED,
            EmailMessage::STATUS_BOUNCED,
            EmailMessage::STATUS_FAILED,
            EmailMessage::STATUS_SUPPRESSED,
            EmailMessage::STATUS_QUEUED,
            EmailMessage::STATUS_SENT,
            EmailMessage::STATUS_DELIVERED,
        ];

        $bindings = [];
        $case = 'case';
        foreach ($order as $rank => $status) {
            $case .= ' when email_messages.status = ? then ' . $rank;
            $bindings[] = $status;
        }
        $case .= ' else ' . count($order) . ' end';

        $query->orderByRaw($case, $bindings)
            ->orderBy('email_messages.created_at', 'desc');
    }

    private function rate(int $part, int $whole): ?float
    {
        // `null`, not zero: with nothing sent there is no rate, and rendering
        // 0% would read as a problem where there is simply no data.
        return $whole > 0 ? round($part / $whole * 100, 2) : null;
    }
}
