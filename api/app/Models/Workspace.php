<?php

namespace App\Models;

use App\Jobs\Employees\DeleteEmployeeWorkspaceFiles;
use App\Jobs\Morning\DisconnectMorningPartnerUserJob;
use App\Models\Employees\EmployeeContractType;
use App\Models\Employees\EmployeeFile;
use App\Models\Employees\EmployeeSettings;
use App\Models\Forms\Form;
use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningDocumentIssuance;
use App\Models\Traits\CachableAttributes;
use App\Models\Traits\CachesAttributes;
use App\Service\BillingHelper;
use App\Service\Morning\MorningTelemetry;
use App\Service\Plans\PlanPolicy;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use RuntimeException;

class Workspace extends Model implements CachableAttributes
{
    use CachesAttributes;
    use HasFactory;

    public const MAX_FILE_SIZE_FREE = 5000000; // 5 MB

    public const MAX_FILE_SIZE_PRO = 50000000; // 50 MB

    public const MAX_DOMAIN_PRO = 1;

    protected $fillable = [
        'name',
        'icon',
        'user_id',
        'custom_domain',
        'settings',
    ];

    protected $hidden = ['entitlement_revision'];

    protected $dispatchesEvents = [
        'created' => \App\Events\Models\WorkspaceCreated::class,
    ];

    protected $appends = [
        'is_pro',
        'is_trialing',
        'is_enterprise',
        'plan_tier',
        'users_count',
        'is_yearly_plan',
        'max_storage_bytes',
    ];

    protected function casts(): array
    {
        return [
            'custom_domains' => 'array',
            'settings' => 'array',
            'storage_used_bytes' => 'integer',
            'entitlement_revision' => 'integer',
        ];
    }

    public function save(array $options = [])
    {
        if ($this->exists && $this->isDirty('entitlement_revision')) {
            throw new \LogicException('Entitlement revisions are managed by native entitlement mutations.');
        }
        $creating = ! $this->exists;
        if ($creating) {
            app(\App\Service\Plans\NativeEntitlementChanges::class)->assertCreating($this);
        }
        $saved = parent::save($options);
        if ($creating && $saved) {
            app(\App\Service\Plans\NativeEntitlementChanges::class)->created($this);
        }

        return $saved;
    }

    protected $cachableAttributes = [
        'is_pro',
        'is_trialing',
        'is_enterprise',
        'plan_tier',
        'is_risky',
        'is_yearly_plan',
        'submissions_count',
        'max_file_size',
        'custom_domain_count',
        'users_count',
        // Memo-only (TTL 0) but listed so `flush()` clears it alongside the
        // cache-backed entries; see `getSignedSubmissionsUsedAttribute()`.
        'signed_submissions_used',
        // Account feature flags inherited from the workspace's admin owners.
        // Listed so a generic `flush()` (subscription webhook, admin "clear
        // cache") also drops overrides rather than leaving one stale answer
        // behind after every other entitlement fact was refreshed.
        'feature_flags',
    ];

    public function getMaxFileSizeAttribute()
    {
        if (!pricing_enabled()) {
            return (int) (PlanPolicy::limit(PlanPolicy::TIER_ENTERPRISE, 'file_size_bytes') ?? self::MAX_FILE_SIZE_PRO);
        }

        return $this->remember('max_file_size', 15 * 60, function (): int {
            foreach ($this->owners as $owner) {
                if ($license = $owner->activeLicense()) {
                    return (int) $license->max_file_size;
                }
            }

            $limit = PlanPolicy::workspaceLimit($this, 'file_size_bytes');
            return (int) ($limit ?? self::MAX_FILE_SIZE_PRO);
        });
    }

    /**
     * Maximum number of forms a workspace can host. `null` means unlimited.
     * Resolved against `config/plans.php` via the workspace tier so Pro/
     * Enterprise upgrades take effect after the cached attribute expires
     * (cache is also cleared explicitly by subscription listeners).
     */
    public function getMaxFormsAttribute(): ?int
    {
        if (!pricing_enabled()) {
            return null;
        }
        $limit = PlanPolicy::workspaceLimit($this, 'forms');
        return $limit === null ? null : (int) $limit;
    }

