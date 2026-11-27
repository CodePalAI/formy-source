<?php

namespace App\Models\Mcp;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class McpRefreshFamily extends Model
{
    use HasUuids;

    protected $guarded = ['id'];

    protected $casts = [
        'authority_revision' => 'integer',
        'expires_at' => 'immutable_datetime',
        'last_used_at' => 'immutable_datetime',
        'revoked_at' => 'immutable_datetime',
    ];

    public function principal(): BelongsTo
    {
        return $this->belongsTo(McpOAuthPrincipal::class, 'principal_id');
    }
}
