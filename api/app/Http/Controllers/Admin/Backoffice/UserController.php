<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Admin\Backoffice\Concerns\SortsBackofficeLists;
use App\Http\Resources\Admin\Backoffice\UserSummaryResource;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Service\Auth\EmailChangedDuringVerificationException;
use App\Service\Auth\EmailVerificationService;
use App\Service\Acquisition\AcquisitionChannel;
use App\Service\Activity\PageActivity;
use App\Service\Admin\AdminAuditLogger;
use App\Service\Admin\PartnerConnectionPresenter;
use App\Service\Admin\UserDirectoryFilters;
use App\Service\Billing\BillingSource;
use App\Service\BillingHelper;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Plans\PlanPolicy;
use App\Service\Auth\AccountPhone;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Throwable;

/**
 * Admin-only user directory, global counts and safe inspector projection.
 * Support actions remain on their dedicated audited endpoints.
 */
class UserController extends Controller
{
    use SortsBackofficeLists;

    public const PER_PAGE_DEFAULT = 25;
    public const PER_PAGE_MAX = 100;

    /**
     * The sentinel an attribution filter uses to mean "rows with nothing here".
     *
     * Analytics breakdowns label a blank bucket `(none)`, and that label is
     * now a link into this list, so the value has to survive the round trip
     * and mean the same thing at both ends.
     */
    public const ATTRIBUTION_NONE = '(none)';

    /**
     * Whitelisted orderings.
     *
     * Every operator-facing column offers *both* directions. Sorting by name
     * ascending and having no way back to descending is the kind of gap that
     * makes people re-sort by exporting to a spreadsheet.
     *
     * @return array<string, array{0: string|\Closure, 1: string}>
     */
    public static function sorts(): array
    {
        return [
            'newest' => ['created_at', 'desc'],
            'oldest' => ['created_at', 'asc'],
            'name' => ['name', 'asc'],
            'name_desc' => ['name', 'desc'],
            'email' => ['email', 'asc'],
            'email_desc' => ['email', 'desc'],
            // Most-recently-active first, users with no activity last.
            'last_seen' => self::nullsLast('last_seen_at', 'desc'),
            'last_seen_asc' => self::nullsLast('last_seen_at', 'asc'),
            // Verification date, so "who did we verify this week" is one click.
            'verified' => self::nullsLast('email_verified_at', 'desc'),
            'verified_asc' => self::nullsLast('email_verified_at', 'asc'),
            'workspaces' => ['workspaces_count', 'desc'],
            'workspaces_asc' => ['workspaces_count', 'asc'],
            'forms' => ['forms_count', 'desc'],
            'forms_asc' => ['forms_count', 'asc'],
            'responses' => ['submissions_count', 'desc'],
            'responses_asc' => ['submissions_count', 'asc'],
            // Groups the list by where people came from, untracked accounts
            // last, so "read the paid sign-ups together" needs no filter.
            'channel' => self::channelOrder('asc'),
            'channel_desc' => self::channelOrder('desc'),
        ];
    }

    /**
     * Channel ordering by the channel reports show ({@see AcquisitionChannel}),
     * untracked rows last in both directions, as {@see nullsLast()} does for
     * plain columns.
     *
     * @return array{0: \Closure, 1: string}
     */
    private static function channelOrder(string $direction): array
    {
        return [
            fn ($query) => $query
                ->orderByRaw('users.acquisition_channel IS NULL')
                ->orderByRaw(AcquisitionChannel::sql() . ' ' . ($direction === 'desc' ? 'desc' : 'asc')),
            $direction,
        ];
    }

    /**
     * A nullable-column ordering where rows with no value always land at the
     * end, in *both* directions.
     *
     * Neither database agrees on where NULLs belong: Postgres defaults to
     * NULLS FIRST under DESC, SQLite treats NULL as the smallest value and so
     * puts it first under ASC. `NULLS LAST` is not portable to every SQLite
     * build we ship against, so the null-ness is ordered explicitly as a
     * leading boolean key — false (0) sorts before true (1) on both engines.
     *
     * `$column` is always a hard-coded constant from `sorts()`; nothing from
     * the request reaches this string.
     *
     * @return array{0: \Closure, 1: string}
     */
    private static function nullsLast(string $column, string $direction): array
    {
        return [
            fn ($query) => $query
                ->orderByRaw($column . ' IS NULL')
                ->orderBy($column, $direction),
            $direction,
        ];
    }

