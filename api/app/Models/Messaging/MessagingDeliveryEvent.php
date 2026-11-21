<?php

namespace App\Models\Messaging;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class MessagingDeliveryEvent extends Model
{
    public const META_STATUSES = ['sent', 'delivered', 'read', 'failed'];

    protected $fillable = [
        'event_key', 'delivery_id', 'provider', 'waba_id', 'sender_phone_number_id',
        'provider_message_id', 'recipient_hash', 'correlation_uuid', 'status',
        'occurred_at', 'error_code', 'processed_at',
    ];

    protected function casts(): array
    {
        return [
            'occurred_at' => 'immutable_datetime',
            'processed_at' => 'immutable_datetime',
        ];
    }

    public function delivery(): BelongsTo
    {
        return $this->belongsTo(MessagingDelivery::class, 'delivery_id');
    }
}
