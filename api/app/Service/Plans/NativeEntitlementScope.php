<?php

namespace App\Service\Plans;

use App\Models\User;
use App\Models\Workspace;
use App\Models\Billing\Subscription;
use App\Service\Auth\AuthorizationRevision;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Forms\NativeFormInitializationFrame;
use Carbon\CarbonImmutable;
use Closure;
use Illuminate\Database\Connection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use Laravel\Paddle\Cashier;
use LogicException;
use PDO;
use stdClass;

/** Held native dependencies only, never a bearer, approval or execution authority. */
final class NativeEntitlementScope
{
    private bool $open = true;
    private bool $complete = false;
    private ?NativeFormInitializationFrame $initialization = null;
    private readonly int $level;
    private readonly PDO $pdo;
    private ?EntitlementWitness $snapshot = null;
    private array $models = [];
    private array $memo = [];
    private array $evaluating = [];
    private array $flagsByUser = [];
    private array $activeFlags = [];
    private array $subscriptionIds = [];
    private ?string $validUntil = null;

    public function __construct(
        private readonly Connection $connection,
        private readonly EntitlementRootPlan $plan,
        private readonly stdClass $state,
        private readonly EntitlementLimits $limits,
        private readonly ?string $binding,
    ) {
        $this->level = $connection->transactionLevel();
        $this->pdo = $connection->getPdo();
    }

    public function __serialize(): array
    {
        throw new LogicException('Native entitlement scopes cannot be serialized.');
    }

    public function transactionLevel(): int
    {
        return $this->level;
    }

    public function lifecycleBinding(): ?string
    {
        $this->assertOpen();

        return $this->binding;
    }

    public function assertOpen(): void
    {
        $this->initialization?->assertTransaction();
        if (! $this->open || $this->level < 1 || $this->connection->transactionLevel() < $this->level
            || DB::connection() !== $this->connection
            || $this->connection->getPdo() !== $this->pdo
            || ! app(NativeEntitlementRoots::class)->owns($this->connection, $this)) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
    }

    public function assertUser(int $id): void
    {
        $this->assertReady();
        if (! in_array($id, $this->plan->userIds, true)) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
    }

    public function assertUserLock(int $id, bool $keyChange): void
    {
        $this->assertUser($id);
        if ($keyChange) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
    }

    public function assertReadSet(EntitlementReadSet $readSet): void
    {
        $this->assertReady();
        if ($readSet->profile !== $this->plan->readSet->profile
            || array_diff($readSet->workspaceIds, array_keys($this->plan->workspaceRevisions)) !== []) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        foreach ($readSet->formWorkspaces as $id => $workspaceId) {
            if (($this->plan->readSet->formWorkspaces[$id] ?? null) !== $workspaceId) {
                throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
            }
        }
    }

    public function initializedResult(NativeFormInitializationFrame $proof): self
    {
        $this->assertUnchanged();
        $form = $proof->assertParent($this);
        if ($this->plan->readSet->profile !== EntitlementProfile::FormDefinition
            || $this->plan->readSet->formWorkspaces !== []
            || ! in_array($form->workspace_id, $this->plan->readSet->workspaceIds, true)) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        $plan = new EntitlementRootPlan(
            new EntitlementReadSet(
                $this->plan->readSet->profile,
                $this->plan->readSet->workspaceIds,
                [$form->id => $form->workspace_id],
            ),
            $this->plan->workspaceRevisions,
            $this->plan->userIds,
            $this->plan->dependentUserIds,
            $this->plan->owners,
            $this->plan->accountUserIds,
        );
        $derived = new self($this->connection, $plan, $this->state, $this->limits, $this->binding);
        $derived->initialization = $proof;
        $derived->snapshot = $this->snapshot;
        $derived->flagsByUser = $this->flagsByUser;
        $derived->activeFlags = $this->activeFlags;
        $derived->subscriptionIds = $this->subscriptionIds;
        $derived->validUntil = $this->validUntil;
        $derived->complete = true;

        return $derived;
    }

    public function lockWorkspacesAndRecheck(): void
    {
        $this->assertReady();
        $this->assertUnchanged();
    }

