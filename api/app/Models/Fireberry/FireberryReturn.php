<?php

namespace App\Models\Fireberry;

use App\Models\Forms\FillLink;
use App\Models\Partners\PartnerConnection;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * What came back from one fill link, on its way to a Fireberry card.
 *
 * `targets` holds, per record, each mapped value and the action taken for
 * it. Every step (fields, file, note) records its own outcome so a retry
 * never repeats one that already happened.
 *
 * @property int $id
 * @property string $fill_link_id
 * @property int $object_type
 * @property string $record_id
 * @property array $targets
 * @property string $status
 */
class FireberryReturn extends Model
{
    public const STATUS_PENDING = 'pending';
    public const STATUS_CLAIMED = 'claimed';
    public const STATUS_APPLIED = 'applied';
    public const STATUS_NEEDS_APPROVAL = 'needs_approval';
    public const STATUS_PARTIALLY_APPLIED = 'partially_applied';
    public const STATUS_FAILED = 'failed';
    /** A test send's answers: shown as what would land in the card, never written. */
    public const STATUS_PREVIEW = 'preview';

    public const MODE_IN_APP = 'in_app';
    public const MODE_BACKGROUND = 'background';

    protected $fillable = [
        'fill_link_id',
        'partner_connection_id',
        'object_type',
        'record_id',
        'targets',
        'status',
        'mode',
        'file_status',
        'fb_file_id',
        'note_status',
        'fb_note_id',
        'claim_token_hash',
        'claim_expires_at',
        'attempts',
        'last_error',
        'applied_at',
    ];

    protected $hidden = ['claim_token_hash'];

    protected $casts = [
        'object_type' => 'integer',
        'targets' => 'array',
        'attempts' => 'integer',
        'claim_expires_at' => 'datetime',
        'applied_at' => 'datetime',
    ];

    public function fillLink(): BelongsTo
    {
        return $this->belongsTo(FillLink::class);
    }

    public function connection(): BelongsTo
    {
        return $this->belongsTo(PartnerConnection::class, 'partner_connection_id');
    }

    /**
     * Returns a connection may see: its own, sent from the workspace it is
     * connected to now. A Fireberry organization reconnected to another
     * workspace never reaches the answers and documents of the previous one;
     * reconnected to the same workspace, it finds them again. A disconnected
     * connection sees none.
     */
    public function scopeVisibleTo(Builder $query, PartnerConnection $connection): Builder
    {
        return $query->where('partner_connection_id', $connection->id)
            ->whereIn('fill_link_id', FillLink::query()->select('id')
                ->where('workspace_id', $connection->workspace_id ?? 0));
    }

    /** Returns a person still has to look at, among those the connection may see. */
    public function scopeNeedingAttention(Builder $query, PartnerConnection $connection): Builder
    {
        return $query->visibleTo($connection)->whereIn('status', [
            self::STATUS_NEEDS_APPROVAL, self::STATUS_PARTIALLY_APPLIED, self::STATUS_FAILED, self::STATUS_PENDING,
        ]);
    }

    /**
     * Returns background write-back should pick up: waiting, partly written,
     * or claimed by someone whose claim ran out (a closed tab, a stopped
     * worker) before they wrote anything back.
     */
    public function scopeAwaitingWriteBack(Builder $query): Builder
    {
        return $query->where(function (Builder $query): void {
            $query->whereIn('status', [self::STATUS_PENDING, self::STATUS_PARTIALLY_APPLIED])
                ->orWhere(fn (Builder $claimed) => $claimed->where('status', self::STATUS_CLAIMED)
                    ->where(fn (Builder $expired) => $expired->whereNull('claim_expires_at')->orWhere('claim_expires_at', '<=', now())));
        });
    }

    /** Still waiting for something to be written or decided. */
    public function isOpen(): bool
    {
        return in_array($this->status, [
            self::STATUS_PENDING, self::STATUS_CLAIMED, self::STATUS_NEEDS_APPROVAL, self::STATUS_PARTIALLY_APPLIED,
        ], true);
    }

    public function claimIsLive(): bool
    {
        return $this->claim_expires_at !== null && $this->claim_expires_at->isFuture();
    }
}
