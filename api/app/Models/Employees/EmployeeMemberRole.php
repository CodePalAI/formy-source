<?php

namespace App\Models\Employees;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A member's product role in a workspace's employee onboarding. Without a row
 * the role follows the workspace role (see EmployeesAccess::roleFor).
 */
class EmployeeMemberRole extends Model
{
    public const MANAGER = 'manager';     // מנהל/ת קליטה
    public const COORDINATOR = 'coordinator'; // רכז/ת קליטה
    public const REVIEWER = 'reviewer';   // בודק/ת
    public const VIEWER = 'viewer';       // צפייה

    public const ROLES = [self::MANAGER, self::COORDINATOR, self::REVIEWER, self::VIEWER];

    protected $table = 'employee_member_roles';

    protected $guarded = ['id'];

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
