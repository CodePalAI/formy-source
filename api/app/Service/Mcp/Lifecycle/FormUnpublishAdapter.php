<?php

namespace App\Service\Mcp\Lifecycle;

use App\Exceptions\EmailVerificationRequiredException;
use App\Exceptions\FormRevisionException;
use App\Exceptions\PlanLimitException;
use App\Models\Forms\Form;
use App\Models\Workspace;
use App\Service\Auth\EmailVerificationGate;
use App\Service\Forms\FormLifecycleOperations;
use App\Service\Forms\FormRevision;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Operations\DurableOperationAdapter;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\RetainedResultAdapter;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Projections\Lifecycle\UnpublishResult;
use App\Service\Mcp\Runtime\McpRuntimeFailure;
use App\Service\Mcp\Schemas\FormsLifecycle\UnpublishSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\ValueSchema;
use App\Service\Plans\PlanPolicy;
use App\Services\Pdf\FormDocumentTemplate;
use App\Services\Signing\SigningDocumentPolicy;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use stdClass;

/**
 * Both `forms.visibility` variants: `publish` and unpublish (`draft`). Each
 * target goes through the native lifecycle operation the dashboard uses, so
 * the gates, callbacks and history are the dashboard's own.
 */
final readonly class FormUnpublishAdapter implements DurableOperationAdapter, RetainedResultAdapter
{
    private const SURFACE = 'mcp.forms.visibility';

    public function __construct(
        private FormLifecycleAccess $access,
        private FormLifecycleOperations $lifecycle,
        private ApprovalPreviewContracts $previews,
        private UnpublishResult $results,
    ) {
    }

    public function operationId(): string
    {
        return UnpublishSchemas::OPERATION;
    }

    public function version(): int
    {
        return 1;
    }

    public function resultSchema(): ValueSchema
    {
        return UnpublishSchemas::result();
    }

    public function validate(stdClass $arguments): stdClass
    {
        return UnpublishSchemas::validateInput($arguments);
    }

    public function lockTargets(McpPolicyContext $context, stdClass $arguments, ?SemanticProposal $proposal): void
    {
        $this->transaction();
        $input = $this->validate($arguments);
        $this->access->assertFrozenTargets($input, $proposal);
        $workspaceId = $input->workspace_id;
        $ids = array_column($input->targets, 'form_id');
        $this->access->nativeScope($context, $this->access->unpublishReadSet($workspaceId, $ids), $proposal);
        Workspace::query()->whereKey($workspaceId)->orderBy('id')->lockForUpdate()->get();
        Form::query()->where('workspace_id', $workspaceId)->whereKey($ids)->orderBy('id')->lockForUpdate()->get();
        $this->access->authorizeUnpublish($context, $workspaceId, $ids);
    }

    public function prepare(McpCredentialContext $context, stdClass $arguments): SemanticProposal
    {
        $input = $this->validate($arguments);

        return $this->proposal($context, $input->variant, $input->workspace_id, $input->targets);
    }

    public function refresh(McpCredentialContext $context, SemanticProposal $proposal): SemanticProposal
    {
        $this->access->nativeScope($context, $this->access->unpublishReadSet(
            $proposal->targets[0]->workspace_id,
            array_column($proposal->targets, 'id'),
        ), $proposal);
        try {
            return $this->proposal(
                $context,
                $proposal->changes->preview->variant,
                $proposal->targets[0]->workspace_id,
                array_map(fn (stdClass $target) => (object) [
                    'form_id' => $target->id, 'expected_revision' => $target->revision,
                ], $proposal->targets),
            );
        } catch (OperationException $exception) {
            if (! in_array($exception->failure, [
                OperationFailure::NotConfigured, OperationFailure::Forbidden, OperationFailure::LimitExceeded,
            ], true)) {
                throw $exception;
            }
            throw new OperationException(OperationFailure::StaleProposal);
        } catch (PlanLimitException) {
            throw new OperationException(OperationFailure::StaleProposal);
        } catch (McpRuntimeFailure $exception) {
            if ($exception->reason !== 'entitlement_required') {
                throw $exception;
            }
            throw new OperationException(OperationFailure::StaleProposal);
        }
    }

    public function preview(McpCredentialContext $context, SemanticProposal $proposal): stdClass
    {
        $this->access->nativeScope($context, $this->access->unpublishReadSet(
            $proposal->targets[0]->workspace_id,
            array_column($proposal->targets, 'id'),
        ), $proposal);
        $this->access->authorizeUnpublish($context, $proposal->targets[0]->workspace_id, array_column($proposal->targets, 'id'));

        return $this->previews->validate($this->operationId(), $this->version(), $proposal, $proposal->changes->preview);
    }

    public function commit(McpCredentialContext $context, SemanticProposal $proposal, string $operationId): stdClass
    {
        $this->transaction();
        $current = $this->refresh($context, $proposal);
        if (JsonValue::canonical($current->value()) !== JsonValue::canonical($proposal->value())) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        $forms = $this->access->authorizeUnpublish(
            $context,
            $proposal->targets[0]->workspace_id,
            array_column($proposal->targets, 'id'),
        )->keyBy('id');
        $variant = $proposal->changes->preview->variant;
        $items = [];
        $changes = 0;
        foreach ($proposal->targets as $target) {
            $form = $forms->get($target->id);
            try {
                // Each publish re-runs the native gates under the locks: a
                // later target sees the forms this batch already made public.
                $saved = $variant === UnpublishSchemas::PUBLISH
                    ? $this->lifecycle->publish($context->actor(), $form, $target->revision, self::SURFACE)
                    : $this->lifecycle->unpublish($context->actor(), $form, $target->revision);
            } catch (FormRevisionException|PlanLimitException|EmailVerificationRequiredException) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            $changed = $saved['status'] === 'updated';
            $changes += (int) $changed;
            $items[] = (object) [
                'workspace_id' => $target->workspace_id,
                'form_id' => $target->id,
                'previous_revision' => $target->revision,
                'revision' => $saved['definition_revision'],
                'etag' => $saved['etag'],
                'outcome' => UnpublishSchemas::outcome($variant, $changed),
            ];
        }

        return $this->results->validate((object) [
            'kind' => 'form_lifecycle_result',
            'version' => 1,
            'operation_type' => $this->operationId(),
            'operation_version' => $this->version(),
            'variant' => $variant,
            'observation' => 'recorded',
            'items' => $items,
            'counts' => (object) ['targets' => count($items), 'changes' => $changes, 'unchanged' => count($items) - $changes],
            'effect' => 'committed',
        ], $proposal);
    }

    public function revalidateDispatch(McpPolicyContext $context, SemanticProposal $proposal, stdClass $committedResult): void
    {
        throw new OperationException(OperationFailure::NotConfigured);
    }

    public function projectResult(McpCredentialContext $context, SemanticProposal $proposal, stdClass $result): stdClass
    {
        $this->revalidateResult($context, $proposal, $result);

        return $this->results->validate($result, $proposal);
    }

    public function lockResultTargets(McpCredentialContext $context, SemanticProposal $proposal, stdClass $committedResult): void
    {
        $this->revalidateResult($context, $proposal, $committedResult);
        Workspace::query()->whereKey($proposal->targets[0]->workspace_id)->orderBy('id')->lockForUpdate()->get();
        Form::query()->where('workspace_id', $proposal->targets[0]->workspace_id)
            ->whereKey(array_column($proposal->targets, 'id'))->orderBy('id')->lockForUpdate()->get();
    }

    public function revalidateResult(McpCredentialContext $context, SemanticProposal $proposal, stdClass $committedResult): void
    {
        $this->access->nativeScope($context, $this->access->unpublishReadSet(
            $proposal->targets[0]->workspace_id,
            array_column($proposal->targets, 'id'),
        ), $proposal);
        $this->previews->validate($this->operationId(), $this->version(), $proposal, $proposal->changes->preview);
        $forms = $this->access->authorizeUnpublish(
            $context,
            $proposal->targets[0]->workspace_id,
            array_column($proposal->targets, 'id'),
        )->keyBy('id');
        $result = $this->results->validate($committedResult, $proposal);
        foreach ($result->items as $item) {
            if ($forms->get($item->form_id)->definition_revision < $item->revision) {
                throw new McpOAuthException('access_denied', 403);
            }
        }
    }

    private function proposal(McpCredentialContext $context, string $variant, int $workspaceId, array $targets): SemanticProposal
    {
        $this->transaction();
        $scope = $this->access->nativeScope($context, $this->access->unpublishReadSet($workspaceId, array_column($targets, 'form_id')));
        $forms = $this->access->authorizeUnpublish($context, $workspaceId, array_column($targets, 'form_id'))->keyBy('id');
        $frozen = $fields = $previewTargets = $publishing = [];
        $changes = 0;
        foreach ($targets as $target) {
            $form = $forms->get($target->form_id);
            try {
                FormRevision::check($form, $target->expected_revision);
            } catch (FormRevisionException) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            $transition = UnpublishSchemas::transition($variant, $form->visibility);
            $changed = $transition !== 'no_op';
            if ($changed) {
                if ($form->definition_revision === FormRevision::MAX) {
                    throw new OperationException(OperationFailure::LimitExceeded);
                }
                try {
                    SigningDocumentPolicy::assertSetupAllowed($form);
                    FormDocumentTemplate::assertConfiguration($form);
                } catch (ValidationException) {
                    throw new OperationException(OperationFailure::NotConfigured);
                }
                if ($variant === UnpublishSchemas::PUBLISH) {
                    $publishing[] = $form;
                }
            }
            $changes += (int) $changed;
            $frozen[] = (object) [
                'type' => 'form', 'id' => $form->id, 'workspace_id' => $workspaceId, 'revision' => $form->definition_revision,
            ];
            $fields[] = (object) ['form_id' => $form->id, 'field_ids' => $this->access->fieldScope($form)];
            $previewTargets[] = (object) [
                'workspace_id' => $workspaceId, 'form_id' => $form->id, 'expected_revision' => $form->definition_revision,
                'title' => $form->title, 'visibility' => $form->visibility, 'transition' => $transition,
            ];
        }
        if ($publishing !== []) {
            $this->assertPublishable($context, $publishing);
        }
        $preview = (object) [
            'kind' => 'form_lifecycle',
            'version' => 1,
            'operation_type' => $this->operationId(),
            'operation_version' => $this->version(),
            'variant' => $variant,
            'targets' => $previewTargets,
            'counts' => (object) ['targets' => count($targets), 'changes' => $changes, 'unchanged' => count($targets) - $changes],
            'consequences' => UnpublishSchemas::consequences($variant, $changes > 0),
            'cost' => (object) ['kind' => 'not_applicable'],
            'quota' => [],
            'effect' => 'not_executed',
        ];
        $proposal = new SemanticProposal(1, $frozen, $fields, [], [], null, null, (object) [], (object) ['preview' => $preview], [], $scope->witness());
        $this->previews->validate($this->operationId(), $this->version(), $proposal, $preview);

        return $proposal;
    }

    /**
     * The native publish gates for the whole selection, before anyone is
     * asked to approve: commit re-runs them per form under the locks.
     *
     * @param  list<Form>  $forms  Every target this publish would make public.
     */
    private function assertPublishable(McpCredentialContext $context, array $forms): void
    {
        if (! EmailVerificationGate::canPublishForms($context->actor())) {
            throw McpRuntimeFailure::entitlementRequired();
        }
        $workspace = $forms[0]->workspace;
        $limit = PlanPolicy::workspaceLimit($workspace, 'forms');
        if ($limit !== null && PlanPolicy::activeFormCount($workspace) + count($forms) > (int) $limit) {
            throw McpRuntimeFailure::entitlementRequired();
        }
        foreach ($forms as $form) {
            PlanPolicy::assertFieldCount($workspace, $form->properties ?? [], ['action' => 'publish']);
        }
    }

    private function transaction(): void
    {
        if (DB::transactionLevel() < 1) {
            throw new OperationException(OperationFailure::InvalidState);
        }
    }
}