    /**
     * Total file-storage allotment in bytes for the workspace's tier. `null`
     * means unlimited. Submission file uploads and signatures count toward
     * this allotment; standalone form assets (cover/logo) are not metered.
     */
    public function getMaxStorageBytesAttribute(): ?int
    {
        if (!pricing_enabled()) {
            return null;
        }
        $limit = PlanPolicy::workspaceLimit($this, 'workspace_storage_bytes');
        return $limit === null ? null : (int) $limit;
    }

    /**
     * Signed documents (submissions carrying a digital signature) permitted in
     * the *current* window. `null` means unlimited; unsigned submissions are
     * never metered.
     *
     * This is the period allowance, not the raw matrix number: the matrix
     * declares a monthly figure and an annual subscriber receives twelve
     * months of it pooled across the year. Free counts a calendar month.
     */
    public function getSignedSubmissionsLimitAttribute(): ?int
    {
        if (!pricing_enabled()) {
            return null;
        }
        return PlanPolicy::signedSubmissionsAllowance($this);
    }

    /**
     * The signed-submission counting window for this workspace's tier:
     * `period` (the subscription's own billing period, paid tiers), `month`
     * (calendar month, Free), or the legacy `year` / `total`.
     */
    public function getSignedSubmissionsWindowAttribute(): string
    {
        return PlanPolicy::signedSubmissionsWindow($this);
    }

    /**
     * Maximum number of fields a single form can declare. `null` means
     * unlimited. Free tier is capped to keep the editor experience usable
     * on the Free entry point.
     */
    public function getMaxFieldsPerFormAttribute(): ?int
    {
        if (!pricing_enabled()) {
            return null;
        }
        $limit = PlanPolicy::workspaceLimit($this, 'fields_per_form');
        return $limit === null ? null : (int) $limit;
    }

    public function getCustomDomainCountLimitAttribute()
    {
        if (!pricing_enabled()) {
            return null;
        }

        return $this->remember('custom_domain_count', 15 * 60, function (): ?int {
            foreach ($this->owners as $owner) {
                if ($license = $owner->activeLicense()) {
                    // In case of special License
                    return $license->custom_domain_limit_count;
                }
            }

            $limit = PlanPolicy::workspaceLimit($this, 'custom_domains');
            return $limit === null ? null : (int) $limit;
        });
    }

    public function getIsProAttribute()
    {
        if (!pricing_enabled()) {
            return true;    // If no paid plan so TRUE for ALL
        }

        return $this->remember('is_pro', 15 * 60, function (): bool {
            // Make sure at least one owner is pro
            $owners = $this->relationLoaded('users')
                ? $this->users->where('pivot.role', 'admin')
                : $this->owners()->get();

            foreach ($owners as $owner) {
                if ($owner->is_subscribed) {
                    return true;
                }
            }

            return false;
        });
    }

    public function getIsTrialingAttribute()
    {
        if (!pricing_enabled()) {
            return false;    // If no paid plan so FALSE for ALL
        }

        return $this->remember('is_trialing', 15 * 60, function (): bool {
            // Make sure at least one owner is trialing
            $owners = $this->relationLoaded('users')
                ? $this->users->where('pivot.role', 'admin')
                : $this->owners()->get();

            foreach ($owners as $owner) {
                if ($owner->onTrial()) {
                    return true;
                }
            }

            return false;
        });
    }

    public function getIsEnterpriseAttribute()
    {
        if (!pricing_enabled()) {
            return true;    // If no paid plan so TRUE for ALL
        }

        return $this->remember('is_enterprise', 15 * 60, function (): bool {
            // Make sure at least one owner has enterprise subscription
            $owners = $this->relationLoaded('users')
                ? $this->users->where('pivot.role', 'admin')
                : $this->owners()->get();

            foreach ($owners as $owner) {
                if ($owner->has_enterprise_subscription) {
                    return true;
                }
            }

            return false;
        });
    }

    /**
     * The workspace's effective plan tier (free / lite / basic / pro /
     * enterprise[Unlimited]) — the highest tier among its admin owners.
     * Cached 15 min; invalidated by subscription webhooks via flushCache().
     */
    public function getPlanTierAttribute(): string
    {
        if (!pricing_enabled()) {
            return PlanPolicy::TIER_ENTERPRISE;
        }

        return $this->remember('plan_tier', 15 * 60, function (): string {
            return PlanPolicy::resolveWorkspaceTier($this);
        });
    }

    /**
     * Tier-aware feature gate for the workspace. Replaces raw `is_pro`
     * feature checks so a paid tier only unlocks the features its plan
     * actually includes (see config/plans.php).
     */
    public function hasFeature(string $feature): bool
    {
        return PlanPolicy::workspaceHasFeature($this, $feature);
    }

