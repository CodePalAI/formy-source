<?php

namespace App\Models\CashCow;

use App\Models\BulkSend;
use App\Models\BulkSendRecipient;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One order × one rule: whether the customer was sent the form, and if not, why.
 *
 * @property int $id
 * @property int $cashcow_order_id
 * @property int $cashcow_automation_id
 * @property string $status
 * @property string|null $reason
 * @property int|null $bulk_send_id
 * @property int|null $bulk_send_recipient_id
 * @property int $attempts
 * @property \Illuminate\Support\Carbon $scheduled_for
 * @property \Illuminate\Support\Carbon|null $sent_at
 */
class CashCowOrderDispatch extends Model
{
    public const STATUS_QUEUED = 'queued';

    public const STATUS_SENDING = 'sending';

    public const STATUS_SENT = 'sent';

    /** The customer already filled the form on the store's thank-you page. */
    public const STATUS_COMPLETED_ON_STORE = 'completed_on_store';

    public const STATUS_SKIPPED = 'skipped';

    public const STATUS_FAILED = 'failed';

    protected $table = 'cashcow_order_dispatches';

    protected $fillable = [
        'cashcow_order_id',
        'cashcow_automation_id',
        'status',
        'reason',
        'bulk_send_id',
        'bulk_send_recipient_id',
        'attempts',
        'last_error',
        'scheduled_for',
        'sent_at',
    ];

    protected $attributes = [
        'status' => self::STATUS_QUEUED,
        'attempts' => 0,
    ];

    protected function casts(): array
    {
        return [
            'attempts' => 'integer',
            'scheduled_for' => 'datetime',
            'sent_at' => 'datetime',
        ];
    }

    public function order(): BelongsTo
    {
        return $this->belongsTo(CashCowOrder::class, 'cashcow_order_id');
    }

    public function automation(): BelongsTo
    {
        return $this->belongsTo(CashCowAutomation::class, 'cashcow_automation_id');
    }

    public function bulkSend(): BelongsTo
    {
        return $this->belongsTo(BulkSend::class);
    }

    public function recipient(): BelongsTo
    {
        return $this->belongsTo(BulkSendRecipient::class, 'bulk_send_recipient_id');
    }
}
