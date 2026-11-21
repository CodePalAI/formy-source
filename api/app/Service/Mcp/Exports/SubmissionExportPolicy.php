<?php

namespace App\Service\Mcp\Exports;

use App\Service\Mcp\Auth\McpSourceReadExportPolicy;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;

final readonly class SubmissionExportPolicy implements McpSourceReadExportPolicy
{
    public function __construct(private ExportScope $scope)
    {
    }

    public function authorize(McpPolicyContext $context, OperationContract $operation, array $arguments): McpOperationAuthorization
    {
        if ($operation->id !== 'submissions.export' || $operation->version !== 1) {
            throw new OperationException(OperationFailure::NotConfigured);
        }

        return $this->scope->authorize($context, (object) $arguments);
    }

    public function lockAuthorization(McpPolicyContext $context, OperationContract $operation, array $arguments): void
    {
        // Completed exports have no extra plan fact; native memberships/MFA and roots are already locked.
        $this->authorize($context, $operation, $arguments);
    }
}