    public function getIsRiskyAttribute()
    {
        return $this->remember('is_risky', 15 * 60, function (): bool {
            foreach ($this->owners as $owner) {
                if (!$owner->is_risky) {
                    return false;
                }
            }

            return true;
        });
    }

    public function getIsYearlyPlanAttribute()
    {
        if (!pricing_enabled()) {
            return false;
        }

        return $this->remember('is_yearly_plan', 15 * 60, function (): bool {
            $owners = $this->relationLoaded('users')
                ? $this->users->where('pivot.role', 'admin')
                : $this->owners()->get();

            foreach ($owners as $owner) {
                if ($owner->is_subscribed) {
                    $subscription = $owner->activeDefaultSubscription();
                    if ($subscription && BillingHelper::getSubscriptionInterval($subscription) === 'yearly') {
                        return true;
                    }
                }
            }

            return false;
        });
    }

    public function getSubmissionsCountAttribute()
    {
        return $this->remember('submissions_count', 15 * 60, function (): int {
            $total = 0;
            // Use loaded relationship if available to avoid queries
            $forms = $this->relationLoaded('forms')
                ? $this->forms
                : $this->forms()->get();

            foreach ($forms as $form) {
                $total += $form->submissions_count;
            }

            return $total;
        });
    }

    /**
     * Signed-submission usage for display purposes, memoised for the lifetime
     * of this model instance (TTL 0 = in-request only, never the cache store).
     *
     * Quota *enforcement* must stay exact, so `assertCanSubmitSigned()` keeps
     * calling `PlanPolicy::signedSubmissionsUsed()` directly. This accessor
     * exists for serialisation: `/open/forms` builds one `WorkspaceResource`
     * per form off the same shared Workspace instance, so without a memo the
     * usage counter is recomputed once per form.
     */
    public function getSignedSubmissionsUsedAttribute(): int
    {
        return $this->remember('signed_submissions_used', 0, fn (): int => PlanPolicy::signedSubmissionsUsed($this));
    }

    public function getUsersCountAttribute()
    {
        // Membership changes do not update the workspace's cache-key timestamp.
        return $this->remember('users_count', 0, function (): int {
            // Use loaded relationship if available to avoid queries
            if ($this->relationLoaded('users')) {
                return $this->users->count();
            }
            return $this->users()->count();
        });
    }

    /**
     * Relationships
     */
    public function users(): BelongsToMany
    {
        return $this->belongsToMany(User::class)->withPivot('role');
    }

    public function invites()
    {
        return $this->hasMany(UserInvite::class);
    }

    public function owners(): BelongsToMany
    {
        return $this->users()->wherePivot('role', 'admin');
    }

    public function billingOwners(): Collection
    {
        return $this->owners->filter(fn ($owner) => $owner->is_subscribed);
    }

    public function forms()
    {
        return $this->hasMany(Form::class);
    }

    /** Request-scoped memo key for {@see self::hasMorningConnections()}. */
    private const MORNING_PRESENCE_MEMO = 'morning.workspace_connection_presence';

    public function morningConnections()
    {
        return $this->hasMany(\App\Models\Morning\MorningConnection::class);
    }

    /**
     * Does this workspace still hold Morning credentials that can be revoked?
     *
     * Drives whether the workspace settings tab is offered. It deliberately
     * ignores `config('morning.enabled')` and the plan feature: the kill switch
     * is an incident lever and a lapsed plan is a billing event, but neither
     * changes the fact that a customer's real Morning API key is sitting
     * encrypted in Formy's database. `MorningConnectionController::destroy` is
     * the only writer of `revoked` anywhere, and the tab is the only route to
     * it, so hiding the tab would strand the credentials.
     *
     * Revoked rows are soft-deleted, so once every key is retired the flag goes
     * back to false and the tab disappears on its own.
     *
     * Memoized in the container rather than on the instance: `FormResource`
     * embeds a `WorkspaceResource` per form, and each of those carries its own
     * Workspace instance, so instance memoization would still leave an N+1 on
     * the forms list. One *scoped* binding holds the whole memo — scoped so a
     * long-lived `queue:work` worker cannot serve a stale answer, since
     * `QueueServiceProvider` forgets scoped instances between jobs; and one
     * rather than one-per-id because `forgetScopedInstances()` clears resolved
     * instances but not registrations, so a binding per workspace would grow
     * without bound in any process that outlives a request.
     */
    public function hasMorningConnections(): bool
    {
        app()->scopedIf(self::MORNING_PRESENCE_MEMO, fn () => new \ArrayObject());
        $memo = app()->make(self::MORNING_PRESENCE_MEMO);

        // Deploy ordering: this is read on the workspace hot path, which new
        // code can serve before the Morning migrations have run. The answer is
        // install-wide, so it is memoized once and not once per workspace.
        if (!$memo->offsetExists('__table')) {
            $memo['__table'] = Schema::hasTable('morning_connections');
        }

        if (!$memo['__table']) {
            return false;
        }

        $key = (string) $this->id;

        if (!$memo->offsetExists($key)) {
            $memo[$key] = $this->morningConnections()
                ->where('status', '!=', \App\Models\Morning\MorningConnection::STATUS_REVOKED)
                ->exists();
        }

        return $memo[$key];
    }

