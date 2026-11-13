<?php

namespace App\Service\Mcp\Auth;

use App\Models\Mcp\McpConnection;
use App\Models\Mcp\McpConsent;
use App\Models\Mcp\McpOAuthPrincipal;
use App\Models\User;

final readonly class McpPrincipalState
{
    public function __construct(
        public McpOAuthPrincipal $principal,
        public McpConnection $connection,
        public McpConsent $consent,
        public User $actor,
        public McpGrantSet $grants,
    ) {
    }
}
