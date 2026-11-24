<?php

namespace App\Models\Enterprise;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A workspace that belongs to an enterprise customer. Unlinking keeps the row
 * (with `unlinked_at`), so the history of who belonged when survives.
 */
class EnterpriseCustomerWorkspace extends Model
{
    public const SOURCE_ADMIN = 'admin';
    public const SOURCE_AUTO = 'auto';
    public const SOURCE_CLI = 'cli';

    protected $table = 'enterprise_customer_workspaces';

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return [
            'linked_at' => 'immutable_datetime',
            'unlinked_at' => 'immutable_datetime',
        ];
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(EnterpriseCustomer::class, 'enterprise_customer_id');
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class, 'workspace_id');
    }

    public function linkedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'linked_by_id');
    }

    public function unlinkedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'unlinked_by_id');
    }
}