    public function __construct()
    {
        $this->middleware(['auth:api', 'admin']);
    }

    /**
     * Global, uncached counts using the same predicates as list drill-downs.
     * Aggregate queries never hydrate the user population or its relations.
     *
     * The drill-down cohorts are the funnel, in order: arrived, stuck before
     * verifying, verified but never built anything, trying a plan, and paying.
     * `paying` and `trials` are disjoint (see {@see BillingSource}): a trial,
     * card or not, has not paid us yet, and a staff grant never will.
     * Blocked accounts and staff were counted here before, and both are
     * structurally near-zero on a healthy deployment — a snapshot slot spent
     * on a number that reads `0` every day answers no question an operator is
     * asking. Both remain one click away as quick-view segments.
     */
    public function summary(): JsonResponse
    {
        $paying = User::query();
        $this->applyPlanFilter($paying, 'subscribed');
        $trials = User::query();
        $this->applyPlanFilter($trials, 'trial');

        return response()->json([
            'total' => User::query()->count(),
            'new_7d' => UserDirectoryFilters::signup(User::query(), '7d')->count(),
            'unverified' => UserDirectoryFilters::status(User::query(), 'unverified')->count(),
            // `whereDoesntHave` compiles to a NOT EXISTS, so the activation
            // gap costs one aggregate query like every other cohort here.
            // Authored forms only: a draft the editor kept by itself when
            // someone opened a template is not a built form.
            'without_forms' => User::query()->whereDoesntHave('forms', fn ($forms) => $forms->authored())->count(),
            'trials' => $trials->count(),
            'paying' => $paying->count(),
            'available_feature_flags' => FeatureFlags::knownKeys(),
            'generated_at' => now()->toIso8601String(),
        ]);
    }

    public function show(Request $request, User $user): JsonResponse
    {
        $fresh = $this->summaryFor($user);
        // The detail panel names the form that started a signature-form
        // trial. An audit lookup per row would be an N+1 on the list, so only
        // this single-user read asks for it.
        $fresh->setAttribute('backoffice_include_trial_form', true);
        // The WhatsApp standing (consent, opt-out, the welcome) is three more
        // lookups, so only the single-account read pays for it.
        $fresh->setAttribute('backoffice_include_whatsapp', true);

        return response()->json([
            'data' => UserSummaryResource::make($fresh)->toArray($request),
        ]);
    }

