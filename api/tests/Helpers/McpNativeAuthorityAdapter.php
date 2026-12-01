<?php

namespace Tests\Helpers;

use App\Models\Forms\Form;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Operations\DurableOperationAdapter;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\RetainedResultAdapter;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementWitness;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Support\Facades\DB;
use stdClass;

final readonly class McpNativeAuthorityAdapter implements DurableOperationAdapter, RetainedResultAdapter
{
    private McpOperationTestAdapter $base;

    public function __construct(private string $operation, private McpNativeAuthority $probe)
    {
        $this->base = new McpOperationTestAdapter($operation);
    }

    public function operationId(): string
    {
        return $this->operation;
    }

    public function version(): int
    {
        return 1;
    }

    public function validate(stdClass $arguments): stdClass
    {
        return $this->base->validate($arguments);
    }

    public function lockTargets(McpPolicyContext $context, stdClass $arguments, ?SemanticProposal $proposal): void
    {
        $this->probe->called('lock_targets');
        app(NativeEntitlementRoots::class)->active(McpNativeAuthority::readSet($arguments->form_id));
        $this->base->lockTargets($context, $arguments, $proposal);
    }

    public function prepare(McpCredentialContext $context, stdClass $arguments): SemanticProposal
    {
        $this->probe->called('prepare');

        return $this->capture($this->base->prepare($context, $arguments));
    }

    public function refresh(McpCredentialContext $context, SemanticProposal $proposal): SemanticProposal
    {
        $this->probe->called('refresh');
        $this->assertWitness($proposal);

        return $this->capture($this->base->refresh($context, $proposal));
    }

    public function preview(McpCredentialContext $context, SemanticProposal $proposal): stdClass
    {
        return $this->base->preview($context, $proposal);
    }

    public function commit(McpCredentialContext $context, SemanticProposal $proposal, string $operationId): stdClass
    {
        $this->probe->called('commit');
        $this->assertWitness($proposal);
        $result = $this->base->commit($context, $proposal, $operationId);
        $result->recorded_revision = Form::findOrFail($proposal->targets[0]->id)->definition_revision;

        return $result;
    }

    public function revalidateDispatch(McpPolicyContext $context, SemanticProposal $proposal, stdClass $committedResult): void
    {
        $this->probe->called('dispatch');
        $this->assertWitness($proposal);
        $this->base->revalidateDispatch($context, $this->copy($proposal, null), $committedResult);
    }

    public function lockResultTargets(McpCredentialContext $context, SemanticProposal $proposal, stdClass $committedResult): void
    {
        $this->probe->called('lock_result');
        $this->assertWitness($proposal);
        Form::whereKey($proposal->targets[0]->id)->where('workspace_id', $proposal->targets[0]->workspace_id)
            ->lockForUpdate()->firstOrFail();
        DB::table('mcp_test_commits')->where('operation_id', $committedResult->recorded_operation_id)->lockForUpdate()->firstOrFail();
    }

    public function revalidateResult(McpCredentialContext $context, SemanticProposal $proposal, stdClass $committedResult): void
    {
        $this->probe->called('revalidate_result');
        $this->assertWitness($proposal);
        $form = Form::whereKey($proposal->targets[0]->id)->where('workspace_id', $proposal->targets[0]->workspace_id)->firstOrFail();
        $recorded = $committedResult->recorded_revision ?? null;
        if (! is_int($recorded) || $recorded < $proposal->targets[0]->revision
            || $recorded > $proposal->targets[0]->revision + 1 || $form->definition_revision < $recorded
            || ! DB::table('mcp_test_commits')->where('operation_id', $committedResult->recorded_operation_id)
                ->where('value', $proposal->changes->value)->exists()) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
    }

    public function projectResult(McpCredentialContext $context, SemanticProposal $proposal, stdClass $result): stdClass
    {
        $this->probe->called('project');
        if (config('mcp_test.hold_native_projection')) {
            echo "HELD\n";
            flush();
            if (trim(fgets(STDIN)) !== 'CONTINUE') {
                throw new \RuntimeException('Missing native projection barrier release.');
            }
        }
        if (config('mcp_test.fail_projection')) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }

        return (object) [
            'recorded_operation_id' => $result->recorded_operation_id,
            'recorded_revision' => $result->recorded_revision,
        ];
    }

    private function capture(SemanticProposal $proposal): SemanticProposal
    {
        $witness = app(NativeEntitlementRoots::class)->active(McpNativeAuthority::readSet($proposal->targets[0]->id))->witness();
        if (config('mcp_test.omit_native_witness')) {
            $witness = null;
        } elseif (config('mcp_test.mix_native_profile')) {
            $value = $witness->value();
            $value->profile = EntitlementProfile::WorkspaceRead->value;
            $witness = EntitlementWitness::fromValue($value);
        }

        return $this->copy($proposal, $witness);
    }

    private function copy(SemanticProposal $proposal, ?EntitlementWitness $witness): SemanticProposal
    {
        return new SemanticProposal(
            $proposal->schemaVersion,
            $proposal->targets,
            $proposal->fields,
            $proposal->rowIds,
            $proposal->recipientIds,
            $proposal->destination,
            $proposal->cost,
            $proposal->quota,
            $proposal->changes,
            $proposal->effects,
            $witness,
        );
    }

    private function assertWitness(SemanticProposal $proposal): void
    {
        if ($proposal->entitlementWitness === null) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        app(NativeEntitlementRoots::class)->active(McpNativeAuthority::readSet($proposal->targets[0]->id))
            ->assertWitness($proposal->entitlementWitness);
    }
}
