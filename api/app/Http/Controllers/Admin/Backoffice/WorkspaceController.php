<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Admin\Backoffice\Concerns\SortsBackofficeLists;
use App\Http\Resources\Admin\Backoffice\WorkspaceDetailResource;
use App\Http\Resources\Admin\Backoffice\WorkspaceSummaryResource;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Admin\PartnerConnectionPresenter;
use App\Service\Auth\AccountPhone;
use App\Service\BillingHelper;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\Plans\PlanPolicy;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;

/**
 * Admin-only paginated workspace list.
 *
 * The workspace is the account boundary — members, forms and billing all hang
 * off it — so this list is the console's hub. Two properties matter above all:
 *
 *  1. The relational counts (members, forms) are produced by aggregate
 *     sub-selects on the list query, never per row. The `users_count`
 *     accessor on the model issues its own COUNT whenever the relation is not
 *     loaded, which turned a 25-row page into 28 queries; with the aliases
 *     below a page costs a fixed six (count, page, owners, and the owners'
 *     subscriptions / licences / billing customers) at any page size.
 *  2. Every filter is applied *before* pagination, so `meta.total` always
 *     describes the rows an operator can actually page through.
 */
class WorkspaceController extends Controller
{
    use SortsBackofficeLists;

    public const PER_PAGE_DEFAULT = 25;
    public const PER_PAGE_MAX = 100;

    /**
     * Owners embedded in each list row. Beyond this the UI collapses to
     * "+N more" and the detail drawer carries the full membership, so the
     * row payload stays bounded no matter how many admins an account has.
     */
    public const OWNERS_PREVIEW = 3;

    /** Members / forms embedded in the detail drawer. */
    public const DETAIL_LIMIT = 100;

    /** Subscription states that count as a live entitlement. */
    private const LIVE_SUBSCRIPTION_STATES = ['active', 'trialing'];