    public function index(Request $request)
    {
        $request->validate([
            'q' => 'nullable|string|max:255',
            'status' => 'nullable|in:all,active,blocked,unverified,verified',
            'role' => 'nullable|string|in:all,admin,moderator,user,staff',
            'two_factor' => 'nullable|string|in:all,enabled,disabled',
            'feature_flag' => ['nullable', 'string', Rule::in(['all', 'any', ...FeatureFlags::knownKeys()])],
            // `subscribed` is the Paying cohort: genuinely paying through
            // Paddle. `trial` is either trial kind, `staff_grant` a free plan
            // a staff member gave. See BillingSource.
            'plan' => 'nullable|in:all,free,lite,basic,pro,enterprise,subscribed,trial,staff_grant',
            'partner' => ['nullable', Rule::in(PartnerConnectionPresenter::PARTNER_FILTERS)],
            'channel' => ['nullable', Rule::in(['all', 'none', ...AcquisitionChannel::ALL])],
            // Attribution drill-down. These are exact-match on the indexed
            // first-touch columns (except `landing`, which is a path prefix)
            // so that any attribution value an operator is looking at — in
            // this table, in the detail panel, or in an analytics breakdown —
            // can become the cohort behind it in one click.
            'source' => 'nullable|string|max:255',
            'medium' => 'nullable|string|max:255',
            'campaign' => 'nullable|string|max:255',
            'referrer' => 'nullable|string|max:255',
            'landing' => 'nullable|string|max:2048',
            // What the user *said* when asked, as opposed to what the browser
            // reported. It is the only signal that survives an ad blocker, a
            // stripped referrer or a link pasted into a chat app, so it needs
            // to be a cohort here for the same reason the machine-captured
            // columns are. `(none)` means "never answered".
            'self_source' => 'nullable|string|max:255',
            'activity' => 'nullable|in:all,active,dormant,never',
            // "Who signed up recently" is the single most common ad-hoc
            // question asked of this list, and paging a date-sorted table by
            // eye is how it used to be answered.
            'signup' => 'nullable|in:all,24h,7d,30d,90d,1y',
            // Separates "registered and built something" from "registered and
            // vanished" — the two halves need completely different outreach.
            'usage' => 'nullable|in:all,with_forms,without_forms,with_responses',
            'page' => 'nullable|integer|min:1',
            'per_page' => 'nullable|integer|min:1|max:' . self::PER_PAGE_MAX,
            'sort' => $this->backofficeSortRule(self::sorts()),
        ]);

        $perPage = (int) $request->input('per_page', self::PER_PAGE_DEFAULT);
        $status = (string) $request->input('status', 'all');
        $plan = (string) $request->input('plan', 'all');
        $channel = (string) $request->input('channel', 'all');
        $activity = (string) $request->input('activity', 'all');
        $signup = (string) $request->input('signup', 'all');
        $usage = (string) $request->input('usage', 'all');
        $sort = (string) $request->input('sort', 'newest');
        $q = trim((string) $request->input('q', ''));

        $query = $this->baseQuery();

        if ($q !== '') {
            $this->applySearch($query, $q);
        }

        UserDirectoryFilters::status($query, $status);
        UserDirectoryFilters::role($query, (string) $request->input('role', 'all'));
        UserDirectoryFilters::twoFactor($query, (string) $request->input('two_factor', 'all'));
        UserDirectoryFilters::featureFlag($query, (string) $request->input('feature_flag', 'all'));
        UserDirectoryFilters::partner($query, (string) $request->input('partner', 'all'));

        if ($plan !== 'all') {
            $this->applyPlanFilter($query, $plan);
        }

        if ($channel === 'none') {
            // "Who do we have no attribution for at all" — the cohort that
            // predates first-touch capture, or arrived with it stripped.
            $query->where(fn ($untracked) => $untracked
                ->whereNull('acquisition_channel')
                ->orWhere('acquisition_channel', ''));
        } elseif ($channel !== 'all') {
            // The reported channel, so this cohort is exactly the analytics
            // row that links here.
            $query->whereRaw('(' . AcquisitionChannel::sql() . ') = ?', [$channel]);
        }

        $this->applyAttributionFilters($query, $request);

        // Activity buckets keyed off the real last-seen signal: active =
        // seen in the last 30 days, dormant = seen but stale, never = no
        // recorded activity since the column shipped.
        switch ($activity) {
            case 'active':
                $query->where('last_seen_at', '>=', now()->subDays(30));
                break;
            case 'dormant':
                $query->whereNotNull('last_seen_at')
                    ->where('last_seen_at', '<', now()->subDays(30));
                break;
            case 'never':
                $query->whereNull('last_seen_at');
                break;
        }

        // Sign-up recency. Applied as a lower bound only, so the buckets nest
        // ("last 7 days" is a subset of "last 30") rather than carving the
        // list into slices an operator has to reassemble mentally.
        UserDirectoryFilters::signup($query, $signup);

        // `whereHas` compiles to an EXISTS, so this stays one query and is
        // unaffected by the `withCount` aliases the sort may be ordering on.
        switch ($usage) {
            case 'with_forms':
                $query->whereHas('forms', fn ($forms) => $forms->authored());
                break;
            case 'without_forms':
                $query->whereDoesntHave('forms', fn ($forms) => $forms->authored());
                break;
            case 'with_responses':
                $query->whereHas('submissions', fn ($submissions) => $submissions
                    ->where('status', FormSubmission::STATUS_COMPLETED));
                break;
        }

        $this->applyBackofficeSort($query, $sort, self::sorts(), 'newest');

        $paginator = $query->paginate($perPage)->withQueryString();
        // The page each listed account has open now, from the page heartbeat.
        // One query for the whole page of rows.
        $currentPages = app(PageActivity::class)->currentPages($paginator->getCollection()->modelKeys());
        $paginator->getCollection()->each(function (User $user) use ($currentPages): void {
            $user->setAttribute('backoffice_plan_tier', PlanPolicy::resolveUserTier($user));
            $user->setAttribute('backoffice_current_page', $currentPages[$user->id] ?? null);
        });
        if ($paginator->getCollection()->contains(fn (User $user) => (bool) $user->backoffice_has_partner_connection)) {
            PartnerConnectionPresenter::attachToUsers($paginator->getCollection());
        }

        return UserSummaryResource::collection($paginator);
    }

