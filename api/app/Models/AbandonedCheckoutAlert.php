<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One checkout attempt `formy:abandoned-checkout-alerts` has decided on.
 *
 * Internal bookkeeping for the founder's alert; nothing here is ever sent to
 * the customer. See the migration for why every decision is recorded.
 */
class AbandonedCheckoutAlert extends Model
{
    public const OUTCOME_ALERTED = 'alerted';

    /** Paid, or started a subscription, before the alert was due. */
    public const OUTCOME_PAID = 'paid';

    /** The account was already reported within the last 24 hours. */
    public const OUTCOME_THROTTLED = 'throttled';

    /** Its Paddle transaction was already reported from another attempt. */
    public const OUTCOME_DUPLICATE = 'duplicate';

    /** The alert email could not be sent. Not retried; the digest still lists them. */
    public const OUTCOME_FAILED = 'failed';

    protected $fillable = [
        'user_id',
        'attempt_id',
        'transaction_id',
        'outcome',
        'opened_at',
        'alerted_at',
    ];

    protected function casts(): array
    {
        return [
            'opened_at' => 'datetime',
            'alerted_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