    public function lockFacts(): EntitlementWitness
    {
        $this->assertOpen();
        if ($this->complete) {
            return $this->witness();
        }
        $userIds = $this->plan->dependentUserIds;
        $remaining = $this->limits->get('max_fact_rows');
        $this->lockRows(
            $this->connection->table('user_workspace')
                ->whereIn('workspace_id', array_keys($this->plan->workspaceRevisions))
                ->whereIn('user_id', $this->plan->userIds),
            ['id'],
            $remaining,
        );
        $morph = (new User())->getMorphClass();
        $customers = $this->lockRows(
            $this->connection->table('customers')->where('billable_type', $morph)->whereIn('billable_id', $userIds),
            ['id', 'trial_ends_at'],
            $remaining,
        );
        $subscriptions = $this->lockRows(
            $this->connection->table('subscriptions')->where('billable_type', $morph)->whereIn('billable_id', $userIds),
            ['id'],
            $remaining,
        );
        $this->subscriptionIds = array_column($subscriptions, 'id');
        $this->lockRows(
            $this->connection->table('subscription_items')->whereIn('subscription_id', $this->subscriptionIds),
            ['id'],
            $remaining,
        );
        $this->lockRows(
            $this->connection->table('licenses')->whereIn('user_id', $userIds),
            ['id'],
            $remaining,
        );
        $flags = $this->lockRows(
            $this->connection->table('user_feature_flags')->whereIn('user_id', $userIds),
            ['id', 'user_id', 'flag', 'enabled'],
            $remaining,
        );
        $known = FeatureFlags::knownKeys();
        if (count($known) > 128) {
            throw new EntitlementException(EntitlementFailure::LimitExceeded);
        }
        // Enterprise contracts decide the tier and features of linked
        // workspaces: their links and signed contracts are facts as well.
        $enterpriseLinks = $this->lockRows(
            $this->connection->table('enterprise_customer_workspaces')
                ->whereIn('workspace_id', array_keys($this->plan->workspaceRevisions))
                ->whereNull('unlinked_at'),
            ['id', 'enterprise_customer_id'],
            $remaining,
        );
        if ($enterpriseLinks !== []) {
            $this->lockRows(
                $this->connection->table('enterprise_contracts')
                    ->whereIn('enterprise_customer_id', array_values(array_unique(array_map(
                        fn ($row) => (int) $row->enterprise_customer_id,
                        $enterpriseLinks,
                    ))))
                    ->where('status', 'active'),
                ['id'],
                $remaining,
            );
        }
        if (config('feature-flags.enabled', true)) {
            foreach ($flags as $flag) {
                if ($flag->enabled && in_array($flag->flag, $known, true)) {
                    $this->flagsByUser[$flag->user_id][] = $flag->flag;
                }
            }
            foreach ($known as $flag) {
                if ($this->connection->table('user_feature_flags')->where('flag', $flag)->where('enabled', true)->exists()) {
                    $this->activeFlags[] = $flag;
                }
            }
        }
        $until = null;
        $customerClass = Cashier::$customerModel;
        foreach ($customers as $row) {
            if ($row->trial_ends_at === null) {
                continue;
            }
            $customer = (new $customerClass())->newFromBuilder((array) $row, $this->connection->getName());
            $date = CarbonImmutable::instance($customer->trial_ends_at)->utc();
            if ($date->isFuture() && ($until === null || $date->lt($until))) {
                $until = $date;
            }
        }
        if ($enterpriseLinks !== []) {
            // A contract that starts, ends or leaves grace changes the tier.
            $boundary = EnterpriseContracts::nextBoundary($this->connection, array_keys($this->plan->workspaceRevisions));
            if ($boundary !== null && ($until === null || $boundary->lt($until))) {
                $until = $boundary;
            }
        }
        $this->validUntil = $until?->format('Y-m-d\TH:i:s.u\Z');
        $this->snapshot = $this->capture();
        $this->complete = true;
        if ($this->plan->readSet->profile->includesQuotaWorkspaces()) {
            foreach ($this->plan->readSet->workspaceIds as $id) {
                $end = PlanPolicy::signedSubmissionsWindowEnd($this->workspace($id));
                if ($end !== null && ($until === null || $end->lt($until))) {
                    $until = CarbonImmutable::instance($end)->utc();
                }
            }
            $this->validUntil = $until?->format('Y-m-d\TH:i:s.u\Z');
            $this->snapshot = $this->capture();
        }

        return $this->witness();
    }

    public function witness(): EntitlementWitness
    {
        $this->assertReady();
        $this->assertTime();

        return $this->snapshot;
    }

    public function assertWitness(EntitlementWitness $expected): void
    {
        $this->assertUnchanged();
        if (! $this->snapshot->equals($expected)) {
            throw new EntitlementException(EntitlementFailure::HistoryChanged);
        }
    }

