<?php

namespace App\Models\Mcp;

use Illuminate\Database\Eloquent\Model;

final class McpOAuthPolicyState extends Model
{
    protected $table = 'mcp_oauth_policy_state';

    public $incrementing = false;

    protected $keyType = 'string';

    protected $guarded = ['*'];

    protected $casts = [
        'policy_version' => 'integer',
        'revision' => 'integer',
        'profile_fingerprints' => 'array',
    ];
}
