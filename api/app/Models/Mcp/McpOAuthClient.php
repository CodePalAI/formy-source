<?php

namespace App\Models\Mcp;

use Laravel\Passport\Client;

class McpOAuthClient extends Client
{
    protected $table = 'mcp_oauth_clients';

    protected function casts(): array
    {
        return ['secret_expires_at' => 'immutable_datetime'];
    }
}
