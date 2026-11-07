<?php

namespace App\Models\Messaging;

use Illuminate\Database\Eloquent\Model;

class MessagingConsent extends Model
{
    protected $fillable = [
        'workspace_id', 'channel', 'recipient_hash', 'source', 'granted_at', 'revoked_at',
    ];

    protected function casts(): array
    {
        return ['granted_at' => 'immutable_datetime', 'revoked_at' => 'immutable_datetime'];
    }
}
