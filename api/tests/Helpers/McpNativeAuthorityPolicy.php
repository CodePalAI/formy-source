<?php

namespace Tests\Helpers;

use App\Models\Forms\Form;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpEntitlementPolicy;
use App\Service\Mcp\Auth\McpExecutionPolicy;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Auth\McpRetainedReadPolicy;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use stdClass;

/** Tests core composition against actual native facts; never a production registrar. */
final readonly class McpNativeAuthorityPolicy implements McpEntitlementPolicy, McpExecutionPolicy, McpRetainedReadPolicy
{
    public function __construct(private McpNativeAuthority $probe)
    {
    }

    public function entitlementReadSet(OperationContract $operation, array $arguments, ?SemanticProposal $proposal, McpAuthorityPhase $phase, ?stdClass $committedResult = null): EntitlementReadSet
    {
        return McpNativeAuthority::readSet($arguments['form_id']);
    }

    public function authorize(McpPolicyContext $context, OperationContract $operation, array $arguments): McpOperationAuthorization
    {
        $this->probe->called('authorize');
        $form = $this->current($context, $arguments['form_id']);
        if (config('mcp_test.reject_edited_authorization') && $form->definition_revision > 1) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        Gate::forUser($context->actor())->authorize('update', $form);

        return new McpOperationAuthorization(
            [McpAuthorizationTarget::form($form, config('mcp_test.original_fields', []))],
            usesSensitiveData: config('mcp_test.original_sensitive', false),
            additionalGrants: config('mcp_test.original_extra_grant') ? [Grant::SensitiveDataRead] : [],
        );
    }

    public function lockAuthorization(McpPolicyContext $context, OperationContract $operation, array $arguments): void
    {
        $this->probe->called('lock_authorization');
        $this->current($context, $arguments['form_id']);
        DB::table('mcp_test_targets')->where('form_id', $arguments['form_id'])->lockForUpdate()->firstOrFail();
    }

    public function lockRetainedAuthorization(McpCredentialContext $context, OperationContract $operation, SemanticProposal $proposal, stdClass $committedResult, McpOperationAuthorization $originalRequirements): void
    {
        $this->probe->called('lock_retained');
        $this->probe->requirements[] = $originalRequirements;
        $this->current($context, $proposal->targets[0]->id);
        if (count($originalRequirements->targets) !== 1 || $originalRequirements->targets[0]->formId !== $proposal->targets[0]->id
            || $originalRequirements->targets[0]->workspaceId !== $proposal->targets[0]->workspace_id) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        DB::table('mcp_test_targets')->where('form_id', $proposal->targets[0]->id)->lockForUpdate()->firstOrFail();
    }

    public function authorizeRetained(McpCredentialContext $context, OperationContract $operation, array $arguments, SemanticProposal $proposal, stdClass $committedResult, McpOperationAuthorization $originalRequirements): McpOperationAuthorization
    {
        $this->probe->called('authorize_retained');
        $form = $this->current($context, $arguments['form_id']);
        Gate::forUser($context->actor())->authorize('view', $form);

        return new McpOperationAuthorization(
            [McpAuthorizationTarget::form($form, config('mcp_test.current_fields', []))],
            usesSensitiveData: config('mcp_test.current_sensitive', false),
            additionalGrants: config('mcp_test.current_extra_grant') ? [Grant::SensitiveDataRead] : [],
        );
    }

    private function current(McpPolicyContext $context, int $formId): Form
    {
        $scope = app(NativeEntitlementRoots::class)->active(McpNativeAuthority::readSet($formId));
        $scope->assertUser($context->actor()->id);
        $form = Form::findOrFail($formId);
        $workspace = $scope->workspace($form->workspace_id);
        $this->probe->tiers[] = PlanPolicy::tierForWorkspace($workspace);
        if (config('mcp_test.require_analytics') && ! PlanPolicy::workspaceHasFeature($workspace, 'analytics')) {
            throw new OperationException(OperationFailure::Forbidden);
        }

        return $form;
    }
}
