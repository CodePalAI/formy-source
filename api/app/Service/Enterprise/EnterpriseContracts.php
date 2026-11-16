<?php

namespace App\Service\Enterprise;

use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseCustomer;
use App\Models\Enterprise\EnterpriseCustomerUser;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Plans\NativeEntitlementRoots;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Database\Connection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Which enterprise contract, if any, governs a workspace right now.
 *
 * A workspace is covered when it is linked to a customer and that customer has
 * a signed contract whose dates put it in its term or its grace period. The
 * contract then decides the workspace's tier and features, pools its AI and
 * SMS/WhatsApp use with the customer's other workspaces, and lifts per-user
 * caps for anyone working inside it. Workspaces that are not linked never
 * reach any of this, so self-serve plans behave exactly as before.
 *
 * Lookups are cached per workspace and memoised per request. Inside a native
 * entitlement scope nothing is cached: the scope reads the rows it has locked,
 * and contract changes reach sealed witnesses through workspace revisions
 * ({@see EnterpriseEntitlementWriter}).
 */
final class EnterpriseContracts
{
    /** Bumped by `forgetAll()`, and part of every workspace's cache key. */
    private const GENERATION_CACHE_KEY = 'enterprise.workspace.generation';

    /** @var array<int, array{customer_id: ?int, contracts: list<array<string, mixed>>}> */
    private array $memo = [];

    /** Contracts govern nothing where billing is off: every workspace is unlimited there. */
    public function enabled(): bool
    {
        return pricing_enabled();
    }

    public function customerIdForWorkspace(Workspace|int|null $workspace): ?int
    {
        $id = self::workspaceId($workspace);
        if ($id === null || ! $this->enabled()) {
            return null;
        }

        return $this->facts($id)['customer_id'];
    }

    /**
     * The contract that applies to a workspace at `$at`: one in its term
     * before one in grace, before one that only allows exports.
     */
    public function contractForWorkspace(Workspace|int|null $workspace, ?CarbonInterface $at = null): ?EnterpriseContract
    {
        $id = self::workspaceId($workspace);
        if ($id === null || ! $this->enabled()) {
            return null;
        }

        return self::pick($this->hydrate($this->facts($id)['contracts']), $at);
    }

    /** The contract when it is in its term or grace: the quote's promises hold. */
    public function entitledContract(Workspace|int|null $workspace, ?CarbonInterface $at = null): ?EnterpriseContract
    {
        $contract = $this->contractForWorkspace($workspace, $at);

        return $contract !== null && $contract->entitlesAt($at) ? $contract : null;
    }

    public function entitles(Workspace|int|null $workspace): bool
    {
        return $this->entitledContract($workspace) !== null;
    }

    public function grantsFeature(Workspace|int|null $workspace, string $feature): bool
    {
        return (bool) $this->entitledContract($workspace)?->hasFeature($feature);
    }

    /** A messaging channel the contract switches on for the workspace (`sms`, `whatsapp`). */
    public function grantsChannel(Workspace|int|null $workspace, string $channel): bool
    {
        return $this->grantsFeature($workspace, $channel);
    }

    /** New-style exclusions outrank rollout; legacy contracts keep their prior behavior. */
    public function excludesChannel(Workspace|int|null $workspace, string $channel): bool
    {
        if (!in_array($channel, ['sms', 'whatsapp'], true)) {
            return false;
        }

        $contract = $this->entitledContract($workspace);
        if ($contract === null || (int) $contract->readiness_version < 1) {
            return false;
        }
        $features = $contract->features;

        return is_array($features) && ($features[$channel] ?? null) === false;
    }

    /**
     * After grace: the owners' own plan applies again, Studio is read-only and
     * the library can still be downloaded.
     */
    public function exportOnly(Workspace|int|null $workspace): bool
    {
        return $this->contractForWorkspace($workspace)?->phase() === EnterpriseContract::PHASE_EXPORT_ONLY;
    }

    public function customerForWorkspace(Workspace|int|null $workspace): ?EnterpriseCustomer
    {
        $customerId = $this->customerIdForWorkspace($workspace);

        return $customerId === null ? null : EnterpriseCustomer::query()->find($customerId);
    }