    /**
     * Narrow the list to one attribution value — the campaign, the source, the
     * referring domain, the landing page.
     *
     * Exact match on the normalized first-touch columns, all of which are
     * indexed, so these read as an index lookup rather than the leading-%
     * scan a "contains" filter would compile to. The one exception is the
     * landing page, which is matched as a *prefix*: landing URLs carry query
     * strings (`/pricing?ref=x`), so exact match would make the filter miss
     * nearly every row it should return, and an operator asking for `/pricing`
     * means the page, not one particular link to it.
     *
     * Every value is bound, and the prefix escapes LIKE metacharacters with a
     * declared escape character for the same reasons documented on
     * `applySearch` — SQLite has no default escape character, so an
     * undeclared backslash would be matched literally.
     */
    private function applyAttributionFilters($query, Request $request): void
    {
        $exact = [
            'source' => 'first_utm_source',
            'medium' => 'first_utm_medium',
            'campaign' => 'first_utm_campaign',
            'referrer' => 'first_referrer_domain',
        ];

        foreach ($exact as $key => $column) {
            $value = trim((string) $request->input($key, ''));
            if ($value === '') {
                continue;
            }

            // "(none)" is how an analytics breakdown labels a blank bucket, so
            // it has to mean "rows with no value here" rather than a literal
            // match nothing would ever satisfy.
            if ($value === self::ATTRIBUTION_NONE) {
                $query->where(fn ($blank) => $blank->whereNull($column)->orWhere($column, ''));
                continue;
            }

            $query->where($column, $value);
        }

        $this->applySelfReportedSourceFilter($query, $request);

        $landing = trim((string) $request->input('landing', ''));
        if ($landing === '') {
            return;
        }

        if ($landing === self::ATTRIBUTION_NONE) {
            $query->where(fn ($blank) => $blank
                ->whereNull('first_landing_page')
                ->orWhere('first_landing_page', ''));

            return;
        }

        $operator = $query->getConnection()->getDriverName() === 'pgsql' ? 'ILIKE' : 'LIKE';
        $prefix = str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $landing) . '%';

