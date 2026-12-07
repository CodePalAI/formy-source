<?php

namespace App\Models\Employees;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A hire's personal link: scoped to one case (or one item, for a fix
 * request), expiring, revocable. Only the sha256 of the token is stored.
 */
class EmployeePortalLink extends Model
{
    public const SCOPE_CASE = 'case';
    public const SCOPE_ITEM = 'item';

    protected $table = 'employee_portal_links';

    protected $guarded = ['id'];

    protected $hidden = ['token_hash'];

    protected $casts = [
        'expires_at' => 'datetime',
        'revoked_at' => 'datetime',
        'last_used_at' => 'datetime',
        'use_count' => 'integer',
    ];

    public static function hashToken(string $token): string
    {
        return hash('sha256', 'employee-portal:' . $token);
    }

    public function case(): BelongsTo
    {
        return $this->belongsTo(EmployeeCase::class, 'case_id');
    }

    public function item(): BelongsTo
    {
        return $this->belongsTo(EmployeeCaseItem::class, 'item_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function isUsable(): bool
    {
        return $this->revoked_at === null && $this->expires_at->isFuture();
    }
}
