<?php

namespace App\Service\Mcp\Cancellation;

use App\Models\User;
use App\Service\Database\SchemaPresence;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Auth\McpOperationPolicy;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Control\McpCancellationOrigins;
use App\Service\Mcp\Exports\SubmissionExportAdapter;
use App\Service\Mcp\Exports\SubmissionExportPolicy;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Operations\OperationAdapter;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Runtime\McpOperationTool;
use App\Service\Mcp\Schemas\Cancellation\CancellationPreviewContract;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Schemas\ValueSchema;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementCapabilities;
use Illuminate\Support\Facades\DB;
use PDO;

final readonly class CancellationTool implements McpOperationTool
{
    public function __construct(
        private CancellationAdapter $domain,
        private CancellationPolicy $authorization,
        private CancellationPreviewContract $preview,
        private OperationAdapters $adapters,
        private McpOperationPolicies $policies,
        private ApprovalPreviewContracts $previews,
        private OperationSchemaRegistry $schemas,
    ) {
    }

    public function adapter(): OperationAdapter
    {
        return $this->domain;
    }

    public function policy(): McpOperationPolicy
    {
        return $this->authorization;
    }

    public function ready(): bool
    {
        $id = CancellationSchemas::OPERATION;
        if (! $this->adapters->has($id, 1) || $this->adapters->get($id, 1) !== $this->domain
            || ! $this->policies->has($id) || $this->policies->forOperation($id) !== $this->authorization
            || ! $this->previews->has($id, 1) || $this->previews->forOperation($id, 1) !== $this->preview
            || $this->schemas->get($id)->version !== 1 || ! app()->bound(McpPrivateExecution::class)) {
            return false;
        }
        $connection = DB::connection();
        if ($connection->getDriverName() !== 'pgsql' || $connection->getPdo()->getAttribute(PDO::ATTR_DRIVER_NAME) !== 'pgsql'
            || ! app(SchemaPresence::class)->hasColumn('mcp_operations', 'subject_operation_id', $connection->getName())) {
            return false;
        }
        if ($this->adapters->has('submissions.export', 1) && $this->policies->has('submissions.export')
            && $this->adapters->get('submissions.export', 1) instanceof SubmissionExportAdapter
            && $this->policies->forOperation('submissions.export') instanceof SubmissionExportPolicy) {
            return true;
        }

        return app()->bound(NativeEntitlementCapabilities::class)
            && app(NativeEntitlementCapabilities::class)->supports(EntitlementProfile::FormDefinition)
            && collect(CancellationSchemas::ORIGINS)->contains(fn (string $origin) =>
                $origin !== 'submissions.export' && $this->adapters->has($origin, 1) && $this->policies->has($origin)
                && McpCancellationOrigins::nativeCandidate($origin, $this->adapters->get($origin, 1), $this->policies->forOperation($origin)));
    }

    public function discoverable(McpCredentialContext $credential): bool
    {
        $required = [Grant::JobsRead->value, Grant::JobsCancel->value];
        if (array_diff($required, $credential->scopeCeiling()) !== []) {
            return false;
        }
        $snapshot = $credential->grants()->snapshot();
        foreach ($snapshot['selection']['workspaces'] as $index => $workspace) {
            $membership = $snapshot['memberships'][$index] ?? null;
            if (($membership['workspace_id'] ?? null) === $workspace['workspace_id']
                && in_array($membership['role'] ?? null, [User::ROLE_ADMIN, User::ROLE_USER], true)
                && array_diff($required, $workspace['grants']) === []) {
                return true;
            }
        }

        return false;
    }

    public function description(): string
    {
        return 'Request fresh Formy approval to stop an owned supported operation. Admission does not stop work. Approval can cancel a pending approval or unstarted effects; in-flight work may finish. No provider recall, rollback or uncertain retry. Requires operations.cancel, operations.read and the original and current source grants. Returns the control command receipt separately from an immutable target receipt recorded at commit.';
    }

    public function resultSchema(): ValueSchema
    {
        return CancellationSchemas::result();
    }
}