    public function assertUnchanged(): void
    {
        $this->assertReady();
        $this->assertTime();
        $state = $this->connection->table('native_entitlement_policy_state')->where('id', 1)->first();
        app(NativeEntitlementState::class)->assertCurrent($state);
        if ($state->operator_revision !== $this->state->operator_revision
            || $state->global_flag_revision !== $this->state->global_flag_revision
            || ! $this->snapshot->equals($this->capture())) {
            throw new EntitlementException(EntitlementFailure::HistoryChanged);
        }
    }

    public function fresh(Closure $work): mixed
    {
        $this->assertUnchanged();
        $result = $work();
        $this->assertUnchanged();

        return $result;
    }

    public function workspace(int $id): Workspace
    {
        $this->assertWorkspace($id);
        $key = Workspace::class.':'.$id;
        if (! isset($this->models[$key])) {
            $this->models[$key] = Workspace::on($this->connection->getName())->findOrFail($id);
        }

        return $this->models[$key];
    }

    public function user(int $id): User
    {
        $this->assertReady();
        if (! in_array($id, $this->plan->dependentUserIds, true)) {
            throw new EntitlementException(EntitlementFailure::UndeclaredRead);
        }
        $key = User::class.':'.$id;
        if (! isset($this->models[$key])) {
            $this->models[$key] = User::on($this->connection->getName())->findOrFail($id);
        }

        return $this->models[$key];
    }

    public function subscription(int $id): Subscription
    {
        $this->assertReady();
        if (! in_array($id, $this->subscriptionIds, true)) {
            throw new EntitlementException(EntitlementFailure::UndeclaredRead);
        }
        $key = Subscription::class.':'.$id;
        if (! isset($this->models[$key])) {
            $this->models[$key] = Subscription::on($this->connection->getName())->findOrFail($id);
        }

        return $this->models[$key];
    }

    public static function tracksAttribute(Model $model, string $attribute): bool
    {
        return match (true) {
            $model instanceof Workspace => in_array($attribute, [
                'is_pro', 'is_trialing', 'is_enterprise', 'plan_tier', 'is_yearly_plan',
                'max_file_size', 'max_forms', 'max_storage_bytes', 'max_fields_per_form',
                'custom_domain_count', 'custom_domain_count_limit', 'feature_flags',
                'signed_submissions_limit', 'signed_submissions_window',
            ], true),
            $model instanceof User => in_array($attribute, [
                'is_pro', 'is_subscribed', 'has_enterprise_subscription', 'plan_tier', 'feature_flags',
            ], true),
            default => false,
        };
    }

    public function attribute(Model $model, string $attribute, Closure $native): mixed
    {
        $this->assertReady();
        if ($model->getConnection() !== $this->connection) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        if ($model instanceof User && $attribute === 'is_pro'
            && ! in_array($model->getKey(), $this->plan->accountUserIds, true)) {
            throw new EntitlementException(EntitlementFailure::UndeclaredRead);
        }
        $fresh = $model instanceof Workspace ? $this->workspace($model->getKey()) : $this->user($model->getKey());
        if ($model !== $fresh) {
            return $fresh->getAttribute($attribute);
        }

        return $this->memoize($model::class.':'.$model->getKey().':'.$attribute, $native);
    }

    public function activeLicense(User $user, Closure $native): mixed
    {
        if ($user->getConnection() !== $this->connection) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        $fresh = $this->user($user->getKey());
        if ($fresh !== $user) {
            return $fresh->activeLicense();
        }

        return $this->memoize(User::class.':'.$user->getKey().':active_license', $native);
    }

    public function userFlags(int $id): array
    {
        $this->user($id);

        return array_values(array_intersect($this->activeFlags, $this->flagsByUser[$id] ?? []));
    }

    public function workspaceFlags(int $id): array
    {
        $this->assertWorkspace($id);
        $flags = [];
        foreach ($this->plan->owners[$id] as $owner) {
            $flags = [...$flags, ...$this->userFlags($owner['user_id'])];
        }

        return array_values(array_intersect($this->activeFlags, $flags));
    }

    public function activeFlags(): array
    {
        $this->assertReady();

        return $this->activeFlags;
    }

    public function assertQuotaWorkspaces(int $primaryId, array $workspaceIds): void
    {
        $this->assertReady();
        if (! $this->plan->readSet->profile->includesQuotaWorkspaces()
            || ! in_array($primaryId, $this->plan->readSet->workspaceIds, true)) {
            throw new EntitlementException(EntitlementFailure::UndeclaredRead);
        }
        foreach ($workspaceIds as $id) {
            $this->assertWorkspace($id);
        }
    }

    public function close(): void
    {
        $this->open = false;
        $this->models = $this->memo = $this->flagsByUser = $this->activeFlags = $this->evaluating = $this->subscriptionIds = [];
    }

