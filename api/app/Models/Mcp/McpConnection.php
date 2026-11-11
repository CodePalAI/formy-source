<?php

namespace App\Models\Mcp;

use App\Models\User;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class McpConnection extends Model
{
    use HasUuids;

    protected $guarded = ['id'];

    protected $casts = [
        'consent_version' => 'integer',
        'revoked_at' => 'immutable_datetime',
        'last_used_at' => 'immutable_datetime',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(McpOAuthClient::class, 'client_id');
    }

    public function consents(): HasMany
    {
        return $this->hasMany(McpConsent::class, 'connection_id');
    }

    public function principals(): HasMany
    {
        return $this->hasMany(McpOAuthPrincipal::class, 'connection_id');
    }
}
