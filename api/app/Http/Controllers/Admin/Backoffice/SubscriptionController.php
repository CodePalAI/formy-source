<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Admin\Backoffice\Concerns\SortsBackofficeLists;
use App\Http\Resources\Admin\Backoffice\SubscriptionSummaryResource;
use App\Models\Billing\Subscription;
use App\Models\User;
use App\Service\Admin\PartnerConnectionPresenter;
use App\Service\Auth\AccountPhone;
use App\Service\Billing\BillingSource;
use App\Service\Billing\SubscriptionPriceBook;
use App\Service\Billing\SubscriptionState;
use App\Service\BillingHelper;
use Illuminate\Database\Eloquent\Relations\MorphTo;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Admin-only paginated subscriptions list. Reads from the local
 * `subscriptions` table — Paddle webhooks (`subscription.*`) keep this
 * in sync so we don't fan out to Paddle per request.
 *
 * This is the revenue screen, so two rules apply throughout. Every filter and
 * every ordering happens in SQL: narrowing or sorting a page in PHP would make
 * the total count, the page boundaries and the CSV export disagree with each
 * other. And every column reference is table-qualified, because the customer
 * sort joins `users` — which also has `id`, `name`, `status`-shaped columns —
 * and an unqualified `order by created_at` would silently sort by the wrong
 * table's timestamp.
 */
class SubscriptionController extends Controller
{
    use SortsBackofficeLists;

    public const PER_PAGE_DEFAULT = 25;
    public const PER_PAGE_MAX = 100;

    /**
     * Plan families an operator can filter by. `custom` is everything with no
     * self-serve catalog plan behind it — enterprise contracts, legacy
     * grandfathered products, admin-granted Pro.
     */
    public const PLAN_FILTERS = ['all', 'lite', 'basic', 'pro', 'enterprise', 'custom'];

    /**
     * Where the access comes from (see {@see BillingSource}). `trial` is both
     * trial kinds together, the card-on-file Paddle trial and the cardless
     * signature-form one.
     *
     * @return array<int, string>
     */
    public static function sourceFilters(): array
    {
        return ['all', BillingSource::TRIAL, ...BillingSource::subscriptionSources()];
    }

    /**
     * Sortable orderings.
     *
     * `ending` surfaces the subscriptions an operator actually chases: soonest
     * scheduled end first, with the (majority) open-ended rows pushed to the
     * back rather than sorting as "earliest null". `urgency` orders by how much
     * trouble a row is in, which is what "sort by status" is actually asking
     * for — alphabetical statuses tell nobody anything. `amount_*` and
     * `customer*` sort on values that live outside this table, so they bring
     * their own join/subquery with them.
     *
     * @return array<string, array{0: string|\Closure, 1: string}>
     */
    public static function sorts(): array
    {
        return [
            'newest' => ['subscriptions.created_at', 'desc'],
            'oldest' => ['subscriptions.created_at', 'asc'],
            // Trouble first, then newest within each bucket — so the default
            // view answers "what needs me?" and "what just happened?" in one
            // pass. The declared direction is what the id tie-breaker follows,
            // and it has to match the last meaningful ordering (created_at
            // desc) or two rows written in the same second come back inverted.
            'urgency' => [fn ($query) => self::orderByUrgency($query), 'desc'],
            // Retained: `status` is what the sort control used to call this,
            // and admin URLs get bookmarked and pasted into tickets.
            'status' => [fn ($query) => self::orderByUrgency($query), 'desc'],
            'ending' => [
                fn ($query) => $query
                    ->orderByRaw('subscriptions.ends_at is null')
                    ->orderBy('subscriptions.ends_at', 'asc'),
                'asc',
            ],
            'ending_last' => [
                fn ($query) => $query
                    ->orderByRaw('subscriptions.ends_at is null')
                    ->orderBy('subscriptions.ends_at', 'desc'),
                'desc',
            ],
            'amount_high' => [fn ($query) => self::orderByAmount($query, 'desc'), 'desc'],
            'amount_low' => [fn ($query) => self::orderByAmount($query, 'asc'), 'asc'],
            'customer' => [fn ($query) => self::orderByCustomer($query, 'asc'), 'asc'],
            'customer_desc' => [fn ($query) => self::orderByCustomer($query, 'desc'), 'desc'],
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
            // `attention` is the cross-cutting "needs an operator" bucket; the
            // rest are the derived states the status column actually renders,
            // so filtering by what you can see is guaranteed to work.
            'status' => 'nullable|in:' . implode(',', array_merge(
                ['all', 'attention'],
                SubscriptionState::all(),
            )),
            'plan' => 'nullable|in:' . implode(',', self::PLAN_FILTERS),
            'source' => 'nullable|in:' . implode(',', self::sourceFilters()),
            'partner' => 'nullable|in:all,any,fireberry,cashcow,morning,none',
            'per_page' => 'nullable|integer|min:1|max:' . self::PER_PAGE_MAX,
            'sort' => $this->backofficeSortRule(self::sorts()),
        ]);