    /**
     * The customer's current contract regardless of workspace: the one in its
     * term, else grace, else export, else the most recent signed or draft one.
     */
    public function currentContractForCustomer(EnterpriseCustomer|int $customer, ?CarbonInterface $at = null): ?EnterpriseContract
    {
        $customerId = $customer instanceof EnterpriseCustomer ? (int) $customer->getKey() : $customer;
        $contracts = EnterpriseContract::query()
            ->where('enterprise_customer_id', $customerId)
            ->orderByDesc('starts_at')
            ->orderByDesc('id')
            ->get();

        return self::pick($contracts->where('status', EnterpriseContract::STATUS_ACTIVE)->values()->all(), $at)
            ?? $contracts->first(fn (EnterpriseContract $contract) => $contract->phaseAt($at) === EnterpriseContract::PHASE_SCHEDULED)
            ?? $contracts->first(fn (EnterpriseContract $contract) => $contract->status === EnterpriseContract::STATUS_DRAFT)
            ?? $contracts->first();
    }

    /**
     * Whether the contract's pools can still be charged, so a pack or an
     * adjustment still gives the customer something: from activation until
     * its grace ends, and in grace only while no newer contract has taken
     * over. After that its numbers are history.
     *
     * A draft's pools are not open yet. Usage and grants are filed under the
     * contract year they fall in, and a draft's first year only starts on the
     * date it is activated with.
     */
    public function poolIsOpen(EnterpriseContract $contract, ?CarbonInterface $at = null): bool
    {
        $phase = $contract->phaseAt($at);
        if (in_array($phase, [EnterpriseContract::PHASE_SCHEDULED, EnterpriseContract::PHASE_ACTIVE], true)) {
            return true;
        }
        if ($phase !== EnterpriseContract::PHASE_GRACE) {
            return false;
        }

        return $this->currentContractForCustomer((int) $contract->enterprise_customer_id, $at)?->is($contract) ?? false;
    }

    public function isCustomerAdmin(User $user, EnterpriseCustomer|int|null $customer): bool
    {
        $customerId = $customer instanceof EnterpriseCustomer ? (int) $customer->getKey() : $customer;
        if ($customerId === null) {
            return false;
        }

        return EnterpriseCustomerUser::query()
            ->where('enterprise_customer_id', $customerId)
            ->where('user_id', $user->id)
            ->where('role', EnterpriseCustomerUser::ROLE_ADMIN)
            ->exists();
    }

    /**
     * Customers whose contract lets this user create workspaces that join it.
     *
     * @return list<array{customer: EnterpriseCustomer, contract: EnterpriseContract}>
     */
    public function autoLinkCustomersFor(User $user): array
    {
        if (! $this->enabled()) {
            return [];
        }

        $customerIds = EnterpriseCustomerUser::query()
            ->where('user_id', $user->id)
            ->where('role', EnterpriseCustomerUser::ROLE_ADMIN)
            ->pluck('enterprise_customer_id')
            ->all();

        $result = [];
        foreach (EnterpriseCustomer::query()->whereKey($customerIds)->orderBy('id')->get() as $customer) {
            $contract = $this->currentContractForCustomer($customer);
            if ($contract !== null && $contract->entitlesAt() && $contract->auto_link_new_workspaces) {
                $result[] = ['customer' => $customer, 'contract' => $contract];
            }
        }

        return $result;
    }

    /**
     * Look up many workspaces at once, for a page that lists them: two
     * queries, where each row's plan would otherwise ask on its own. Kept for
     * this request only.
     *
     * @param  iterable<int|string>  $workspaceIds
     */
    public function prime(iterable $workspaceIds): void
    {
        if (! $this->enabled() || app(NativeEntitlementRoots::class)->current() !== null) {
            return;
        }

        $ids = [];
        foreach ($workspaceIds as $id) {
            $id = (int) $id;
            if ($id > 0 && ! isset($this->memo[$id])) {
                $ids[$id] = $id;
            }
        }
        if ($ids === []) {
            return;
        }

        $links = DB::table('enterprise_customer_workspaces')
            ->whereIn('workspace_id', array_values($ids))
            ->whereNull('unlinked_at')
            ->pluck('enterprise_customer_id', 'workspace_id');

        $contracts = $links->isEmpty() ? collect() : DB::table('enterprise_contracts')
            ->whereIn('enterprise_customer_id', $links->unique()->values()->all())
            ->where('status', EnterpriseContract::STATUS_ACTIVE)
            ->orderBy('starts_at')
            ->orderBy('id')
            ->get()
            ->groupBy('enterprise_customer_id');

        foreach ($ids as $id) {
            $customerId = $links->get($id);
            $this->memo[$id] = $customerId === null
                ? ['customer_id' => null, 'contracts' => []]
                : [
                    'customer_id' => (int) $customerId,
                    'contracts' => collect($contracts->get($customerId, []))->map(fn ($row) => (array) $row)->values()->all(),
                ];
        }
    }

