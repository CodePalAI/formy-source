<?php

namespace App\Models\Mcp;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Laravel\Passport\RefreshToken;

class McpRefreshToken extends RefreshToken
{
    protected $table = 'mcp_oauth_refresh_tokens';

    protected $casts = [
        'revoked' => 'boolean',
        'consumed_at' => 'immutable_datetime',
        'expires_at' => 'immutable_datetime',
    ];

    public function family(): BelongsTo
    {
        return $this->belongsTo(McpRefreshFamily::class, 'family_id');
    }
}
