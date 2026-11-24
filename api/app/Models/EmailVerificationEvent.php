<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class EmailVerificationEvent extends Model
{
    public const REQUESTED = 'requested';
    public const SENT = 'sent';
    public const SEND_FAILED = 'send_failed';
    public const PAGE_OPENED = 'page_opened';
    public const VERIFICATION_SUCCEEDED = 'verification_succeeded';
    public const VERIFICATION_FAILED = 'verification_failed';
    public const DELIVERED = 'delivered';
    public const BOUNCED = 'bounced';
    public const COMPLAINED = 'complained';
    public const DELIVERY_DELAYED = 'delivery_delayed';

    public $timestamps = false;

    protected $fillable = [
        'user_id',
        'attempt_id',
        'event_type',
        'source',
        'send_count',
        'provider',
        'provider_message_id',
        'dedupe_key',
        'metadata',
        'occurred_at',
    ];

    protected function casts(): array
    {
        return [
            'metadata' => 'array',
            'occurred_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