    /** Clear what is cached for these workspaces, here and in the shared store. */
    public function forgetWorkspaces(array $workspaceIds): void
    {
        $generation = self::generation();
        foreach ($workspaceIds as $id) {
            $id = (int) $id;
            unset($this->memo[$id]);
            try {
                Cache::forget(self::cacheKey($id, $generation));
            } catch (Throwable) {
                // A cache that cannot be reached holds nothing to forget.
            }
        }
    }

    /** Clear what is cached for every workspace, here and in the shared store. */
    public function forgetAll(): void
    {
        $this->memo = [];
        try {
            // Every workspace's key moves on; the old entries expire unread.
            Cache::forever(self::GENERATION_CACHE_KEY, self::generation() + 1);
        } catch (Throwable) {
            // Nothing cached where the cache cannot be reached.
        }
    }

    /**
     * What a workspace's entitlement rests on, for the native entitlement
     * history: its live link and the customer's signed contracts' dates,
     * tier and features. A write that changes any of it bumps the workspace's
     * entitlement revision.
     *
     * @param  list<int>  $workspaceIds
     * @return array<int, array<string, mixed>>
     */
    public static function entitlementFacts(Connection $connection, array $workspaceIds): array
    {
        if ($workspaceIds === []) {
            return [];
        }

        $links = $connection->table('enterprise_customer_workspaces')
            ->whereIn('workspace_id', $workspaceIds)
            ->whereNull('unlinked_at')
            ->orderBy('id')
            ->get(['workspace_id', 'enterprise_customer_id']);
        $customerIds = array_values(array_unique(array_map(fn ($row) => (int) $row->enterprise_customer_id, $links->all())));
        $contracts = $customerIds === [] ? collect() : $connection->table('enterprise_contracts')
            ->whereIn('enterprise_customer_id', $customerIds)
            ->where('status', EnterpriseContract::STATUS_ACTIVE)
            ->orderBy('id')
            ->get(['id', 'enterprise_customer_id', 'status', 'starts_at', 'ends_at', 'grace_days', 'export_days', 'tier', 'features']);

        $facts = [];
        foreach ($links as $link) {
            $customerId = (int) $link->enterprise_customer_id;
            $facts[(int) $link->workspace_id] = [
                'customer' => $customerId,
                'contracts' => array_values(array_map(
                    fn ($row) => [
                        'id' => (int) $row->id,
                        'starts_at' => self::stamp($row->starts_at),
                        'ends_at' => self::stamp($row->ends_at),
                        'grace_days' => (int) $row->grace_days,
                        'export_days' => (int) $row->export_days,
                        'tier' => (string) $row->tier,
                        'features' => self::canonicalFeatures($row->features),
                    ],
                    array_filter($contracts->all(), fn ($row) => (int) $row->enterprise_customer_id === $customerId),
                )),
            ];
        }

        return $facts;
    }

    /**
     * The next moment a contract changes phase for any of these workspaces.
     * A sealed entitlement must not be trusted past it.
     *
     * @param  list<int>  $workspaceIds
     */
    public static function nextBoundary(Connection $connection, array $workspaceIds, ?CarbonInterface $at = null): ?CarbonImmutable
    {
        $at = CarbonImmutable::instance($at ?? now());
        $next = null;
        foreach (self::entitlementFacts($connection, $workspaceIds) as $facts) {
            foreach ($facts['contracts'] as $row) {
                $contract = (new EnterpriseContract())->forceFill([
                    'status' => EnterpriseContract::STATUS_ACTIVE,
                    'starts_at' => $row['starts_at'],
                    'ends_at' => $row['ends_at'],
                    'grace_days' => $row['grace_days'],
                    'export_days' => $row['export_days'],
                ]);
                $boundary = $contract->nextBoundaryAfter($at);
                if ($boundary !== null && ($next === null || $boundary->lt($next))) {
                    $next = $boundary->utc();
                }
            }
        }

        return $next;
    }