        $query->whereRaw("first_landing_page {$operator} ? ESCAPE ?", [$prefix, '\\']);
    }

    /**
     * Narrow the list to one self-reported sign-up source — what the user
     * answered when asked "how did you hear about us".
     *
     * `other` is matched as a prefix rather than exactly, because a free-text
     * answer is stored as the composite `other: <note>`. Filtering on `other`
     * therefore has to mean "everyone who chose Other", which is the cohort an
     * operator is actually asking for; an exact match would return only the
     * handful who chose it and typed nothing.
     */
    private function applySelfReportedSourceFilter($query, Request $request): void
    {
        $value = trim((string) $request->input('self_source', ''));

        if ($value === '' || $value === 'all') {
            return;
        }

        if ($value === self::ATTRIBUTION_NONE) {
            $query->where(fn ($blank) => $blank
                ->whereNull('hear_about_us')
                ->orWhere('hear_about_us', ''));

            return;
        }

        if ($value !== 'other') {
            $query->where('hear_about_us', $value);

            return;
        }

        // Matched on the bare `other:` prefix, not `other: `, so a legacy row
        // written with an empty note still lands in the cohort it belongs to
        // rather than becoming an unreachable value nothing filters for.
        // Same escaping discipline as the landing-page prefix: SQLite has no
        // default escape character, so it has to be declared for the metachar
        // escaping to mean anything.
        $operator = $query->getConnection()->getDriverName() === 'pgsql' ? 'ILIKE' : 'LIKE';

        $query->where(fn ($other) => $other
            ->where('hear_about_us', 'other')
            ->orWhereRaw("hear_about_us {$operator} ? ESCAPE ?", ['other:%', '\\']));
    }

    /**
     * The list projection: every relation the table renders is eager-loaded or
     * aggregated, so a page of 100 users costs a fixed handful of queries
     * rather than a query per row.
     */
    private function baseQuery(): Builder
    {
        $relations = [
            // Every subscription, not only the live ones: the trial outcome
            // ("converted", "lapsed") is read from the rows that followed or
            // ended it. Entitlement helpers filter by status themselves.
            // `grantOffers` tells the signature-form trial from a staff gift.
            'subscriptions' => fn ($subscription) => $subscription
                ->with(['items', 'grantOffers']),
            'licenses' => fn ($license) => $license->active(),
            // Which workspaces is this person in? Ids and names only — the
            // table shows the first few and links out for the rest.
            'workspaces:id,name',
        ];

        // Support-desk grants, so the list can badge the handful of accounts
        // that were given something their plan does not sell. Constrained to
        // enabled rows: a withdrawn grant is history, and history belongs in
        // the lookup panel, not on every row.
        //
        // Skipped entirely while nobody on the install holds a flag, which is
        // every install until support grants the first one. That check is a
        // cached lookup, so the common case pays nothing rather than one more
        // query per page for a column that would render empty on every row.
        if (FeatureFlags::activeKeys() !== []) {
            $relations['featureFlags'] = fn ($flags) => UserDirectoryFilters::enabledFeatureFlags($flags->getQuery());
        }

        return User::query()
            ->select('users.*')
            ->selectRaw("exists (select 1 from partner_connections where partner_connections.owner_user_id = users.id) or exists (select 1 from partner_connections join user_workspace on user_workspace.workspace_id = partner_connections.workspace_id where user_workspace.user_id = users.id) as backoffice_has_partner_connection")
            ->with($relations)
            ->withExists(['twoFactorAuth as two_factor_enabled' => UserDirectoryFilters::enabledTwoFactor(...)])
            // `forms_count` is the forms this person made their own; the drafts
            // the editor kept by itself from an opened template, untouched
            // since, are counted beside it rather than inside it.
            ->withCount([
                'forms as forms_count' => fn ($forms) => $forms->authored(),
                'forms as auto_kept_drafts_count' => fn ($forms) => $forms->untouchedAutoKept(),
            ])
            ->withCount(['workspaces', 'submissions as submissions_count' => function ($sub) {
                $sub->where('status', FormSubmission::STATUS_COMPLETED);
            }])
            ->withMax('forms as last_form_at', 'created_at')
            // How much mail this account has received, and whether any of it
            // landed. The directory is where operators decide who to contact
            // next, and until now it could not show what had already been
            // tried — so the same quiet account could be picked for a campaign
            // it had already been sent twice.
            //
            // `attempted()` is the denominator used everywhere else: a message
            // the consent gate blocked was never received, and counting it
            // here would tell an operator somebody had been emailed when they
            // deliberately had not.
            ->withCount([
                'emailMessages as emails_sent_count' => fn ($messages) => $messages->attempted(),
                'emailMessages as emails_opened_count' => fn ($messages) => $messages
                    ->attempted()
                    ->whereNotNull('first_opened_at'),
            ])
            ->withMax(['emailMessages as last_email_at' => fn ($messages) => $messages->attempted()], 'created_at')
            ->withMax(['emailMessages as last_email_opened_at' => fn ($messages) => $messages->attempted()], 'first_opened_at');
    }

    /**
     * Free-text search across the identifiers an operator actually arrives
     * with: an email, a name, or a bare user id copied out of an audit log.
     *
     * Two things this has to get right, both of which are silent when wrong:
     *
     * 1. **Case.** Postgres `LIKE` is case-sensitive, so a support agent
     *    pasting `Dana@Example.com` out of a ticket used to get zero results
     *    for an account that plainly exists. Postgres gets `ILIKE`; SQLite's
     *    `LIKE` is already case-insensitive for ASCII, and neither engine
     *    folds case for Hebrew (it has none), so the two agree.
     * 2. **Wildcards.** `%` and `_` are LIKE metacharacters: unescaped, a
     *    search for `%` matches the entire table. Escaping them only works if
     *    the escape character is declared — SQLite has *no* default escape
     *    character, so the backslashes would otherwise be matched literally.
     *    The escape char itself is escaped first, or a trailing `\` in the
     *    query would escape the closing wildcard.
     */
    private function applySearch($query, string $q): void
    {
        $operator = $query->getConnection()->getDriverName() === 'pgsql' ? 'ILIKE' : 'LIKE';
        $like = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $q) . '%';

        $query->where(function ($inner) use ($like, $operator, $q) {
            $inner->whereRaw("email {$operator} ? ESCAPE ?", [$like, '\\'])
                ->orWhereRaw("name {$operator} ? ESCAPE ?", [$like, '\\']);

            // Audit-log rows, support tickets and Paddle notes all carry the
            // numeric user id; make it findable rather than a dead end.
            if (ctype_digit($q) && (int) $q > 0) {
                $inner->orWhere('id', (int) $q);
            }

            // A caller reads out their number however they write it, often
            // only part of it; it is stored in E.164, so the typed form is
            // normalised before matching.
            AccountPhone::orWhereMatches($inner, $q);
        });
    }

    /**
     * Force-verify a user's email.
     *
     * The only write on this surface, and it is a privileged mutation on
     * someone else's account, so it is deliberately boring: the state change
     * is a single conditional UPDATE (idempotent — a second call is a no-op
     * and does not re-fire `Verified`), every attempt is audited with the
     * acting admin, and a failure is audited too rather than vanishing.
     *
     * The response carries the refreshed row so the console can patch that one
     * user in place instead of refetching the whole list, which would silently
     * move rows out from under the operator when the list is sorted by
     * verification state.
     */
    public function verifyEmail(Request $request, User $user, EmailVerificationService $emailVerification): JsonResponse
    {
        $request->validate(['expected_email' => ['nullable', 'string', 'max:255']]);

        // The address the operator saw in the console, or the one the account
        // had when this request began. If the account moves to another before
        // the write, the operator verified nothing they looked at.
        $expectedEmail = $request->filled('expected_email')
            ? (string) $request->input('expected_email')
            : (string) $user->email;

        try {
            $changed = $emailVerification->verify($user, $expectedEmail);
        } catch (EmailChangedDuringVerificationException) {
            $user->refresh();

            AdminAuditLogger::logFailure(
                'user.email.verify',
                targetType: $user,
                summary: 'Manual email verification refused: the email changed',
                meta: [
                    'expected_email' => $expectedEmail,
                    'email' => $user->email,
                    'error' => 'email_changed',
                ],
            );

            return response()->json([
                'message' => trans('verification.email_changed'),
                'reason' => 'email_changed',
                'id' => $user->id,
                'email_verified_at' => $user->email_verified_at?->toIso8601String(),
                'changed' => false,
                'user' => UserSummaryResource::make($this->summaryFor($user))->toArray($request),
            ], 409);
        } catch (Throwable $exception) {
            AdminAuditLogger::logFailure(
                'user.email.verify',
                targetType: $user,
                summary: 'Manual email verification failed',
                meta: [
                    'email' => $user->email,
                    'error' => $exception->getMessage(),
                ],
            );

            throw $exception;
        }

        AdminAuditLogger::log(
            'user.email.verify',
            targetType: $user,
            summary: $changed ? 'Email manually verified' : 'Email was already verified',
            meta: [
                'email' => $user->email,
                'changed' => $changed,
            ],
        );

        return response()->json([
            'id' => $user->id,
            'email_verified_at' => $user->email_verified_at?->toIso8601String(),
            // Distinguishes "we verified them just now" from "someone else
            // already had", so the console can say which one happened.
            'changed' => $changed,
            'user' => UserSummaryResource::make($this->summaryFor($user))->toArray($request),
        ]);
    }

    /**
     * Reload one user through the same projection the list uses, so a patched
     * row is shaped exactly like the rows around it.
     */
    private function summaryFor(User $user): User
    {
        $fresh = $this->baseQuery()->whereKey($user->getKey())->firstOrFail();
        $fresh->setAttribute('backoffice_plan_tier', PlanPolicy::resolveUserTier($fresh));
        $fresh->setAttribute('backoffice_current_page', app(PageActivity::class)->currentPage($fresh));
        if ((bool) $fresh->backoffice_has_partner_connection) {
            PartnerConnectionPresenter::attachToUsers(new \Illuminate\Database\Eloquent\Collection([$fresh]));
        }

        return $fresh;
    }

    /**
     * Constrain the user list to an effective plan tier or billing source.
     *
     * - `free`: no active or trialing subscription.
     * - `subscribed` (the Paying cohort): a real Paddle subscription past its
     *   trial. Trials and staff grants are not paying, whatever tier they
     *   render; see {@see BillingSource}.
     * - `trial`: on either trial kind, card on file or not.
     * - `staff_grant`: on a free plan a staff member gave.
     * - `lite` / `basic` / `pro`: a self-serve (`type = default`) subscription
     *   carrying that tier's product, the Paddle one or the synthetic one a
     *   grant or the signature-form trial stamps, so a row badged Basic is in
     *   the Basic filter however it got there.
     * - `enterprise` (Unlimited): an enterprise contract, a legacy single-tier
     *   Pro subscription that grandfathers to Unlimited, or an Unlimited grant.
     */
    private function applyPlanFilter($query, string $plan): void
    {
        if ($plan === 'free') {
            $query->whereDoesntHave('subscriptions', function ($sub) {
                $sub->whereIn('status', ['active', 'trialing']);
            });

            return;
        }

        $source = match ($plan) {
            'subscribed' => BillingSource::PAID,
            'trial' => BillingSource::TRIAL,
            'staff_grant' => BillingSource::STAFF_GRANT,
            default => null,
        };

        if ($source !== null) {
            BillingSource::constrainUsers($query, $source);

            return;
        }

        if ($plan === 'enterprise') {
            $productIds = array_values(array_filter([
                BillingHelper::getProductId('legacy_default'),
                BillingHelper::manualProductIdForTier('enterprise'),
            ]));
            $query->whereHas('subscriptions', function ($sub) use ($productIds) {
                $sub->whereIn('status', ['active', 'trialing'])
                    ->where(function ($scope) use ($productIds) {
                        $scope->where('type', 'enterprise');
                        if ($productIds !== []) {
                            $scope->orWhere(function ($legacy) use ($productIds) {
                                $legacy->where('type', 'default')
                                    ->whereHas('items', function ($item) use ($productIds) {
                                        $item->whereIn('product_id', $productIds);
                                    });
                            });
                        }
                    });
            });

            return;
        }

        // lite / basic / pro: the Paddle product or the synthetic grant one.
        // Unconfigured products (no Paddle id yet) still match grants.
        $productIds = array_values(array_filter([
            BillingHelper::getProductId($plan),
            BillingHelper::manualProductIdForTier($plan),
        ]));
        $query->whereHas('subscriptions', function ($sub) use ($productIds) {
            $sub->whereIn('status', ['active', 'trialing'])
                ->where('type', 'default')
                ->whereHas('items', function ($item) use ($productIds) {
                    $item->whereIn('product_id', $productIds);
                });
        });
    }
}