    /** Request-scoped memo key for {@see self::hasPaymentConnections()}. */
    private const PAYMENTS_PRESENCE_MEMO = 'payments.workspace_connection_presence';

    public function paymentConnections()
    {
        return $this->hasMany(\App\Models\Payments\PaymentConnection::class);
    }

    /**
     * Does this workspace hold a payment connection (a Cardcom terminal) that
     * is not disconnected? Keeps the settings tab reachable whatever the kill
     * switch or plan says, so stored credentials can always be removed.
     * Memoized like {@see self::hasMorningConnections()}, for the same reasons.
     */
    public function hasPaymentConnections(): bool
    {
        app()->scopedIf(self::PAYMENTS_PRESENCE_MEMO, fn () => new \ArrayObject());
        $memo = app()->make(self::PAYMENTS_PRESENCE_MEMO);
        if (!$memo->offsetExists('__table')) {
            $memo['__table'] = Schema::hasTable('payment_connections');
        }
        if (!$memo['__table']) {
            return false;
        }
        $key = (string) $this->id;
        if (!$memo->offsetExists($key)) {
            $memo[$key] = $this->paymentConnections()
                ->where('status', '!=', \App\Models\Payments\PaymentConnection::STATUS_REVOKED)
                ->exists();
        }

        return $memo[$key];
    }

    /** Request-scoped memo key for {@see self::hasCashCowStores()}. */
    private const CASHCOW_PRESENCE_MEMO = 'cashcow.workspace_store_presence';

    public function cashcowStores()
    {
        return $this->hasMany(\App\Models\CashCow\CashCowStore::class);
    }

    /**
     * Is any CashCow store linked to this workspace?
     *
     * Shows the workspace settings tab whatever the kill switch says, for the
     * same reason {@see self::hasMorningConnections()} does: the tab is where a
     * workspace disconnects a store. Memoized the same way, table check
     * included, because this is read on the workspace hot path and new code can
     * be served before its migration runs.
     */
    public function hasCashCowStores(): bool
    {
        app()->scopedIf(self::CASHCOW_PRESENCE_MEMO, fn () => new \ArrayObject());
        $memo = app()->make(self::CASHCOW_PRESENCE_MEMO);
        if (!$memo->offsetExists('__table')) {
            $memo['__table'] = Schema::hasTable('cashcow_stores');
        }
        if (!$memo['__table']) {
            return false;
        }
        $key = (string) $this->id;
        if (!$memo->offsetExists($key)) {
            $memo[$key] = \App\Models\CashCow\CashCowStore::query()->linkedTo((int) $this->id)->exists();
        }

        return $memo[$key];
    }

    public function folders()
    {
        return $this->hasMany(\App\Models\Folder::class)->orderBy('position')->orderBy('id');
    }

    /**
     * Check if the given OAuthProvider ID belongs to any user in this workspace.
     *
     * @param int $providerId
     * @return bool
     */
    public function hasProvider(int $providerId): bool
    {
        // Check if there's an intersection between workspace users and the provider owner
        return $this->users()->whereHas('oauthProviders', function ($query) use ($providerId) {
            $query->where('id', $providerId);
        })->exists();
    }

