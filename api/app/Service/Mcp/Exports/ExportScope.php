<?php

namespace App\Service\Mcp\Exports;

use App\Models\Forms\Form;
use App\Service\Forms\Submissions\ScopedSubmissionReader;
use App\Service\Forms\Submissions\SubmissionDefinitions;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Projections\FieldSelection;
use App\Service\Mcp\Projections\MetadataProjector;
use App\Service\Mcp\Runtime\McpReadAccess;
use App\Service\Mcp\Schemas\Exports\ExportSchemas;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Mcp\Submissions\SubmissionReadFields;
use stdClass;

final readonly class ExportScope
{
    public function __construct(
        private ScopedSubmissionReader $reader,
        private SubmissionReadFields $fields,
        private McpReadAccess $access,
        private SafeContractValidator $contracts,
        private MetadataProjector $metadata,
        private ExportRenderer $renderer,
        private ExportLimits $limits,
    ) {
    }

    public function authorize(McpPolicyContext $context, stdClass $arguments): McpOperationAuthorization
    {
        [$form, , $selection] = $this->resolve($context, $arguments, checkRevision: false);

        return new McpOperationAuthorization(
            [McpAuthorizationTarget::form($form, $selection->ids())],
            usesSensitiveData: true,
            requiresApproval: true,
        );
    }

    public function lock(McpPolicyContext $context, stdClass $arguments, ?SemanticProposal $proposal): void
    {
        if ($proposal === null) {
            $this->resolve($context, $arguments);

            return;
        }
        try {
            [$form] = $this->resolveFrozen($context, $arguments);
            ExportPlan::fromProposal($proposal);
            $this->reader->lockSnapshotRows($form, $proposal->rowIds);
        } catch (ContractViolation $failure) {
            $this->staleOrRethrow($failure);
        }
    }

    public function capture(McpPolicyContext $context, stdClass $arguments): ExportPlan
    {
        [$form, $definitions, $selection, $input, $query] = $this->resolve($context, $arguments);
        $ids = $input->selection->kind === 'ids' ? $input->selection->submission_ids : null;
        $read = $this->reader->snapshot($form, $selection, $query, $definitions, $ids, $this->limits->rows, $this->limits->snapshotBytes);
        $snapshot = ExportSnapshot::capture($read, $selection, $input->fields, $this->contracts, $this->limits);
        $this->assertCurrent($form, $definitions, $selection, $query, $snapshot, $this->limits);
        $fields = $this->metadata->fields([...$definitions->current, ...$definitions->removed], $selection);
        $archived = array_column($definitions->removed, 'id');
        foreach ($fields as $field) {
            if (in_array($field->field_id, $archived, true)) {
                $field->provenance = 'archived_definition';
            }
        }

        return ExportPlan::capture($input, $snapshot, $fields, $this->renderer, $this->limits);
    }

    public function restore(McpPolicyContext $context, ExportPlan $plan): ExportSnapshot
    {
        if ($plan->deadline()->lte(now())) {
            throw new OperationException(OperationFailure::Expired);
        }
        [$form, $definitions, $selection, , $query] = $this->resolveFrozen($context, $plan->value()->arguments);
        $snapshot = $plan->snapshot($selection, $this->contracts);
        $this->assertCurrent($form, $definitions, $selection, $query, $snapshot, $plan->limits);

        return $snapshot;
    }

    /** @return array{Form, SubmissionDefinitions, FieldSelection, stdClass, stdClass} */
    private function resolve(McpPolicyContext $context, stdClass $arguments, bool $checkRevision = true): array
    {
        $input = $this->contracts->inputShape('submissions.export', $arguments);
        $query = ExportSchemas::query($input);
        $references = $this->fields->assertBounds($context, 'submissions.query', $query);
        $requirements = OperationRegistry::application()->get('submissions.export')->authorization;
        foreach ([...$requirements->grants, ...$requirements->disclosureGrants, Grant::SensitiveDataRead] as $grant) {
            if (! in_array($grant->value, $context->scopeCeiling(), true)
                || ! $context->grants()->allowsWorkspace($grant, $input->workspace_id, $input->form_id, $references)) {
                throw new McpOAuthException('insufficient_scope', 403);
            }
        }
        $form = $this->access->form($context, $input->workspace_id, $input->form_id);
        $definitions = $this->reader->definitions($form, $references);
        $selection = $this->fields->selection($context, $form, 'submissions.query', $query, $definitions);
        if ($checkRevision) {
            $input = $this->contracts->input('submissions.export', $input, $selection);
        }

        return [$form, $definitions, $selection, $input, $query];
    }

    private function resolveFrozen(McpPolicyContext $context, stdClass $arguments): array
    {
        try {
            return $this->resolve($context, $arguments);
        } catch (ContractViolation $failure) {
            $this->staleOrRethrow($failure);
        }
    }

    private function assertCurrent(
        Form $form,
        SubmissionDefinitions $definitions,
        FieldSelection $selection,
        stdClass $query,
        ExportSnapshot $snapshot,
        ExportLimits $limits,
    ): void {
        try {
            $this->reader->lockSnapshotRows($form, $snapshot->rowIds());
            $current = $this->reader->snapshot($form, $selection, $query, $definitions, $snapshot->rowIds(), $limits->rows, $limits->snapshotBytes);
        } catch (ContractViolation $failure) {
            $this->staleOrRethrow($failure);
        }
        $verified = ExportSnapshot::capture($current, $selection, $query->fields, $this->contracts, $limits);
        if (! hash_equals($snapshot->dataDigest, $verified->dataDigest)) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
    }

    private function staleOrRethrow(ContractViolation $failure): never
    {
        if (in_array($failure->errorCode, [ErrorCode::Conflict, ErrorCode::NotFound], true)) {
            throw new OperationException(OperationFailure::StaleProposal);
        }

        throw $failure;
    }
}
