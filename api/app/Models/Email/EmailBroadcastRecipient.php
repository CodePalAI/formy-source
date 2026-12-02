<?php

namespace App\Models\Email;

use App\Models\User;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One address on one broadcast.
 *
 * Skipped rows are kept rather than deleted, with the reason. "We sent to
 * 4,000 of 5,200" is only answerable if the other 1,200 are still there and
 * each says why.
 */
class EmailBroadcastRecipient extends Model
{
    use HasFactory;

    public const STATUS_PENDING = 'pending';

    /**
     * Taken by a worker, not yet resolved. Transient: a row that sits here
     * past the reclaim window is returned to `pending` rather than lost.
     */
    public const STATUS_CLAIMED = 'claimed';

    public const STATUS_SENT = 'sent';

    public const STATUS_SKIPPED = 'skipped';

    public const STATUS_FAILED = 'failed';

    /** Transport acceptance is unknown; never automatically retry this row. */
    public const STATUS_UNCERTAIN = 'uncertain';

    public const SKIP_SUPPRESSED = 'suppressed';

    public const SKIP_NO_TEMPLATE = 'no_template';

    public const SKIP_CANCELLED = 'cancelled';

    protected $fillable = [
        'email_broadcast_id',
        'user_id',
        'email',
        'name',
        'status',
        'email_message_id',
        'skip_reason',
        'error',
        'sent_at',
        'claimed_at',
    ];

    protected $casts = [
        'sent_at' => 'datetime',
        'claimed_at' => 'datetime',
    ];

    public function broadcast(): BelongsTo
    {
        return $this->belongsTo(EmailBroadcast::class, 'email_broadcast_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function message(): BelongsTo
    {
        return $this->belongsTo(EmailMessage::class, 'email_message_id');
    }
}
