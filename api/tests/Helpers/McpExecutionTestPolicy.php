<?php

namespace Tests\Helpers;

use App\Models\Forms\Form;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpExecutionPolicy;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;

final readonly class McpExecutionTestPolicy implements McpExecutionPolicy
{
    public function __construct(private string $operation)
    {
    }

    public function authorize(McpPolicyContext $context, OperationContract $operation, array $arguments): McpOperationAuthorization
    {
        if ($operation->id !== $this->operation || ! is_int($arguments['form_id'] ?? null)) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $form = Form::findOrFail($arguments['form_id']);
        Gate::forUser($context->actor())->authorize('update', $form);
        $entitlement = DB::table('mcp_test_entitlements')->where('workspace_id', $form->workspace_id)->first();
        if ($entitlement === null || ! $entitlement->entitled) {
            throw new OperationException(OperationFailure::Revoked);
        }

        return new McpOperationAuthorization([McpAuthorizationTarget::form($form)]);
    }

    public function lockAuthorization(McpPolicyContext $context, OperationContract $operation, array $arguments): void
    {
        $form = Form::findOrFail($arguments['form_id']);
        if (! DB::table('mcp_test_entitlements')->where('workspace_id', $form->workspace_id)->lockForUpdate()->first()) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
    }
}