    private function memoize(string $key, Closure $native): mixed
    {
        $this->assertTime();
        if (isset($this->evaluating[$key])) {
            throw new EntitlementException(EntitlementFailure::UndeclaredRead);
        }
        if (! array_key_exists($key, $this->memo)) {
            $this->evaluating[$key] = true;
            try {
                $this->memo[$key] = $native();
            } finally {
                unset($this->evaluating[$key]);
            }
        }

        return $this->memo[$key];
    }

    private function assertWorkspace(int $id): void
    {
        $this->assertReady();
        if (! array_key_exists($id, $this->plan->workspaceRevisions)) {
            throw new EntitlementException(EntitlementFailure::UndeclaredRead);
        }
    }

    private function assertReady(): void
    {
        $this->assertOpen();
        if (! $this->complete || $this->snapshot === null) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
    }

    private function assertTime(): void
    {
        if ($this->validUntil !== null
            && CarbonImmutable::createFromFormat('!Y-m-d\TH:i:s.u\Z', $this->validUntil, 'UTC')->lte(now())) {
            throw new EntitlementException(EntitlementFailure::Expired);
        }
    }

    private function lockRows(Builder $query, array $columns, int &$remaining): array
    {
        $rows = $query->orderBy('id')->limit($remaining + 1)->lockForUpdate()->get($columns);
        if ($rows->count() > $remaining) {
            throw new EntitlementException(EntitlementFailure::LimitExceeded);
        }
        $remaining -= $rows->count();

        return $rows->all();
    }

    private function capture(): EntitlementWitness
    {
        $users = $this->connection->table('users')->whereIn('id', $this->plan->dependentUserIds)
            ->orderBy('id')->pluck('entitlement_revision', 'id')->all();
        if (array_keys($users) !== $this->plan->dependentUserIds) {
            throw new EntitlementException(EntitlementFailure::HistoryChanged);
        }
        $workspaces = $this->connection->table('workspaces')->whereIn('id', array_keys($this->plan->workspaceRevisions))
            ->orderBy('id')->pluck('entitlement_revision', 'id')->all();
        if (array_keys($workspaces) !== array_keys($this->plan->workspaceRevisions)) {
            throw new EntitlementException(EntitlementFailure::HistoryChanged);
        }
        $memberships = $this->connection->table('user_workspace')->whereIn('workspace_id', array_keys($workspaces))
            ->where('role', User::ROLE_ADMIN)->orderBy('workspace_id')->orderBy('user_id')->orderBy('id')
            ->limit($this->limits->get('max_membership_edges') + 1)
            ->get(['id', 'workspace_id', 'user_id', 'authorization_revision']);
        if ($memberships->count() > $this->limits->get('max_membership_edges')) {
            throw new EntitlementException(EntitlementFailure::LimitExceeded);
        }
        $owners = array_fill_keys(array_keys($workspaces), []);
        $ownerPlan = array_fill_keys(array_keys($workspaces), []);
        foreach ($memberships as $member) {
            $row = [
                'user_id' => $member->user_id, 'membership_id' => $member->id,
                'authorization_revision' => $member->authorization_revision,
            ];
            $owners[$member->workspace_id][] = (object) $row;
            $ownerPlan[$member->workspace_id][$member->user_id] = $row;
        }
        if ($ownerPlan !== $this->plan->owners) {
            throw new EntitlementException(EntitlementFailure::HistoryChanged);
        }
        $workspaceValues = [];
        foreach ($workspaces as $id => $revision) {
            if (! AuthorizationRevision::valid($revision)) {
                throw new EntitlementException(EntitlementFailure::Unavailable);
            }
            $workspaceValues[] = (object) ['id' => $id, 'entitlement_revision' => $revision, 'owners' => $owners[$id]];
        }
        $userValues = [];
        foreach ($users as $id => $revision) {
            if (! AuthorizationRevision::valid($revision)) {
                throw new EntitlementException(EntitlementFailure::Unavailable);
            }
            $userValues[] = (object) ['user_id' => $id, 'entitlement_revision' => $revision];
        }

        return EntitlementWitness::fromValue((object) [
            'format_version' => 1, 'profile' => $this->plan->readSet->profile->value,
            'profile_version' => EntitlementProfile::VERSION,
            'writer_generation' => EntitlementProfile::WRITER_GENERATION,
            'operator_revision' => $this->state->operator_revision,
            'global_flag_revision' => $this->state->global_flag_revision,
            'workspaces' => $workspaceValues, 'owners' => $userValues, 'valid_until' => $this->validUntil,
        ]);
    }
}
