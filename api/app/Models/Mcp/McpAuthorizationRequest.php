<?php

namespace App\Models\Mcp;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class McpAuthorizationRequest extends Model
{
    use HasUuids;

    protected $guarded = ['id'];

    protected $hidden = ['parameters', 'handoff_hash', 'browser_token_hash', 'decision_hash'];

    protected $casts = [
        'parameters' => 'encrypted:array',
        'consumed_at' => 'immutable_datetime',
        'expires_at' => 'immutable_datetime',
    ];
}
