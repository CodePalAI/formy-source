<?php

namespace App\Service\Mcp\Lifecycle;

use App\Exceptions\FormRevisionException;
use App\Models\Forms\Form;
use App\Models\Journey\JourneyVisit;
use App\Models\Workspace;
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
use App\Service\Mcp\Projections\Lifecycle\TrashResult;
use App\Service\Mcp\Schemas\FormsLifecycle\TrashSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\ValueSchema;
use Illuminate\Support\Facades\DB;
use stdClass;

final readonly class FormTrashAdapter implements DurableOperationAdapter, RetainedResultAdapter
{
    public function __construct(
        private FormLifecycleAccess $access,
        private FormLifecycleOperations $lifecycle,
        private ApprovalPreviewContracts $previews,
        private TrashResult $results,
    ) {
    }

    public function operationId(): string
    {
        return TrashSchemas::OPERATION;
    }

    public function version(): int
    {
        return 1;
    }

    public function resultSchema(): ValueSchema
    {
        return TrashSchemas::result();
    }

    public function validate(stdClass $arguments): stdClass
    {
        return TrashSchemas::validateInput($arguments);
    }

    public function lockTargets(McpPolicyContext $context, stdClass $arguments, ?SemanticProposal $proposal): void
    {
        $this->transaction();
        $input = $this->validate($arguments);
        $this->access->assertFrozenTargets($input, $proposal);
        $workspaceId = $input->workspace_id;
        $ids = array_column($input->targets, 'form_id');
        $this->access->nativeScope($context, $this->access->trashReadSet($workspaceId, $ids), $proposal);
        Workspace::query()->whereKey($workspaceId)->orderBy('id')->lockForUpdate()->get();
        Form::withTrashed()->where('workspace_id', $workspaceId)->whereKey($ids)->orderBy('id')->lockForUpdate()->get();
        $this->access->authorize($context, $workspaceId, $ids);
    }

    public function prepare(McpCredentialContext $context, stdClass $arguments): SemanticProposal
    {
        $input = $this->validate($arguments);

        return $this->proposal($context, $input->workspace_id, $input->variant, $input->targets);
    }

    public function refresh(McpCredentialContext $context, SemanticProposal $proposal): SemanticProposal
    {
        $this->access->nativeScope($context, $this->access->trashReadSet(
            $proposal->targets[0]->workspace_id,
            array_column($proposal->targets, 'id'),
        ), $proposal);
        try {
            return $this->proposal(
                $context,
                $proposal->targets[0]->workspace_id,
                $proposal->changes->preview->variant,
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
        }
    }

    public function preview(McpCredentialContext $context, SemanticProposal $proposal): stdClass
    {
        $this->access->nativeScope($context, $this->access->trashReadSet(
            $proposal->targets[0]->workspace_id,
            array_column($proposal->targets, 'id'),
        ), $proposal);
        $this->access->authorize($context, $proposal->targets[0]->workspace_id, array_column($proposal->targets, 'id'));

        return $this->previews->validate($this->operationId(), $this->version(), $proposal, $proposal->changes->preview);
    }

    public function commit(McpCredentialContext $context, SemanticProposal $proposal, string $operationId): stdClass
    {
        $this->transaction();
        $current = $this->refresh($context, $proposal);
        if (JsonValue::canonical($current->value()) !== JsonValue::canonical($proposal->value())) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        $forms = $this->access->authorize($context, $proposal->targets[0]->workspace_id, array_column($proposal->targets, 'id'))->keyBy('id');
        $items = [];
        $changes = 0;
        foreach ($proposal->targets as $target) {
            $saved = $this->lifecycle->trash($context->actor(), $forms->get($target->id), $target->revision);
            $changed = $saved['status'] === 'updated';
            $changes += (int) $changed;
            $items[] = (object) [
                'workspace_id' => $target->workspace_id,
                'form_id' => $target->id,
                'previous_revision' => $target->revision,
                'revision' => $saved['definition_revision'],
                'etag' => $saved['etag'],
                'outcome' => $changed ? 'trashed' : 'already_trashed',
            ];
        }
        // Legacy integration inserts have no parent FK/lock; an unexpected native cascade must roll back.
        foreach ($forms as $form) {
            $this->supportedDependencies($form, OperationFailure::StaleProposal);
        }

        return $this->results->validate((object) [
            'kind' => 'form_lifecycle_result',
            'version' => 1,
            'operation_type' => $this->operationId(),
            'operation_version' => $this->version(),
            'variant' => $proposal->changes->preview->variant,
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
        Form::withTrashed()->where('workspace_id', $proposal->targets[0]->workspace_id)
            ->whereKey(array_column($proposal->targets, 'id'))->orderBy('id')->lockForUpdate()->get();
    }

    public function revalidateResult(McpCredentialContext $context, SemanticProposal $proposal, stdClass $committedResult): void
    {
        $this->access->nativeScope($context, $this->access->trashReadSet(
            $proposal->targets[0]->workspace_id,
            array_column($proposal->targets, 'id'),
        ), $proposal);
        $this->previews->validate($this->operationId(), $this->version(), $proposal, $proposal->changes->preview);
        $result = $this->results->validate($committedResult, $proposal);
        $forms = $this->access->authorize(
            $context,
            $proposal->targets[0]->workspace_id,
            array_column($proposal->targets, 'id'),
        )->keyBy('id');
        foreach ($result->items as $item) {
            if ($forms->get($item->form_id)->definition_revision < $item->revision) {
                throw new McpOAuthException('access_denied', 403);
            }
        }
    }

    private function proposal(McpCredentialContext $context, int $workspaceId, string $variant, array $targets): SemanticProposal
    {
        $this->transaction();
        $scope = $this->access->nativeScope($context, $this->access->trashReadSet($workspaceId, array_column($targets, 'form_id')));
        $forms = $this->access->authorize($context, $workspaceId, array_column($targets, 'form_id'))->keyBy('id');
        $frozen = $fields = $previewTargets = [];
        $changes = 0;
        foreach ($targets as $target) {
            $form = $forms->get($target->form_id);
            if ($form->trashed() && $form->creator_id !== $context->actor()->id) {
                throw new McpOAuthException('access_denied', 403);
            }
            try {
                FormRevision::check($form, $target->expected_revision);
            } catch (FormRevisionException) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            $this->supportedDependencies($form);
            $changed = ! $form->trashed();
            if ($changed && $form->definition_revision === FormRevision::MAX) {
                throw new OperationException(OperationFailure::LimitExceeded);
            }
            $changes += (int) $changed;
            $frozen[] = (object) [
                'type' => 'form', 'id' => $form->id, 'workspace_id' => $workspaceId, 'revision' => $form->definition_revision,
            ];
            $fields[] = (object) ['form_id' => $form->id, 'field_ids' => $this->access->fieldScope($form)];
            $previewTargets[] = (object) [
                'workspace_id' => $workspaceId, 'form_id' => $form->id, 'expected_revision' => $form->definition_revision,
                'title' => $form->title, 'visibility' => $form->visibility, 'transition' => $changed ? 'trash' : 'no_op',
            ];
        }
        $preview = (object) [
            'kind' => 'form_lifecycle',
            'version' => 1,
            'operation_type' => $this->operationId(),
            'operation_version' => $this->version(),
            'variant' => $variant,
            'targets' => $previewTargets,
            'counts' => (object) ['targets' => count($targets), 'changes' => $changes, 'unchanged' => count($targets) - $changes],
            'consequences' => $changes === 0 ? ['no_change'] : [
                'hides_forms', 'prevents_new_submissions',
                'preserves_submissions_and_versions', 'does_not_recall_prior_deliveries',
            ],
            'cost' => (object) ['kind' => 'not_applicable'],
            'quota' => [],
            'effect' => 'not_executed',
        ];
        $proposal = new SemanticProposal(1, $frozen, $fields, [], [], null, null, (object) [], (object) ['preview' => $preview], [], $scope->witness());
        $this->previews->validate($this->operationId(), $this->version(), $proposal, $preview);

        return $proposal;
    }

    private function supportedDependencies(Form $form, OperationFailure $failure = OperationFailure::NotConfigured): void
    {
        if ($form->integrations()->withTrashed()->exists() || $form->zappierHooks()->exists()
            || $form->signingSteps()->exists() || JourneyVisit::query()->where('form_id', $form->id)->exists()) {
            throw new OperationException($failure);
        }
    }

    private function transaction(): void
    {
        if (DB::transactionLevel() < 1) {
            throw new OperationException(OperationFailure::InvalidState);
        }
    }
}
