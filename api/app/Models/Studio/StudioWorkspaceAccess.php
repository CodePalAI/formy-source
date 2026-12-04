<?php

namespace App\Models\Studio;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A workspace allowed to open the Document Studio. One row per workspace;
 * deleting the row withdraws access without touching any studio data.
 */
class StudioWorkspaceAccess extends Model
{
    protected $table = 'studio_workspace_access';

    protected $primaryKey = 'workspace_id';

    public $incrementing = false;

    public $timestamps = false;

    protected $guarded = [];

    protected $casts = [
        'enabled_at' => 'datetime',
    ];

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function enabledBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'enabled_by');
    }
}
