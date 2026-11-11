<?php

namespace App\Models\Mcp;

use Laravel\Passport\AuthCode;

class McpAuthCode extends AuthCode
{
    protected $table = 'mcp_oauth_auth_codes';
}