    public function isAdminUser(?User $user)
    {
        if (!$user) {
            return false;
        }

        // Use loaded relationship if available to avoid queries
        if ($this->relationLoaded('users')) {
            $pivot = $this->users->where('id', $user->id)->first()?->pivot;
            if ($pivot && isset($pivot->role)) {
                return $pivot->role === User::ROLE_ADMIN;
            }
        }

        return $this->users()
            ->wherePivot('user_id', $user->id)
            ->wherePivot('role', User::ROLE_ADMIN)
            ->exists();
    }

    public function isReadonlyUser(?User $user)
    {
        if (!$user) {
            return false;
        }

        // Use loaded relationship if available to avoid queries
        if ($this->relationLoaded('users')) {
            $pivot = $this->users->where('id', $user->id)->first()?->pivot;
            if ($pivot && isset($pivot->role)) {
                return $pivot->role === User::ROLE_READONLY;
            }
        }

        return $this->users()
            ->wherePivot('user_id', $user->id)
            ->wherePivot('role', User::ROLE_READONLY)
            ->exists();
    }

    /**
     * How many admins the workspace currently has, read from the database
     * rather than a loaded relation so it stays correct straight after a
     * detach or a role change.
     */
    public function adminCount(): int
    {
        return $this->users()->wherePivot('role', User::ROLE_ADMIN)->count();
    }

    /**
     * A populated workspace must always keep at least one admin. Deleting a
     * workspace requires that role, and so does every Morning guard, so a
     * workspace with no admin is undeletable *and* unmanageable — nobody can
     * rotate credentials, retry an issuance or switch the integration off,
     * and the ledger sits there permanently out of reach.
     */
    public function isLastAdmin(?User $user): bool
    {
        if (!$user) {
            return false;
        }

        return $this->adminCount() === 1
            && $this->users()
                ->wherePivot('user_id', $user->id)
                ->wherePivot('role', User::ROLE_ADMIN)
                ->exists();
    }

    /**
     * Hand the keys to a remaining member when the last admin has gone by a
     * route that cannot be refused — deleting their account. Prefers the
     * longest-standing member who is not readonly, so promotion only reaches
     * a readonly member when there is nobody else at all.
     *
     * @return User|null the promoted member, or null if none was needed
     */
    public function ensureHasAdmin(): ?User
    {
        if ($this->adminCount() > 0) {
            return null;
        }

        $successor = $this->users()
            ->orderByRaw('case when user_workspace.role = ? then 1 else 0 end', [User::ROLE_READONLY])
            ->orderBy('user_workspace.created_at')
            ->orderBy('user_workspace.id')
            ->first();

        if (!$successor) {
            return null;
        }

        $previousRole = $successor->pivot->role ?? null;
        app(\App\Service\WorkspaceMemberships::class)->locked($successor, $this, function (User $member, Workspace $workspace): void {
            if ($workspace->adminCount() === 0) {
                app(\App\Service\WorkspaceMemberships::class)->changeRoleLocked($member, $workspace, User::ROLE_ADMIN);
            }
        });
        $this->unsetRelation('users');
        $this->flush();

        Log::warning('Promoted a workspace member to admin to keep the workspace reachable', [
            'workspace_id' => $this->id,
            'user_id' => $successor->id,
            'previous_role' => $previousRole,
        ]);

        return $successor;
    }

    /**
     * Morning integrations in this workspace that can still write a document.
     *
     * Trashed forms are excluded by the `Form` soft-delete scope, which is
     * correct: a trashed form is not reachable publicly, so it takes no
     * submissions and issues nothing.
     */
    public function activeMorningIntegrations()
    {
        return \App\Models\Integration\FormIntegration::query()
            ->where('integration_id', \App\Service\Morning\MorningAvailability::INTEGRATION_ID)
            ->where('status', \App\Models\Integration\FormIntegration::STATUS_ACTIVE)
            ->whereHas('form', fn ($query) => $query->where('workspace_id', $this->id));
    }

    public function delete()
    {
        if (!$this->exists) {
            return parent::delete();
        }

        $limit = app(\App\Service\Plans\EntitlementLimits::class)->get('max_user_roots');
        $members = $this->users()->orderBy('users.id')->limit($limit + 1)->pluck('users.id')->all();
        try {
            return app(\App\Service\Plans\NativeEntitlementChanges::class)->run($members, [$this->id], function () use ($members, $limit) {
                if ($this->users()->orderBy('users.id')->limit($limit + 1)->pluck('users.id')->all() !== $members) {
                    throw new \App\Service\Plans\EntitlementException(\App\Service\Plans\EntitlementFailure::PrefixChanged);
                }
                $result = parent::delete();
                if ($result === false) {
                    throw new \App\Service\Plans\NativeEntitlementWriteCancelled();
                }

                return $result;
            });
        } catch (\App\Service\Plans\NativeEntitlementWriteCancelled) {
            return false;
        }
    }

