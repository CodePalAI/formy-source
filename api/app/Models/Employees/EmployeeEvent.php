<?php

namespace App\Models\Employees;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * The activity log and audit trail of employee onboarding: who viewed,
 * downloaded, approved, returned, sent or changed what, and when. Meta holds
 * names, states, counts and channels; never document content or extracted values.
 */
class EmployeeEvent extends Model
{
    public const UPDATED_AT = null;

    public const ACTOR_USER = 'user';
    public const ACTOR_HIRE = 'hire';
    public const ACTOR_SYSTEM = 'system';

    protected $table = 'employee_events';

    protected $guarded = ['id'];

    protected $casts = [
        'meta' => 'array',
        'created_at' => 'datetime',
    ];

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function case(): BelongsTo
    {
        return $this->belongsTo(EmployeeCase::class, 'case_id');
    }

    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_user_id');
    }
}
