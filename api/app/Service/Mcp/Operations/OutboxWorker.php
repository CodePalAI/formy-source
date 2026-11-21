<?php

namespace App\Service\Mcp\Operations;

use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthorityPhases;
use App\Models\Mcp\McpApproval;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpOutboxEffect;
use App\Service\Mcp\Approvals\ApprovalState;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpExecutionContext;
use App\Service\Mcp\Auth\McpExecutionGrants;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Schemas\JobState;
use Closure;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

final readonly class OutboxWorker
{
    public function __construct(
        private McpCredentialValidator $credentials,
        private McpGrantAuthorizer $grants,
        private OperationAdapters $adapters,
        private EffectExecutors $executors,
        private OperationPayloads $payloads,
        private OperationLimits $limits,
        private StoredOperation $stored,
        private OperationLock $locks,
        private McpExecutionGrants $executions,
    ) {
    }

    public function run(string $effectId): void
    {
        $claim = null;
        $sending = false;
        try {
            $claim = $this->claim($effectId);
            if ($claim === null) {
                return;
            }
            $effect = McpOutboxEffect::query()->findOrFail($effectId);
            $executor = $this->executors->get($effect->executor);
            $invocation = $this->beginSend($claim);
            if ($invocation === null) {
                return;
            }
            $sending = true;
            $outcome = $executor->execute($invocation);
            $this->complete($claim, $outcome);
        } catch (EffectNotSent) {
            if ($claim !== null) {
                $this->retryNotSent($claim);
            }
        } catch (Throwable $exception) {
            if ($exception instanceof OperationException && $exception->failure === OperationFailure::LeaseLost) {
                return;
            }
            if (! $sending && $this->authorityDenied($exception)) {
                $this->stop($effectId, OperationFailure::Revoked);
                return;
            }
            $failure = $exception instanceof OperationException ? $exception->failure : OperationFailure::InternalFailure;
            Log::channel('exceptions')->error('MCP effect processing failed.', [
                'effect_id' => $effectId,
                'failure_code' => $sending ? OperationFailure::ProviderUncertain->value : $failure->value,
            ]);
            if ($claim !== null) {
                $this->complete($claim, new EffectOutcome(
                    $sending ? EffectState::Uncertain : EffectState::Failed,
                    (object) [],
                    $sending ? OperationFailure::ProviderUncertain : $failure,
                ));
            } else {
                $this->stop($effectId, $failure);
            }
        }
    }

    public function claim(string $effectId): ?EffectClaim
    {
        return $this->authorized($effectId, function (McpOperation $operation, McpOutboxEffect $effect): ?EffectClaim {
            if ($effect->state !== EffectState::Pending || $effect->available_at->isFuture()) {
                return null;
            }
            if ($effect->attempts >= $this->limits->get('max_attempts')) {
                $effect->state = EffectState::Failed;
                $effect->failure_code = OperationFailure::ProviderFailure;
                $effect->completed_at = now();
                $effect->save();
                OperationProgress::refresh($operation);

                return null;
            }
            $effect->attempts++;
            $effect->fence++;
            $effect->state = EffectState::Leased;
            $effect->lease_until = now()->addSeconds($this->limits->get('lease_seconds'));
            $effect->save();
            OperationTransitions::move($operation, JobState::Running);

            return new EffectClaim($effect->id, $effect->fence);
        });
    }

    public function beginSend(EffectClaim $claim): ?EffectInvocation
    {
        $invocation = $this->authorized($claim->effectId, function (McpOperation $operation, McpOutboxEffect $effect) use ($claim): EffectInvocation {
            $this->assertFence($effect, $claim, [EffectState::Leased]);
            $value = $this->payloads->open($effect->payload_ciphertext, $this->limits->get('effect_bytes'));
            if (! hash_equals($effect->payload_hash, $this->payloads->digest($value, $this->limits->get('effect_bytes')))) {
                throw new OperationException(OperationFailure::PayloadUnavailable);
            }
            $effect->state = EffectState::Sending;
            $effect->send_started_at = now();
            $effect->save();

            return new EffectInvocation($effect->id, $effect->effect_key, $value->destination, $value->payload);
        });
        if (DB::transactionLevel() !== 0) {
            throw new OperationException(OperationFailure::InvalidState);
        }

        return $invocation;
    }

    public function complete(EffectClaim $claim, EffectOutcome $outcome): void
    {
        $effect = McpOutboxEffect::query()->findOrFail($claim->effectId);
        $this->locks->run($effect->operation, function (McpOperation $operation) use ($claim, $outcome): void {
            $effect = McpOutboxEffect::query()->whereKey($claim->effectId)->lockForUpdate()->firstOrFail();
            $this->assertFence($effect, $claim, [EffectState::Leased, EffectState::Sending]);
            if ($effect->state === EffectState::Leased && $outcome->state !== EffectState::Failed) {
                throw new OperationException(OperationFailure::InvalidState);
            }
            $effect->state = $outcome->state;
            $effect->failure_code = $outcome->failure;
            $effect->result_ciphertext = $this->payloads->seal($outcome->receipt, $this->limits->get('result_bytes'));
            $effect->lease_until = null;
            $effect->completed_at = now();
            $effect->save();
            OperationProgress::refresh($operation);
        });
    }

    public function recover(string $effectId): void
    {
        $effect = McpOutboxEffect::query()->findOrFail($effectId);
        $this->locks->run($effect->operation, function (McpOperation $operation) use ($effectId): void {
            $effect = McpOutboxEffect::query()->whereKey($effectId)->lockForUpdate()->firstOrFail();
            if (! in_array($effect->state, [EffectState::Leased, EffectState::Sending], true)
                || $effect->lease_until === null || $effect->lease_until->isFuture()) {
                return;
            }
            $effect->fence++;
            if ($effect->state === EffectState::Sending) {
                $effect->state = EffectState::Uncertain;
                $effect->failure_code = OperationFailure::ProviderUncertain;
                $effect->completed_at = now();
            } elseif ($operation->cancel_requested_at !== null || $operation->expires_at->lte(now())) {
                $effect->state = EffectState::Cancelled;
                $effect->failure_code = $operation->cancel_requested_at !== null ? OperationFailure::Cancelled : OperationFailure::Expired;
                $effect->completed_at = now();
            } elseif ($effect->attempts >= $this->limits->get('max_attempts')) {
                $effect->state = EffectState::Failed;
                $effect->failure_code = OperationFailure::ProviderFailure;
                $effect->completed_at = now();
            } else {
                $effect->state = EffectState::Pending;
                $effect->available_at = now()->addSeconds($this->limits->backoff($effect->attempts));
                $effect->last_dispatched_at = null;
            }
            $effect->lease_until = null;
            $effect->save();
            OperationProgress::refresh($operation);
        });
    }

    private function authorized(string $effectId, Closure $callback): mixed
    {
        $snapshot = McpOutboxEffect::query()->findOrFail($effectId);
        if ($snapshot->state->terminal()) {
            return null;
        }
        $operation = $snapshot->operation;
        if ($operation->expires_at->lte(now())) {
            $this->locks->run($operation, fn (McpOperation $current) => app(OperationCancellation::class)->locked($current, OperationFailure::Expired));

            return null;
        }
        if ($operation->execution_authority_version === 1) {
            return $this->executions->withLocked($operation, function (McpExecutionContext $context, McpOperation $current, SemanticProposal $proposal, DurableOperationAdapter $adapter) use ($effectId, $callback): mixed {
                return $this->authorizedEffect($context, $current, $proposal, $adapter, $effectId, $callback);
            });
        }
        if ($operation->execution_authority_version !== 0) {
            throw new OperationException(OperationFailure::Revoked);
        }
        $this->stored->assertBinding($operation);
        $context = $this->credentials->fromReference($this->stored->reference($operation));

        $proposal = $this->stored->proposal($operation);
        $arguments = $this->stored->arguments($operation);

        return app(McpAuthorityPhases::class)->run($context, $operation->operation_type, get_object_vars($arguments), McpAuthorityPhase::Execution, function (McpCredentialContext $fresh) use ($operation, $proposal, $arguments, $effectId, $callback): mixed {
            $adapter = $this->adapters->get($operation->operation_type, $operation->operation_version);
            $adapter->lockTargets($fresh, $arguments, $proposal);
            $this->grants->authorize($fresh, $operation->operation_type, get_object_vars($arguments));
            $current = McpOperation::query()->whereKey($operation->id)->lockForUpdate()->firstOrFail();
            return $this->authorizedEffect($fresh, $current, $proposal, $adapter, $effectId, $callback);
        }, $proposal);
    }

    private function authorizedEffect(McpCredentialContext|McpExecutionContext $context, McpOperation $current, SemanticProposal $proposal, OperationAdapter $adapter, string $effectId, Closure $callback): mixed
    {
        $this->stored->assertBinding($current);
        $approval = McpApproval::where('operation_id', $current->id)->lockForUpdate()->first();
        $effect = McpOutboxEffect::whereKey($effectId)->lockForUpdate()->firstOrFail();
        $this->stored->assertOwner($context, $current);
        if (! in_array($current->state, ['queued', 'running'], true) || $effect->state->terminal()) {
            return null;
        }
        if ($current->expires_at->lte(now()) || $current->cancel_requested_at !== null) {
            app(OperationCancellation::class)->locked($current, $current->expires_at->lte(now()) ? OperationFailure::Expired : OperationFailure::Cancelled);

            return null;
        }
        $origin = $context instanceof McpExecutionContext ? $context->originAuthorityFingerprint() : $context->authorityFingerprint();
        if ($approval === null || $approval->state !== ApprovalState::Approved || $approval->consumed_at === null
            || $current->committed_at === null || ! hash_equals($current->proposal_hash, $approval->proposal_hash)
            || ! hash_equals($current->binding_hash, $approval->binding_hash)
            || ! hash_equals($current->authority_fingerprint, $origin)) {
            throw new OperationException(OperationFailure::InvalidApproval);
        }
        $result = $this->payloads->open($current->result_ciphertext, $this->limits->get('result_bytes'));
        if ($context instanceof McpCredentialContext) {
            $adapter->revalidateDispatch($context, $proposal, $result);
            $this->grants->authorize($context, $current->operation_type, get_object_vars($this->stored->arguments($current)));
        } elseif ($adapter instanceof DurableOperationAdapter) {
            $adapter->revalidateDispatch($context, $proposal, $result);
            $this->grants->authorizeExecution($context);
        } else {
            throw new OperationException(OperationFailure::NotConfigured);
        }

        return $callback($current, $effect);
    }

    private function retryNotSent(EffectClaim $claim): void
    {
        $effect = McpOutboxEffect::query()->findOrFail($claim->effectId);
        $this->locks->run($effect->operation, function (McpOperation $operation) use ($claim): void {
            $effect = McpOutboxEffect::query()->whereKey($claim->effectId)->lockForUpdate()->firstOrFail();
            $this->assertFence($effect, $claim, [EffectState::Sending]);
            if ($effect->attempts >= $this->limits->get('max_attempts')) {
                $effect->state = EffectState::Failed;
                $effect->failure_code = OperationFailure::ProviderFailure;
                $effect->completed_at = now();
            } elseif ($operation->cancel_requested_at !== null) {
                $effect->state = EffectState::Cancelled;
                $effect->failure_code = OperationFailure::Cancelled;
                $effect->completed_at = now();
            } else {
                $effect->state = EffectState::Pending;
                $effect->available_at = now()->addSeconds($this->limits->backoff($effect->attempts));
                $effect->last_dispatched_at = null;
            }
            $effect->lease_until = null;
            $effect->send_started_at = null;
            $effect->fence++;
            $effect->save();
            OperationProgress::refresh($operation);
        });
    }

    private function assertFence(McpOutboxEffect $effect, EffectClaim $claim, array $states): void
    {
        if ($effect->fence !== $claim->fence || ! in_array($effect->state, $states, true)
            || $effect->lease_until === null || $effect->lease_until->lte(now())) {
            throw new OperationException(OperationFailure::LeaseLost);
        }
    }

    private function stop(string $effectId, OperationFailure $failure): void
    {
        $effect = McpOutboxEffect::query()->findOrFail($effectId);
        $this->locks->run($effect->operation, function (McpOperation $operation) use ($failure, $effectId): void {
            if (in_array($failure, [OperationFailure::Revoked, OperationFailure::Expired, OperationFailure::StaleProposal], true)) {
                app(OperationCancellation::class)->locked($operation, $failure);
                return;
            }
            $effect = McpOutboxEffect::query()->whereKey($effectId)->lockForUpdate()->firstOrFail();
            if ($effect->state->terminal()) {
                return;
            }
            $effect->state = $effect->state === EffectState::Sending ? EffectState::Uncertain : EffectState::Failed;
            $effect->failure_code = $effect->state === EffectState::Uncertain ? OperationFailure::ProviderUncertain : $failure;
            $effect->fence++;
            $effect->lease_until = null;
            $effect->completed_at = now();
            $effect->save();
            OperationProgress::refresh($operation);
        });
    }

    private function authorityDenied(Throwable $exception): bool
    {
        return $exception instanceof AuthenticationException || $exception instanceof AuthorizationException
            || ($exception instanceof McpOAuthException && (in_array($exception->status, [401, 403], true) || $exception->error === 'invalid_grant'))
            || ($exception instanceof HttpExceptionInterface && in_array($exception->getStatusCode(), [401, 403], true));
    }
}