    protected function performDeleteOnModel()
    {
        // There is no form cascade. Model deletion also cleans responses and
        // stages retryable file cleanup, including forms already in the trash.
        return $this->getConnection()->transaction(function () {
            \App\Models\Evidence\EvidenceRequest::query()
                ->where('workspace_id', $this->id)
                ->lazyById(100)
                ->each(function ($request): void {
                    app(\App\Services\Evidence\Retention\EvidenceDeletion::class)->revoke(
                        $request,
                        \App\Services\Evidence\Support\EvidenceActor::currentOwnerOr('workspace-deletion'),
                        'workspace_deletion'
                    );
                });

            foreach ($this->forms()->withTrashed()->lazyById(100) as $form) {
                if (!$form->forceDelete()) {
                    throw new RuntimeException("Unable to delete form {$form->id}.");
                }
            }

            return parent::performDeleteOnModel();
        });
    }

    /**
     * The Morning users this workspace was connected to by approval, captured
     * before the delete cascades their connections away.
     *
     * @var list<array{environment: string, email: string, morning_user_id: string|null}>
     */
    private array $morningPartnerUsersToRelease = [];

    private bool $hadEmployeeFiles = false;

    public static function booted(): void
    {
        // Employee onboarding rows cascade with the workspace; the stored
        // identity documents must not outlive them.
        static::deleting(function (Workspace $workspace): void {
            $workspace->hadEmployeeFiles = EmployeeSettings::query()->where('workspace_id', $workspace->id)->exists()
                || EmployeeFile::query()->where('workspace_id', $workspace->id)->exists()
                || EmployeeContractType::query()->where('workspace_id', $workspace->id)->exists();
        });

        static::deleted(function (Workspace $workspace): void {
            if ($workspace->hadEmployeeFiles) {
                DeleteEmployeeWorkspaceFiles::dispatch((int) $workspace->id)->afterCommit();
            }
        });

        // Deleting a workspace takes its Morning connections with it, but not
        // the keys Morning issued for them. Each Morning user is released at
        // Morning afterwards, unless another workspace still uses it (the job
        // checks once these rows are gone).
        static::deleting(function (Workspace $workspace): void {
            $workspace->morningPartnerUsersToRelease = MorningConnection::query()
                ->where('workspace_id', $workspace->id)
                ->where('auth_mode', MorningConnection::AUTH_MODE_PARTNER)
                ->where('status', '!=', MorningConnection::STATUS_REVOKED)
                ->whereNotNull('morning_email')
                ->get(['environment', 'morning_email', 'morning_user_id'])
                ->unique(fn (MorningConnection $connection) => $connection->environment . '|' . $connection->morning_email)
                ->map(fn (MorningConnection $connection) => [
                    'environment' => (string) $connection->environment,
                    'email' => (string) $connection->morning_email,
                    'morning_user_id' => $connection->morning_user_id,
                ])
                ->values()
                ->all();
        });

        static::deleted(function (Workspace $workspace): void {
            foreach ($workspace->morningPartnerUsersToRelease as $user) {
                DisconnectMorningPartnerUserJob::dispatch(
                    $user['environment'],
                    $user['email'],
                    $user['morning_user_id'],
                )->afterCommit();
            }

            $workspace->morningPartnerUsersToRelease = [];
        });

        static::deleting(function (Workspace $workspace): void {
            // Deleting a workspace is a hard delete and
            // `morning_document_issuances.workspace_id` cascades, so this is
            // the only action in the whole feature that *destroys* the record
            // that irreversible tax documents were issued rather than hiding
            // it. That is the right call for a customer erasing their account,
            // but it must never happen without a trace: the count is written
            // to the log at error level before the rows go.
            $ledgerRows = MorningDocumentIssuance::query()
                ->where('workspace_id', $workspace->id)
                ->count();

            if ($ledgerRows === 0) {
                return;
            }

            app(MorningTelemetry::class)->record(MorningTelemetry::LEDGER_PURGED, [
                'workspace_id' => $workspace->id,
                'issuances_destroyed' => $ledgerRows,
            ]);
        });
    }
}