    /**
     * Whitelisted orderings.
     *
     * `forms_count` / `members_count` are real selected columns (aggregate
     * sub-selects) by the time ordering is applied. `last_form` repeats its
     * sub-select rather than referencing the alias: PostgreSQL only resolves
     * an output name in ORDER BY when it appears bare, never inside an
     * expression, and the COALESCE is what pushes never-used workspaces to
     * the bottom without relying on NULLS LAST (unsupported on older SQLite).
     *
     * Both directions are exposed for every derived count so a header click
     * can cycle asc -> desc -> unsorted instead of dead-ending.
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
            'forms' => ['forms_count', 'desc'],
            'forms_asc' => ['forms_count', 'asc'],
            'members' => ['members_count', 'desc'],
            'members_asc' => ['members_count', 'asc'],
            'last_form' => [
                fn ($query) => $query->orderByRaw(
                    'coalesce((select max(created_at) from forms'
                    . ' where forms.workspace_id = workspaces.id'
                    . ' and forms.deleted_at is null), ?) desc',
                    ['1970-01-01 00:00:00'],
                ),
                'desc',
            ],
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
            'plan' => 'nullable|in:all,free,lite,basic,pro,enterprise,trialing',
            'partner' => 'nullable|in:all,any,fireberry,cashcow,morning,none',
            // Is anything being built in here at all?
            'usage' => 'nullable|in:all,empty,active',
            // Solo account vs. a real team.
            'size' => 'nullable|in:all,solo,team',
            // Accounts with nobody to contact (last admin deleted or demoted).
            'owner' => 'nullable|in:all,assigned,unowned',
            'per_page' => 'nullable|integer|min:1|max:' . self::PER_PAGE_MAX,
            'sort' => $this->backofficeSortRule(self::sorts()),
        ]);

        $perPage = (int) $request->input('per_page', self::PER_PAGE_DEFAULT);
        $plan = (string) $request->input('plan', 'all');
        $usage = (string) $request->input('usage', 'all');
        $size = (string) $request->input('size', 'all');
        $owner = (string) $request->input('owner', 'all');
        $partner = (string) $request->input('partner', 'all');
        $q = trim((string) $request->input('q', ''));

        $query = Workspace::query()
            ->with(['owners' => function ($owners) {
                // The plan accessors resolve a workspace's tier from its
                // admins' entitlements. Loading those entitlements here is
                // what keeps the whole page at a fixed query count instead of
                // four extra relation loads per row on a cold cache.
                $owners->select('users.id', 'users.name', 'users.email', 'users.phone')
                    ->with([
                        'subscriptions' => fn ($subscription) => $subscription
                            ->whereIn('status', self::LIVE_SUBSCRIPTION_STATES)
                            ->with('items'),
                        // Pre-filtered to active: User::activeLicense() takes
                        // the first row of an eager-loaded `licenses`.
                        'licenses' => fn ($license) => $license->active(),
                        // Cashier reads the billing customer to answer
                        // onGenericTrial(), which `is_trialing` goes through —
                        // one query per owner without this.
                        'customer',
                    ])
                    ->orderBy('users.id');
            }])
            ->withCount([
                // Aliased deliberately. `users_count` is also a cached
                // accessor on the model, and an accessor wins over a raw
                // attribute — a `users_count` alias would be silently
                // discarded in favour of a per-row COUNT.
                'users as members_count',
                'owners as owners_count',
                // Soft-deleted forms are excluded (the relation carries
                // Form's SoftDeletingScope) so this agrees with the Forms
                // tab's default `state=active` view. Stated explicitly so a
                // later withoutGlobalScopes() cannot quietly inflate it.
                'forms as forms_count' => fn ($forms) => $forms->whereNull('forms.deleted_at'),
            ])
            ->withMax(
                ['forms as last_form_at' => fn ($forms) => $forms->whereNull('forms.deleted_at')],
                'created_at',
            );

        if ($q !== '') {
            $this->applySearch($query, $q);
        }

        if ($plan !== 'all') {
            $this->applyPlanFilter($query, $plan);
        }

        match ($usage) {
            'empty' => $query->whereDoesntHave('forms'),
            'active' => $query->whereHas('forms'),
            default => null,
        };

        match ($size) {
            'solo' => $query->has('users', '=', 1),
            'team' => $query->has('users', '>=', 2),
            default => null,
        };

        match ($owner) {
            'unowned' => $query->whereDoesntHave('owners'),
            'assigned' => $query->whereHas('owners'),
            default => null,
        };

        if ($partner !== 'all') {
            PartnerConnectionPresenter::constrainWorkspace($query, $partner);
        }

        $this->applyBackofficeSort($query, $request->input('sort'), self::sorts(), 'newest');

        $paginator = $query->paginate($perPage)->withQueryString();

        // Each row's plan first asks whether a contract covers its workspace:
        // asked once for the whole page.
        app(EnterpriseContracts::class)->prime($paginator->getCollection()->modelKeys());

        PartnerConnectionPresenter::attachToWorkspaces($paginator->getCollection());

        $paginator->getCollection()->each(function (Workspace $workspace): void {
            // is_pro / is_trialing / plan_tier all read `users` and filter it
            // on the pivot role, falling back to their own query whenever the
            // relation is missing — one per row, per accessor. `owners` is
            // exactly that filtered set, so handing it over resolves every
            // plan attribute from memory.
            $workspace->setRelation('users', $workspace->owners);
        });

        return WorkspaceSummaryResource::collection($paginator);
    }

    /**
     * Everything inside one account: its full membership (with the pivot role
     * that says who to contact) and the forms it holds.
     *
     * This exists because neither the Users tab nor the Forms tab accepts a
     * workspace filter, so without it an operator who finds an account has no
     * in-console way to see what is actually in it.
     */
    public function show(Workspace $workspace)
    {
        $workspace->loadCount([
            'users as members_count',
            'forms as forms_count' => fn ($forms) => $forms->whereNull('forms.deleted_at'),
        ]);

        $workspace->setRelation('users', $workspace->users()
            ->select('users.id', 'users.name', 'users.email', 'users.phone', 'users.email_verified_at', 'users.blocked_at')
            ->with([
                'subscriptions' => fn ($subscription) => $subscription
                    ->whereIn('status', self::LIVE_SUBSCRIPTION_STATES)
                    ->with('items'),
                'licenses' => fn ($license) => $license->active(),
            ])
            // Admins first — the operator is nearly always looking for someone
            // to contact — then oldest member first for a stable order.
            ->orderByRaw('case when user_workspace.role = ? then 0 else 1 end', [User::ROLE_ADMIN])
            ->orderBy('user_workspace.id')
            ->limit(self::DETAIL_LIMIT)
            ->get());

        $workspace->setRelation('forms', $workspace->forms()
            ->select('id', 'workspace_id', 'slug', 'title', 'visibility', 'created_at')
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit(self::DETAIL_LIMIT)
            ->get());

        return new WorkspaceDetailResource($workspace);
    }

