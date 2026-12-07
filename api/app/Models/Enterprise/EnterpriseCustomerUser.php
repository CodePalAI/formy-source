<?php

namespace App\Models\Enterprise;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A person at the customer with a say over the contract rather than a single
 * workspace: a customer admin sees the usage of every workspace, by user, and
 * receives the alerts and the quarterly report. A viewer only reads.
 */
class EnterpriseCustomerUser extends Model
{
    public const ROLE_ADMIN = 'customer_admin';
    public const ROLE_VIEWER = 'viewer';

    public const ROLES = [self::ROLE_ADMIN, self::ROLE_VIEWER];

    protected $table = 'enterprise_customer_users';

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return [
            'receives_alerts' => 'boolean',
            'receives_reports' => 'boolean',
        ];
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(EnterpriseCustomer::class, 'enterprise_customer_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }
}