    /**
     * @param  iterable<EnterpriseContract>  $contracts
     */
    private static function pick(iterable $contracts, ?CarbonInterface $at): ?EnterpriseContract
    {
        $rank = [
            EnterpriseContract::PHASE_ACTIVE => 3,
            EnterpriseContract::PHASE_GRACE => 2,
            EnterpriseContract::PHASE_EXPORT_ONLY => 1,
        ];
        $best = null;
        $bestRank = 0;
        foreach ($contracts as $contract) {
            $score = $rank[$contract->phaseAt($at)] ?? 0;
            if ($score > $bestRank || ($score === $bestRank && $score > 0 && $best !== null
                && $contract->starts_at?->gt($best->starts_at))) {
                $best = $contract;
                $bestRank = $score;
            }
        }

        return $bestRank > 0 ? $best : null;
    }

    /** @return array{customer_id: ?int, contracts: list<array<string, mixed>>} */
    private function facts(int $workspaceId): array
    {
        if (app(NativeEntitlementRoots::class)->current() !== null) {
            return $this->load($workspaceId);
        }
        if (isset($this->memo[$workspaceId])) {
            return $this->memo[$workspaceId];
        }
        // A preview writes nothing, the cache included.
        if (Workspace::persistentAttributeCacheSuspended()) {
            return $this->memo[$workspaceId] = $this->load($workspaceId);
        }

        try {
            $facts = Cache::remember(
                self::cacheKey($workspaceId, self::generation()),
                max(1, (int) config('enterprise.cache_seconds', 300)),
                fn () => $this->load($workspaceId),
            );
        } catch (Throwable) {
            $facts = $this->load($workspaceId);
        }

        return $this->memo[$workspaceId] = is_array($facts) ? $facts : $this->load($workspaceId);
    }

    /** @return array{customer_id: ?int, contracts: list<array<string, mixed>>} */
    private function load(int $workspaceId): array
    {
        $customerId = DB::table('enterprise_customer_workspaces')
            ->where('workspace_id', $workspaceId)
            ->whereNull('unlinked_at')
            ->value('enterprise_customer_id');

        if ($customerId === null) {
            return ['customer_id' => null, 'contracts' => []];
        }

        $contracts = DB::table('enterprise_contracts')
            ->where('enterprise_customer_id', $customerId)
            ->where('status', EnterpriseContract::STATUS_ACTIVE)
            ->orderBy('starts_at')
            ->orderBy('id')
            ->get()
            ->map(fn ($row) => (array) $row)
            ->all();

        return ['customer_id' => (int) $customerId, 'contracts' => $contracts];
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     * @return list<EnterpriseContract>
     */
    private function hydrate(array $rows): array
    {
        return array_map(fn (array $row) => (new EnterpriseContract())->newFromBuilder($row), $rows);
    }

    private static function workspaceId(Workspace|int|null $workspace): ?int
    {
        if ($workspace instanceof Workspace) {
            return $workspace->getKey() === null ? null : (int) $workspace->getKey();
        }

        return $workspace;
    }

    private static function cacheKey(int $workspaceId, int $generation): string
    {
        return 'enterprise.workspace.' . $workspaceId . '.g' . $generation . '.v1';
    }

    private static function generation(): int
    {
        try {
            return (int) Cache::get(self::GENERATION_CACHE_KEY, 0);
        } catch (Throwable) {
            return 0;
        }
    }

    private static function stamp(mixed $value): ?string
    {
        if ($value === null) {
            return null;
        }

        return CarbonImmutable::parse((string) $value)->utc()->format('Y-m-d\TH:i:s\Z');
    }

    private static function canonicalFeatures(mixed $value): array
    {
        $features = is_string($value) ? json_decode($value, true) : $value;
        $features = is_array($features) ? $features : [];
        $result = [];
        foreach (EnterpriseContract::FEATURES as $feature) {
            $result[$feature] = (bool) ($features[$feature] ?? false);
        }

        return $result;
    }
}