    /**
     * Free-text search across the workspace name, its emoji icon, its numeric
     * id and its members.
     *
     * Two things here are easy to get wrong and impossible to see on the test
     * driver:
     *
     *  - **Case.** PostgreSQL's `LIKE` is case-sensitive; SQLite's is not (for
     *    ASCII). An operator pasting `Acme Corp` or `Dana@Example.com` out of a
     *    ticket got nothing back in production while every test passed. Postgres
     *    gets `ILIKE`. Hebrew has no case, so the two drivers agree on it either
     *    way — this only ever mattered for the Latin-script names and the
     *    emails.
     *  - **Wildcards.** `%` and `_` are metacharacters. Without escaping,
     *    searching for `_` matches every workspace, which reads as "search is
     *    broken".
     *
     * The escape character is `!`, not the conventional backslash: PDO scans the
     * statement for `?` placeholders and treats `\'` as an escaped quote, so a
     * literal `ESCAPE '\'` swallows the rest of the query and every later
     * placeholder disappears ("Invalid parameter number"). The clause is spelled
     * out rather than left to the driver default, because PostgreSQL and MySQL
     * assume a backslash and SQLite assumes nothing at all.
     */
    private function applySearch(Builder $query, string $q): void
    {
        $operator = $query->getConnection()->getDriverName() === 'pgsql' ? 'ilike' : 'like';
        $like = '%' . str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $q) . '%';

