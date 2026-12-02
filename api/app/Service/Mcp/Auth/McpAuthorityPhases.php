<?php

namespace App\Service\Mcp\Auth;

use App\Models\Mcp\McpOperation;
use App\Models\UserWorkspace;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Mcp\Contracts\Classification;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Contracts\Risk;
use App\Service\Mcp\Cancellation\CancellationAdapter;
use App\Service\Mcp\Cancellation\CancellationPlan;
use App\Service\Mcp\Cancellation\CancellationPolicy;
use App\Service\Mcp\Control\McpCancellationFrame;
use App\Service\Mcp\Control\McpCancellationAuthority;
use App\Service\Mcp\Control\McpCancellationTarget;
use App\Service\Mcp\Control\NativeCancellationRoot;
use App\Service\Mcp\Operations\OperationAdapter;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Operations\OperationRecordLocks;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementFailure;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementScope;
use App\Service\Plans\NativeEntitlementCapabilities;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use Carbon\CarbonImmutable;
use Closure;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\DB;
use OutOfBoundsException;
use stdClass;

final readonly class McpAuthorityPhases
{
    public function __construct(
        private McpCredentialValidator $credentials,
        private McpExecutionGrantValidator $executions,
        private McpOperationPolicies $policies,
        private McpClientRepository $clients,
        private UserAuthorizationLock $users,
        private NativeEntitlementRoots $roots,
        private OperationPayloads $payloads,
        private OperationLimits $limits,
    ) {
    }

    /** Authority entry only; the callback must perform current domain/grant authorization. */
    public function run(
        McpCredentialContext|McpExecutionContext $context,
        string $operationId,
        array $arguments,
        McpAuthorityPhase $phase,
        Closure $callback,
        ?SemanticProposal $proposal = null,
        ?stdClass $committedResult = null,
        ?McpAuthoritySnapshot $snapshot = null,
    ): mixed {
        $context = $this->refresh($context);
        try {
            $contract = OperationRegistry::application()->get($operationId);
        } catch (OutOfBoundsException) {
            throw new McpOAuthException('operation_policy_unavailable', 403);
        }
        if (in_array($contract->classification, [Classification::Excluded, Classification::BrowserCompleted], true)
            || ($context instanceof McpExecutionContext && $phase !== McpAuthorityPhase::Execution)) {
            throw new OperationException(OperationFailure::Forbidden);
        }
        if ($context instanceof McpExecutionContext) {
            $record = McpOperation::find($context->operationId) ?? throw new OperationException(OperationFailure::Revoked);
            if ($record->operation_type !== $operationId || $record->operation_version !== $contract->version || $proposal === null
                || ! hash_equals($record->request_hash, $this->payloads->digest((object) $arguments, $this->limits->get('request_bytes')))
                || ! hash_equals($record->proposal_hash, $this->payloads->digest($proposal->value(), $this->limits->get('proposal_bytes')))) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
        }
        $policy = $this->policies->forOperation($operationId);
        $lifecycle = new McpEntitlementLifecycleLocks($context, $this->clients, $snapshot);
        try {
            if ($operationId === CancellationSchemas::OPERATION) {
                if (! $context instanceof McpCredentialContext || ! $policy instanceof CancellationPolicy || $snapshot === null) {
                    throw new OperationException(OperationFailure::NotConfigured);
                }

                return $this->runCancellation($context, $policy, $arguments, $phase, $callback, $proposal, $committedResult, $snapshot);
            }
            if (! $policy instanceof McpEntitlementPolicy || ! self::requiresNativeEntitlements($policy, $contract, $arguments, $phase)) {
                if ($phase !== McpAuthorityPhase::Status && $proposal?->entitlementWitness !== null) {
                    throw new OperationException(OperationFailure::StaleProposal);
                }
                if ($context instanceof McpCredentialContext) {
                    return $this->credentials->withLocked($context, function ($fresh) use ($snapshot, $callback): mixed {
                        $snapshot?->assertCurrent();

                        return $this->invoke($fresh, $callback);
                    });
                }

                return DB::transaction(function () use ($context, $lifecycle, $callback): mixed {
                    try {
                        $this->users->acquire($context->actor()->id);
                    } catch (ModelNotFoundException) {
                        throw new OperationException(OperationFailure::Revoked);
                    }
                    $lifecycle->acquire();

                    return $this->invoke($this->refresh($context), $callback);
                });
            }
            if ($phase === McpAuthorityPhase::Execution && $context instanceof McpCredentialContext) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            foreach ([...$contract->authorization->grants, ...$contract->authorization->disclosureGrants] as $grant) {
                if (! in_array($grant->value, $context->scopeCeiling(), true)) {
                    throw new McpOAuthException('insufficient_scope', 403);
                }
            }
            $readSet = $policy->entitlementReadSet($contract, $arguments, $proposal, $phase, $committedResult);
            $this->preflight($context, $contract, $policy, $readSet, $phase);
            if ($phase !== McpAuthorityPhase::Status && $proposal !== null
                && ($proposal->entitlementWitness === null || $proposal->entitlementWitness->profile !== $readSet->profile)) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            if ($proposal === null && in_array($phase, [McpAuthorityPhase::Approval, McpAuthorityPhase::Execution, McpAuthorityPhase::Result], true)) {
                throw new OperationException(OperationFailure::StaleProposal);
            }

            return $this->roots->run($readSet, [$context->actor()->id], function (NativeEntitlementScope $scope) use ($context, $phase, $proposal, $snapshot, $callback): mixed {
                $snapshot?->assertCurrent();
                $fresh = $this->refresh($context);
                if ($phase !== McpAuthorityPhase::Status && $proposal !== null) {
                    $scope->assertWitness($proposal->entitlementWitness);
                }

                return $this->invoke($fresh, $callback);
            }, $lifecycle);
        } catch (EntitlementException $exception) {
            throw self::entitlementFailure($exception);
        }
    }

    public static function entitlementFailure(EntitlementException $exception): OperationException
    {
        return new OperationException(match ($exception->failure) {
            EntitlementFailure::Unavailable => OperationFailure::NotConfigured,
            EntitlementFailure::LimitExceeded => OperationFailure::LimitExceeded,
            EntitlementFailure::Expired => OperationFailure::Expired,
            EntitlementFailure::IncompatiblePrefix, EntitlementFailure::UndeclaredRead => OperationFailure::InvalidState,
            default => OperationFailure::StaleProposal,
        });
    }

    public function assertProposal(
        string $operationId,
        array $arguments,
        SemanticProposal $proposal,
        ?McpCancellationFrame $frame = null,
        ?McpCredentialContext $caller = null,
    ): void {
        $policy = $this->policies->forOperation($operationId);
        if ($operationId === CancellationSchemas::OPERATION) {
            if (! $policy instanceof CancellationPolicy || $frame === null || $caller === null) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            $target = $frame->target($caller);
            CancellationPlan::fromProposal($proposal)->assertTarget($target);
            $policy->authority()->assertWitness($caller, $target, $frame->phase, $proposal);

            return;
        }
        if (! $policy instanceof McpEntitlementPolicy) {
            if ($proposal->entitlementWitness !== null) {
                throw new OperationException(OperationFailure::StaleProposal);
            }

            return;
        }
        if ($proposal->entitlementWitness === null) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        try {
            $readSet = $policy->entitlementReadSet(OperationRegistry::application()->get($operationId), $arguments, $proposal, McpAuthorityPhase::Admission);
            $this->roots->active($readSet)->assertWitness($proposal->entitlementWitness);
        } catch (EntitlementException) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
    }

    public static function requiresNativeEntitlements(
        McpOperationPolicy $policy,
        OperationContract $operation,
        array $arguments,
        McpAuthorityPhase $phase,
    ): bool {
        if (! $policy instanceof McpEntitlementPolicy) {
            return false;
        }
        if (! $policy instanceof McpConditionalEntitlementPolicy) {
            return true;
        }
        $required = $policy->requiresNativeEntitlements($operation, $arguments);
        if (! $required && ($phase !== McpAuthorityPhase::Direct
            || $operation->classification !== Classification::Direct
            || $operation->semantics->risk !== Risk::Read
            || $operation->semantics->mutates || $operation->semantics->writesFormDefinition
            || $operation->semantics->provider !== 'none' || $operation->semantics->job !== 'none'
            || $operation->semantics->approval !== 'none')) {
            throw new OperationException(OperationFailure::NotConfigured);
        }

        return $required;
    }

    public function deadline(SemanticProposal $proposal, CarbonImmutable $expires, ?string $operationId = null): CarbonImmutable
    {
        if ($operationId === CancellationSchemas::OPERATION) {
            $expires = $expires->min(CarbonImmutable::parse(CancellationPlan::fromProposal($proposal)->source()->expires_at));
            if ($expires->lte(now())) {
                throw new OperationException(OperationFailure::Expired);
            }
        }
        $deadline = $proposal->entitlementWitness?->deadline();
        if ($deadline === null) {
            return $expires;
        }
        $expires = $expires->min($deadline)->utc()->startOfSecond();
        if ($expires->lte(now())) {
            throw new OperationException(OperationFailure::Expired);
        }

        return $expires;
    }

    public function retention(string $operationId, SemanticProposal $proposal, CarbonImmutable $retention): CarbonImmutable
    {
        return $operationId === CancellationSchemas::OPERATION
            ? $retention->min(CarbonImmutable::parse(CancellationPlan::fromProposal($proposal)->source()->retain_until))->utc()->startOfSecond()
            : $retention;
    }

    public function adapterForPhase(OperationAdapter $adapter, ?McpCancellationFrame $frame): OperationAdapter
    {
        if ($adapter instanceof CancellationAdapter) {
            if ($frame === null || app(OperationAdapters::class)->get($adapter->operationId(), $adapter->version()) !== $adapter) {
                throw new OperationException(OperationFailure::NotConfigured);
            }

            return $adapter->forPhase($frame);
        }
        if ($frame !== null) {
            throw new OperationException(OperationFailure::InvalidState);
        }

        return $adapter;
    }

    private function runCancellation(
        McpCredentialContext $context,
        CancellationPolicy $policy,
        array $arguments,
        McpAuthorityPhase $phase,
        Closure $callback,
        ?SemanticProposal $proposal,
        ?stdClass $result,
        McpAuthoritySnapshot $snapshot,
    ): mixed {
        $input = (new \App\Service\Mcp\Schemas\SchemaValidator())->validate(CancellationSchemas::input(), (object) $arguments);
        $authority = $policy->authority();
        $mode = null;
        for ($attempt = 0; $attempt < 3; $attempt++) {
            $target = $authority->discover($context, $input->operation_id, $phase, $proposal, $result);
            if ($mode !== null && $phase !== McpAuthorityPhase::Status && $target->mode !== $mode) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            $mode ??= $target->mode;
            try {
                return $this->enterCancellation($context, $authority, $target, $phase, $callback, $proposal, $result, $snapshot);
            } catch (McpAuthorityChanged) {
                // Only source progress may retry here; command drift belongs to its existing caller.
                $snapshot->assertCurrent();
            }
        }

        throw new OperationException(OperationFailure::StaleProposal);
    }

    private function enterCancellation(
        McpCredentialContext $context,
        McpCancellationAuthority $authority,
        McpCancellationTarget $target,
        McpAuthorityPhase $phase,
        Closure $callback,
        ?SemanticProposal $proposal,
        ?stdClass $result,
        McpAuthoritySnapshot $snapshot,
    ): mixed {
        $pair = $snapshot->withSubjectSnapshot($target->snapshot);
        $body = function (McpCredentialContext $fresh) use ($authority, $target, $phase, $proposal, $result, $snapshot, $pair, $callback): mixed {
            $pair->assertCurrent();
            $authority->assertWitness($fresh, $target, $phase, $proposal);
            $authority->lockDomainFacts($fresh, $target, $phase);
            $pair->assertCurrent();
            $ids = $snapshot->operationId() === null ? [$target->operationId] : [$target->operationId, $snapshot->operationId()];
            $locks = app(OperationRecordLocks::class);
            $records = $locks->acquire($ids);
            $pair->assertCurrent();
            $locks->related($ids);
            if ($records->count() !== count($ids)) {
                throw new McpAuthorityChanged('MCP referenced operation discovery changed before content authorization.');
            }
            $fresh = $this->credentials->revalidate($fresh);

            return McpCancellationFrame::invoke($fresh, $target, $phase, $snapshot, function (McpCancellationFrame $frame) use ($fresh, $snapshot, $records, $callback): mixed {
                if ($snapshot->operationId() !== null) {
                    $frame->assertCommand($fresh, $records->get($snapshot->operationId()));
                }
                try {
                    return $this->invoke($fresh, $callback, $frame);
                } catch (McpAuthorityChanged) {
                    // A control body or content hook may never be replayed as prefix discovery.
                    throw new OperationException(OperationFailure::StaleProposal);
                }
            }, $proposal, $result);
        };
        if ($target->root instanceof NativeCancellationRoot) {
            if ($phase !== McpAuthorityPhase::Status && (! app()->bound(NativeEntitlementCapabilities::class)
                || ! app(NativeEntitlementCapabilities::class)->supports($target->root->readSet->profile))) {
                throw new OperationException(OperationFailure::NotConfigured);
            }

            return $this->roots->run(
                $target->root->readSet,
                [$context->actor()->id],
                fn () => $body($this->credentials->revalidate($context)),
                new McpEntitlementLifecycleLocks($context, $this->clients, $pair)
            );
        }

        return $this->credentials->withLocked($context, $body);
    }

    private function refresh(McpCredentialContext|McpExecutionContext $context): McpCredentialContext|McpExecutionContext
    {
        if ($context instanceof McpCredentialContext) {
            return $this->credentials->revalidate($context);
        }
        $operation = McpOperation::find($context->operationId) ?? throw new OperationException(OperationFailure::Revoked);

        return $this->executions->revalidate($context, $operation);
    }

    private function invoke(McpCredentialContext|McpExecutionContext $context, Closure $callback, ?McpCancellationFrame $frame = null): mixed
    {
        $result = $frame === null ? $callback($context) : $callback($context, $frame);
        if ($context instanceof McpCredentialContext) {
            $this->credentials->revalidate($context);
        }

        return $result;
    }

    private function preflight(
        McpPolicyContext $context,
        OperationContract $operation,
        McpOperationPolicy $policy,
        EntitlementReadSet $readSet,
        McpAuthorityPhase $phase,
    ): void {
        $required = [...$operation->authorization->grants, ...$operation->authorization->disclosureGrants];
        if (in_array($phase, [McpAuthorityPhase::Status, McpAuthorityPhase::Result], true)) {
            $required[] = Grant::JobsRead;
        }
        if ($readSet->workspaceIds === []) {
            foreach ($required as $grant) {
                if (! in_array($grant->value, $context->scopeCeiling(), true) || ! $context->grants()->allowsAccount($grant)) {
                    throw new McpOAuthException('insufficient_scope', 403);
                }
            }

            return;
        }
        $memberships = UserWorkspace::query()->where('user_id', $context->actor()->id)
            ->whereIn('workspace_id', $readSet->workspaceIds)->get()->keyBy('workspace_id');
        foreach ($readSet->workspaceIds as $workspaceId) {
            $membership = $memberships->get($workspaceId);
            if ($membership === null || ($membership->role === 'readonly' && $operation->semantics->mutates
                && ! $policy instanceof McpSourceReadExportPolicy)) {
                throw new OperationException(OperationFailure::NotFound);
            }
            $forms = array_keys(array_filter($readSet->formWorkspaces, static fn (int $id) => $id === $workspaceId));
            foreach ($forms === [] ? [null] : $forms as $formId) {
                foreach ($required as $grant) {
                    if (! in_array($grant->value, $context->scopeCeiling(), true)
                        || ! $context->grants()->allowsWorkspace($grant, $workspaceId, $formId)) {
                        throw new OperationException(OperationFailure::NotFound);
                    }
                }
            }
        }
    }
}