        $perPage = (int) $request->input('per_page', self::PER_PAGE_DEFAULT);
        $status = (string) $request->input('status', 'all');
        $plan = (string) $request->input('plan', 'all');
        $source = (string) $request->input('source', 'all');
        $partner = (string) $request->input('partner', 'all');
        $q = trim((string) $request->input('q', ''));

        $query = Subscription::query()
            // Without this the customer sort's join makes `select *` return
            // the joined user's columns on top of the subscription's own.
            ->select('subscriptions.*')
            ->with([
                // Constrained through morphWith so the owner's workspaces come
                // back in the same two queries as the owners themselves — the
                // row shows which workspace the money is for, and a 100-row
                // page must not cost 100 lookups to say so.
                'billable' => fn (MorphTo $billable) => $billable->morphWith([
                    User::class => [
                        'workspaces' => fn ($workspaces) => $workspaces
                            ->select('workspaces.id', 'workspaces.name')
                            ->orderBy('workspaces.id'),
                    ],
                ]),
                'items',
                // What tells the signature-form trial from a staff gift; read
                // by the row's source and state. One query for the page.
                'grantOffers',
            ]);

        // Qualified tie-breaker: the customer sort joins `users`, which has its
        // own `id`, and an unqualified one is ambiguous the moment it does.
        $this->applyBackofficeSort($query, $request->input('sort'), self::sorts(), 'newest', 'subscriptions.id');

        if ($status === 'attention') {
            SubscriptionState::constrainAttention($query);
        } elseif ($status !== '' && $status !== 'all') {
            SubscriptionState::constrain($query, $status);
        }

        if ($plan !== 'all') {
            $this->applyPlanFilter($query, $plan);
        }

        if ($source !== 'all') {
            BillingSource::constrain($query, $source);
        }

        if ($partner !== 'all') {
            $this->applyPartnerFilter($query, $partner);
        }

        if ($q !== '') {
            // Two engine defaults have to be reconciled here.
            //
            // 1. Case. Postgres `LIKE` is case-sensitive, so searching "sharon"
            //    used to miss "Sharon Hintz" entirely — a search box that
            //    silently fails on capitalisation is worse than no search box.
            // 2. The escape character. Escaping `%` to `\%` only means anything
            //    if the statement says which character escapes. Postgres and
            //    MySQL default to backslash, but SQLite — the driver these
            //    tests run on — has no default at all and matches the backslash
            //    literally, so a search for `100%` found nothing. Declaring it
            //    makes both engines agree, and matches every other backoffice
            //    search endpoint. It is bound rather than written inline
            //    because PDO reads a literal `ESCAPE '\'` as an escaped quote.
            //
            // The escape character itself is escaped first, or a trailing `\`
            // in the query would escape the closing wildcard.
            $like = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $q) . '%';
            $operator = $query->getConnection()->getDriverName() === 'pgsql' ? 'ILIKE' : 'LIKE';