        $query->where(function ($inner) use ($like, $operator, $q) {
            $inner->whereRaw("workspaces.name {$operator} ? escape '!'", [$like])
                ->orWhereRaw("workspaces.icon {$operator} ? escape '!'", [$like])
                ->orWhereHas('users', function ($user) use ($like, $operator, $q) {
                    $user->where(function ($member) use ($like, $operator, $q) {
                        $member->whereRaw("users.email {$operator} ? escape '!'", [$like])
                            ->orWhereRaw("users.name {$operator} ? escape '!'", [$like]);
                        AccountPhone::orWhereMatches($member, $q, 'users.phone');
                    });
                });

            // Operators paste ids out of logs and support tickets far more
            // often than they type a partial name.
            if (ctype_digit($q)) {
                $inner->orWhere('workspaces.id', (int) $q);
            }
        });
    }

    /**
     * Constrain the list to an effective plan tier.
     *
     * A workspace's tier is the highest tier held by any of its *admin*
     * owners (PlanPolicy::resolveWorkspaceTier), so matching tier X means
     * "some owner holds X and none holds anything above it" — otherwise a
     * Pro account would also answer to `plan=basic`.
     *
     * This used to run over the already-paginated collection, which left
     * `meta.total` describing the unfiltered list: `?plan=pro` reported 92
     * results across 19 pages and rendered none of them.
     */
    private function applyPlanFilter(Builder $query, string $plan): void
    {
        if (!pricing_enabled()) {
            // Billing disabled (self-hosted without Paddle): every workspace
            // resolves to Unlimited. Anything else has to match nothing —
            // returning everything would contradict the badge on the row.
            if ($plan !== PlanPolicy::TIER_ENTERPRISE) {
                $query->whereRaw('1 = 0');
            }

            return;
        }

        if ($plan === 'trialing') {
            // Orthogonal to the tier ladder: a trial can sit on any plan, and
            // the row carries it as its own badge rather than replacing the
            // tier.
            $query->whereHas('owners', fn ($owner) => $owner->whereHas(
                'subscriptions',
                fn ($subscription) => $subscription->where('status', 'trialing'),
            ));

            return;
        }

        if ($plan === PlanPolicy::TIER_FREE) {
            $query->whereDoesntHave('owners', fn ($owner) => $this->constrainOwnerEntitled($owner));

            return;
        }

        $query->whereHas('owners', fn ($owner) => $this->constrainOwnerToTier($owner, $plan));

        foreach ($this->tiersAbove($plan) as $higher) {
            $query->whereDoesntHave('owners', fn ($owner) => $this->constrainOwnerToTier($owner, $higher));
        }
    }

    /**
     * Tiers that outrank $tier, in ascending order.
     *
     * @return array<int, string>
     */
    private function tiersAbove(string $tier): array
    {
        $ladder = [
            PlanPolicy::TIER_FREE,
            PlanPolicy::TIER_LITE,
            PlanPolicy::TIER_BASIC,
            PlanPolicy::TIER_PRO,
            PlanPolicy::TIER_ENTERPRISE,
        ];

        $index = array_search($tier, $ladder, true);

        return $index === false ? [] : array_slice($ladder, $index + 1);
    }

    /**
     * "This user pays for something" — the exact negation of
     * PlanPolicy::resolveUserTier()'s free branch.
     */
    private function constrainOwnerEntitled($owner): void
    {
        $owner->where(function ($inner) {
            $inner->whereHas('subscriptions', fn ($subscription) => $subscription
                ->whereIn('status', self::LIVE_SUBSCRIPTION_STATES)
                ->whereIn('type', ['default', 'enterprise']))
                ->orWhereHas('licenses', fn ($license) => $license->active())
                ->orWhereIn('email', (array) config('opnform.extra_pro_users_emails', []));
        });
    }

    /**
     * Owners whose entitlement lands on $tier.
     *
     * Mirrors PlanPolicy::resolveUserTier(): an enterprise contract, an active
     * lifetime license, a configured extra-pro email or an active self-serve
     * subscription whose product maps to nothing (pre-tiering "legacy Pro",
     * grandfathered rather than downgraded) all resolve to Unlimited; the
     * self-serve families match on their own product id.
     *
     * One known simplification: a customer holding two concurrent `default`
     * subscriptions is matched on either, while the accessor reads only the
     * most recent. Paddle allows a single live default subscription per
     * customer, so this is not reachable through the product.
     */
    private function constrainOwnerToTier($owner, string $tier): void
    {
        $byTier = $this->planProductIdsByTier();

        if ($tier === PlanPolicy::TIER_ENTERPRISE) {
            $mapped = array_merge([], ...array_values($byTier));
            $enterpriseProducts = $byTier[PlanPolicy::TIER_ENTERPRISE] ?? [];

            $owner->where(function ($inner) use ($mapped, $enterpriseProducts) {
                $inner->whereHas('subscriptions', fn ($subscription) => $subscription
                    ->whereIn('status', self::LIVE_SUBSCRIPTION_STATES)
                    ->where('type', 'enterprise'))
                    ->orWhereHas('licenses', fn ($license) => $license->active())
                    ->orWhereIn('email', (array) config('opnform.extra_pro_users_emails', []))
                    ->orWhereHas('subscriptions', function ($subscription) use ($mapped, $enterpriseProducts) {
                        $subscription->whereIn('status', self::LIVE_SUBSCRIPTION_STATES)
                            ->where('type', 'default')
                            ->where(function ($scope) use ($mapped, $enterpriseProducts) {
                                if ($enterpriseProducts) {
                                    $scope->whereHas('items', fn ($item) => $item->whereIn('product_id', $enterpriseProducts));
                                }

                                $scope->orWhereDoesntHave('items', function ($item) use ($mapped) {
                                    if ($mapped) {
                                        $item->whereIn('product_id', $mapped);
                                    }
                                });
                            });
                    });
            });

            return;
        }

        $products = $byTier[$tier] ?? [];

        if (!$products) {
            // The tier has no configured Paddle product in this environment,
            // so nothing can legitimately be on it.
            $owner->whereRaw('1 = 0');

            return;
        }

        $owner->whereHas('subscriptions', fn ($subscription) => $subscription
            ->whereIn('status', self::LIVE_SUBSCRIPTION_STATES)
            ->where('type', 'default')
            ->whereHas('items', fn ($item) => $item->whereIn('product_id', $products)));
    }

    /**
     * Configured Paddle product ids grouped by the tier they resolve to.
     * Built through BillingHelper so this filter and the plan badge on the
     * row can never drift apart.
     *
     * @return array<string, array<int, string>>
     */
    private function planProductIdsByTier(): array
    {
        $ids = array_map(
            fn (string $family) => BillingHelper::getProductId($family),
            BillingHelper::planFamilies(),
        );
        $ids = array_merge($ids, BillingHelper::manualProductIds());

        $map = [];
        foreach ($ids as $id) {
            if (!$id) {
                continue;
            }

            $tier = BillingHelper::tierForProductId($id);
            if ($tier === null) {
                continue;
            }

            $map[$tier][] = $id;
        }

        return array_map(fn (array $group) => array_values(array_unique($group)), $map);
    }
}
