<?php

namespace App\Models\Enterprise;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * An organisation that buys Formy on a signed quote and an annual invoice.
 *
 * The customer, not a contract, owns the workspaces: a renewal is a new
 * contract for the same customer, and nothing has to be linked again.
 */
class EnterpriseCustomer extends Model
{
    public const STATUS_PROSPECT = 'prospect';
    public const STATUS_ACTIVE = 'active';
    public const STATUS_CHURNED = 'churned';

    public const STATUSES = [self::STATUS_PROSPECT, self::STATUS_ACTIVE, self::STATUS_CHURNED];

    protected $table = 'enterprise_customers';

    protected $guarded = ['id'];

    public function owner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'owner_user_id');
    }

    public function accountManager(): BelongsTo
    {
        return $this->belongsTo(User::class, 'account_manager_id');
    }

    public function contracts(): HasMany
    {
        return $this->hasMany(EnterpriseContract::class, 'enterprise_customer_id');
    }

    public function workspaceLinks(): HasMany
    {
        return $this->hasMany(EnterpriseCustomerWorkspace::class, 'enterprise_customer_id');
    }

    public function liveWorkspaceLinks(): HasMany
    {
        return $this->workspaceLinks()->whereNull('unlinked_at');
    }

    public function workspaces(): BelongsToMany
    {
        return $this->belongsToMany(Workspace::class, 'enterprise_customer_workspaces', 'enterprise_customer_id', 'workspace_id')
            ->wherePivotNull('unlinked_at')
            ->withPivot(['linked_at', 'source']);
    }

    public function customerUsers(): HasMany
    {
        return $this->hasMany(EnterpriseCustomerUser::class, 'enterprise_customer_id');
    }

    public function contacts(): HasMany
    {
        return $this->hasMany(EnterpriseContact::class, 'enterprise_customer_id');
    }

    public function documents(): HasMany
    {
        return $this->hasMany(EnterpriseContractDocument::class, 'enterprise_customer_id');
    }

    public function notes(): HasMany
    {
        return $this->hasMany(EnterpriseNote::class, 'enterprise_customer_id');
    }

    /** @return list<int> */
    public function liveWorkspaceIds(): array
    {
        return $this->liveWorkspaceLinks()->orderBy('workspace_id')->pluck('workspace_id')->map(fn ($id) => (int) $id)->all();
    }
}