            $query->where(function ($inner) use ($like, $operator, $q) {
                $inner->whereRaw("subscriptions.paddle_id {$operator} ? ESCAPE ?", [$like, '\\'])
                    ->orWhereHasMorph(
                        'billable',
                        [User::class],
                        function ($owner) use ($like, $operator, $q) {
                            $owner->where(function ($person) use ($like, $operator, $q) {
                                $person->whereRaw("users.email {$operator} ? ESCAPE ?", [$like, '\\'])
                                    ->orWhereRaw("users.name {$operator} ? ESCAPE ?", [$like, '\\']);
                                AccountPhone::orWhereMatches($person, $q, 'users.phone');
                            });
                        },
                    );
            });
        }

        $paginator = $query->paginate($perPage)->withQueryString();
        PartnerConnectionPresenter::attachToSubscriptions($paginator->getCollection());

        return SubscriptionSummaryResource::collection($paginator);
    }

    private function applyPartnerFilter($query, string $partner): void
    {
        if ($partner === 'none') {
            $query->whereHasMorph('billable', [User::class], function ($owner): void {
                PartnerConnectionPresenter::constrainUser($owner, 'none');
            });

            return;
        }

        $query->whereHasMorph('billable', [User::class], function ($owner) use ($partner): void {
            PartnerConnectionPresenter::constrainUser($owner, $partner);
        });
    }

    /**
     * Constrain to a plan family.
     *
     * The filter used to run against `subscriptions.type`, which is Cashier's
     * subscription *name* (`default` / `enterprise`) and not a plan at all — so
     * its options never matched the tiers the plan column renders, and the
     * `free` option could not match anything, since a free account has no
     * subscription row to list.
     *
     * It now mirrors `SubscriptionSummaryResource::resolvePlanFamily()` exactly,
     * so every row the plan column names is reachable by the matching filter
     * option. That equivalence is what a subsequent bug turned on: an
     * admin-granted Pro carries the synthetic `manual_pro` product id rather
     * than a Paddle one, so the column read "פרו" while `plan=pro` — which only
     * knew about the Paddle id — returned nothing.
     */
    private function applyPlanFilter($query, string $plan): void
    {
        if ($plan === 'enterprise') {
            // Mirrors the resource: Cashier's `enterprise` subscription name,
            // the pre-2026 single-tier product grandfathered to Unlimited, or
            // an admin grant stamped at the Unlimited tier.
            $enterpriseProductIds = array_values(array_filter([
                BillingHelper::getProductId('legacy_default'),
                BillingHelper::manualProductIdForTier('enterprise'),
            ]));

            $query->where(function ($scope) use ($enterpriseProductIds) {
                $scope->where('subscriptions.type', 'enterprise');
                if ($enterpriseProductIds !== []) {
                    $scope->orWhereHas('items', fn ($item) => $item->whereIn('product_id', $enterpriseProductIds));
                }
            });

            return;
        }

        if ($plan === 'custom') {
            // Exactly what the plan column shows as "custom": a row whose line
            // items map to no tier at all. Enterprise contracts are *not* here —
            // the column names them Unlimited, so the enterprise option owns
            // them. With no catalog configured the doesn't-have clause is
            // trivially true, which is the honest answer, since nothing beyond
            // an admin grant would be named either.
            $productIds = self::namedTierProductIds();

            $query->where('subscriptions.type', '!=', 'enterprise')
                ->whereDoesntHave('items', fn ($item) => $item->whereIn('product_id', $productIds));

            return;
        }

        $productIds = self::productIdsForTier($plan);

        // An unconfigured product cannot match a row; say so with an impossible
        // predicate rather than silently listing everything.
        if ($productIds === []) {
            $query->whereRaw('1 = 0');

            return;
        }

        // `type = enterprise` short-circuits the resource's tier resolution, so
        // it must short-circuit the filter too — otherwise a contract carrying
        // a stray plan item would answer to a filter it is never labelled with.
        $query->where('subscriptions.type', '!=', 'enterprise')
            ->whereHas('items', fn ($item) => $item->whereIn('product_id', $productIds));
    }

    /**
     * Every product id that resolves to a given self-serve tier, mirroring
     * `BillingHelper::tierForProductId()`. Grantable tiers have two: the Paddle
     * product and the synthetic id written by an admin plan grant.
     *
     * @return array<int, string>
     */
    private static function productIdsForTier(string $tier): array
    {
        $ids = [
            BillingHelper::getProductId($tier),
            BillingHelper::manualProductIdForTier($tier),
        ];

        return array_values(array_filter($ids));
    }

    /**
     * Every product id the plan column can put a name to, across all tiers.
     * The complement of this set is what the `custom` option means.
     *
     * @return array<int, string>
     */
    private static function namedTierProductIds(): array
    {
        return collect(['lite', 'basic', 'pro', 'legacy_default'])
            ->flatMap(fn ($tier) => self::productIdsForTier($tier))
            ->merge(BillingHelper::manualProductIds())
            ->unique()
            ->values()
            ->all();
    }

    /**
     * Trouble first: failing payments, then expired trials, then everything
     * winding down, then the healthy rows nobody needs to look at.
     */
    private static function orderByUrgency($query)
    {
        return $query
            ->orderByRaw(self::urgencySql())
            ->orderBy('subscriptions.created_at', 'desc');
    }

    /**
     * The urgency ladder itself, as a CASE an operator could read out loud.
     */
    private static function urgencySql(): string
    {
        $now = now()->toDateTimeString();
        $statuses = [
            Subscription::STATUS_PAST_DUE,
            Subscription::STATUS_TRIALING,
            Subscription::STATUS_PAUSED,
            Subscription::STATUS_ACTIVE,
        ];

        // No user input reaches this string: every fragment is a class constant
        // or a server-generated timestamp.
        [$pastDue, $trialing, $paused, $active] = array_map(
            fn ($status) => "'" . $status . "'",
            $statuses,
        );
        // The two grant rules SubscriptionState::derive() applies before the
        // end-date one: the signature-form trial is a trial, not a cancellation,
        // and a revoked grant is over.
        $appTrial = SubscriptionState::activeAppTrialSql();
        $revokedGrant = SubscriptionState::revokedGrantSql();

        return "case
            when subscriptions.status = {$pastDue} then 0
            when subscriptions.status = {$trialing} and subscriptions.trial_ends_at is not null and subscriptions.trial_ends_at <= '{$now}' then 1
            when subscriptions.status = {$trialing} then 2
            when {$appTrial} and (subscriptions.ends_at is null or subscriptions.ends_at > '{$now}') then 2
            when {$revokedGrant} then 6
            when subscriptions.ends_at is not null and subscriptions.ends_at > '{$now}' then 3
            when subscriptions.status = {$paused} then 4
            when subscriptions.status = {$active} then 5
            else 6
        end";
    }

    /**
     * Order by what the subscription is worth per month.
     *
     * The amount is not a column — it is the catalog price behind each line
     * item — so it is resolved in a correlated subquery against the same price
     * book the rows are rendered from. Monthly-equivalent, so a yearly plan
     * compares against a monthly one instead of dwarfing it, and rows we have
     * no price for sort as 0 rather than dropping out of the result.
     */
    private static function orderByAmount($query, string $direction)
    {
        $index = SubscriptionPriceBook::index();

        if ($index === []) {
            return $query;
        }

        $case = 'case';
        $bindings = [];
        foreach ($index as $priceId => $entry) {
            $case .= ' when subscription_items.price_id = ? then ?';
            $bindings[] = (string) $priceId;
            $bindings[] = $entry['monthly_amount'];
        }
        $case .= ' else 0 end';

        $amount = DB::table('subscription_items')
            ->selectRaw("coalesce(sum(({$case}) * coalesce(subscription_items.quantity, 1)), 0)", $bindings)
            ->whereColumn('subscription_items.subscription_id', 'subscriptions.id');

        return $query
            ->selectSub($amount, 'monthly_amount_minor')
            ->orderBy('monthly_amount_minor', $direction);
    }

    /**
     * Order by the paying customer's name.
     *
     * `billable` is a morph, so this is a left join on the user side of it —
     * left, because a subscription whose owner was deleted still has to appear
     * (with its billable id) rather than disappear from the list the moment an
     * operator sorts by customer. Orphans sort last in both directions: they
     * are the rows least likely to be what someone is scanning for.
     */
    private static function orderByCustomer($query, string $direction)
    {
        $morphClass = (new User())->getMorphClass();

        return $query
            ->leftJoin('users', function ($join) use ($morphClass) {
                $join->on('users.id', '=', 'subscriptions.billable_id')
                    ->where('subscriptions.billable_type', '=', $morphClass);
            })
            ->orderByRaw('users.name is null')
            ->orderBy('users.name', $direction);
    }
}
