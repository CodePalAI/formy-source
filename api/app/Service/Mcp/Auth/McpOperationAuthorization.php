<?php

namespace App\Service\Mcp\Auth;

use App\Service\Mcp\Contracts\Grant;

final readonly class McpOperationAuthorization
{
    /**
     * @param list<McpAuthorizationTarget> $targets All targets, including move destinations.
     * @param list<Grant> $additionalGrants Domain-derived composite subaction requirements.
     */
    public function __construct(
        public array $targets,
        public bool $usesSensitiveData = false,
        public bool $requiresApproval = false,
        public array $additionalGrants = [],
    ) {
    }
}
