<?php

namespace App\Service\Mcp\Approvals;

use App\Http\Middleware\Mcp\AuthenticateMcpBrowser;
use App\Models\Mcp\McpApproval;
use App\Models\Mcp\McpOAuthClient;
use App\Models\Mcp\McpOperation;
use App\Models\User;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpAuthorityChanged;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthorityPhases;
use App\Service\Mcp\Auth\McpAuthoritySnapshot;
use App\Service\Mcp\Auth\McpEntitlementPolicy;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpExecutionGrants;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Control\McpCancellationFrame;
use App\Service\Mcp\Operations\OperationAdapter;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationCancellation;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationMaintenance;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Operations\OperationReceipt;
use App\Service\Mcp\Operations\OperationTransitions;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Schemas\JobState;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use Carbon\CarbonImmutable;
use Closure;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use SensitiveParameter;
use stdClass;

final readonly class ApprovalService
{
    public function __construct(
        private McpCredentialValidator $credentials,
        private McpGrantAuthorizer $grants,
        private OperationAdapters $adapters,
        private OperationPayloads $payloads,
        private OperationLimits $limits,
        private StoredOperation $stored,
        private FreshApprovalVerification $verification,
        private OperationLedger $ledger,
        private ApprovalPreviewContracts $previews,
        private McpExecutionGrants $executions,
        private McpAuthorityPhases $phases,
    ) {
    }

    public function bind(Request $request, string $approvalId, #[SensitiveParameter] string $handoff): stdClass
    {
        return $this->locked($request, $approvalId, function (McpCredentialContext $fresh, McpOperation $operation, McpApproval $approval, SemanticProposal $proposal, OperationAdapter $adapter) use ($request, $handoff): stdClass|OperationException {
            if (! hash_equals($approval->handoff_hash, hash('sha256', $handoff))
                || ($approval->browser_session_hash !== null && ! hash_equals($approval->browser_session_hash, $this->sessionHash($request)))) {
                return new OperationException(OperationFailure::InvalidApproval);
            }
            $decision = bin2hex(random_bytes(32));
            $approval->bound_user_id = $fresh->actor()->id;
            $approval->browser_session_hash = $this->sessionHash($request);
            $approval->decision_hash = hash('sha256', $decision);
            $approval->bound_at = now();
            $approval->decision_expires_at = CarbonImmutable::now()->addSeconds($this->limits->get('decision_seconds'))->min($approval->expires_at);
            $approval->save();
            $preview = $this->previews->validate(
                $operation->operation_type,
                $operation->operation_version,
                $proposal,
                $adapter->preview($fresh, $proposal),
            );
            $actor = $fresh->actor();
            $client = McpOAuthClient::query()->find($operation->client_id, ['id', 'name'])
                ?? throw new OperationException(OperationFailure::Revoked);

            return (object) [
                'approval_id' => $approval->id,
                'operation_id' => $operation->id,
                'operation_type' => $operation->operation_type,
                'operation_version' => $operation->operation_version,
                'actor' => (object) ['id' => $actor->id, 'name' => $actor->name],
                'client' => (object) ['id' => $client->id, 'name' => $client->name, 'metadata_trusted' => false],
                'proposal_hash' => $approval->proposal_hash,
                'expires_at' => $approval->expires_at->utc()->format('Y-m-d\TH:i:s\Z'),
                'decision_expires_at' => $approval->decision_expires_at->utc()->format('Y-m-d\TH:i:s\Z'),
                'decision_token' => $decision,
                'preview' => $preview,
                'verification' => (object) [
                    'password_required' => true,
                    'two_factor_required' => $fresh->actor()->hasTwoFactorEnabled(),
                    'passwordless_supported' => false,
                ],
                'effect' => 'not_executed',
            ];
        });
    }

    public function decide(
        Request $request,
        string $approvalId,
        string $decision,
        #[SensitiveParameter] string $decisionToken,
        #[SensitiveParameter] ?string $password = null,
        #[SensitiveParameter] ?string $twoFactorCode = null,
    ): stdClass {
        if (! in_array($decision, ['approve', 'deny'], true)) {
            throw new OperationException(OperationFailure::InvalidInput);
        }

        return $this->locked($request, $approvalId, function (McpCredentialContext $fresh, McpOperation $operation, McpApproval $approval, SemanticProposal $proposal, OperationAdapter $adapter, ?McpCancellationFrame $frame = null) use ($request, $decision, $decisionToken, $password, $twoFactorCode): stdClass|OperationException {
            if ($approval->decision_hash === null || $approval->decision_expires_at === null
                || $approval->decision_expires_at->lte(now()) || $approval->bound_user_id !== $fresh->actor()->id
                || ! hash_equals($approval->browser_session_hash ?? '', $this->sessionHash($request))
                || ! hash_equals($approval->decision_hash, hash('sha256', $decisionToken))) {
                return new OperationException(OperationFailure::InvalidApproval);
            }
            if ($decision === 'deny') {
                $approval->state = ApprovalState::Denied;
                $approval->decided_at = now();
                $approval->consumed_at = now();
                $approval->decision_hash = null;
                $approval->handoff_ciphertext = null;
                $approval->save();
                OperationTransitions::move($operation, JobState::Denied);

                return OperationReceipt::from($operation);
            }
            if ($approval->decision_attempts >= 5) {
                return new OperationException(OperationFailure::TooManyAttempts);
            }
            $approval->decision_attempts++;
            $approval->save();
            $failure = $this->verification->verify($fresh->actor(), $password, $twoFactorCode);
            if ($failure !== null) {
                return new OperationException($failure);
            }
            try {
                $current = $adapter->refresh($fresh, $proposal);
                $this->phases->assertProposal($operation->operation_type, get_object_vars($this->stored->arguments($operation)), $current, $frame, $fresh);
            } catch (OperationException $exception) {
                if ($exception->failure !== OperationFailure::StaleProposal) {
                    throw $exception;
                }
                app(OperationCancellation::class)->locked($operation, OperationFailure::StaleProposal);

                return $exception;
            }
            if (! hash_equals($operation->proposal_hash, $this->payloads->digest($current->value(), $this->limits->get('proposal_bytes')))) {
                app(OperationCancellation::class)->locked($operation, OperationFailure::StaleProposal);

                return new OperationException(OperationFailure::StaleProposal);
            }
            try {
                DB::transaction(function () use ($fresh, $operation, $approval, $proposal, $adapter, $frame): void {
                    $approval->state = ApprovalState::Approved;
                    $approval->decided_at = now();
                    $approval->consumed_at = now();
                    $approval->decision_hash = null;
                    $approval->handoff_ciphertext = null;
                    $approval->save();
                    $this->ledger->commit($fresh, $operation, $proposal, $adapter, $frame);
                });
            } catch (OperationException $exception) {
                if ($exception->failure !== OperationFailure::StaleProposal) {
                    throw $exception;
                }
                // The savepoint discards native writes and callbacks while the outer authority locks remain held.
                $operation->refresh();
                $approval->refresh();
                if ($operation->state !== JobState::AwaitingApproval->value || $operation->committed_at !== null
                    || $approval->state !== ApprovalState::Pending || $approval->consumed_at !== null) {
                    throw new OperationException(OperationFailure::InvalidState);
                }
                app(OperationCancellation::class)->locked($operation, OperationFailure::StaleProposal);

                return $exception;
            }

            return OperationReceipt::from($operation);
        });
    }

    private function locked(Request $request, string $id, Closure $callback): stdClass
    {
        $this->sessionHash($request);
        if (! Str::isUuid($id)) {
            throw new OperationException(OperationFailure::NotFound);
        }
        $approval = McpApproval::query()->find($id);
        $operation = $approval?->operation;
        if ($operation === null || $operation->user_id !== $request->user()->id) {
            throw new OperationException(OperationFailure::NotFound);
        }
        if ($approval->state !== ApprovalState::Pending) {
            throw new OperationException(OperationFailure::ApprovalConsumed);
        }
        if ($approval->expires_at->lte(now()) || $operation->expires_at->lte(now())) {
            app(OperationMaintenance::class)->invalidate($operation, OperationFailure::ApprovalExpired);
            throw new OperationException(OperationFailure::ApprovalExpired);
        }
        try {
            $context = $this->credentials->fromReference($this->stored->reference($operation));
            $arguments = $this->stored->arguments($operation);
            $proposal = $this->stored->proposal($operation);
            if ($operation->execution_authority_version === 0
                && app(McpOperationPolicies::class)->forOperation($operation->operation_type) instanceof McpEntitlementPolicy) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            $result = $this->phases->run($context, $operation->operation_type, get_object_vars($arguments), McpAuthorityPhase::Approval, function (McpCredentialContext $fresh, ?McpCancellationFrame $frame = null) use ($operation, $arguments, $proposal, $id, $callback): stdClass|OperationException {
                $adapter = $this->phases->adapterForPhase($this->adapters->get($operation->operation_type, $operation->operation_version), $frame);
                $adapter->lockTargets($fresh, $arguments, $proposal);
                if ($operation->execution_authority_version === 1) {
                    $fresh = $this->executions->lockAdmission($fresh, $adapter, $arguments, $frame);
                } elseif ($operation->execution_authority_version !== 0) {
                    throw new OperationException(OperationFailure::NotConfigured);
                }
                $this->grants->authorize($fresh, $operation->operation_type, get_object_vars($arguments), $frame);
                $current = McpOperation::query()->whereKey($operation->id)->lockForUpdate()->firstOrFail();
                $approval = McpApproval::query()->whereKey($id)->lockForUpdate()->firstOrFail();
                $this->stored->assertBinding($current);
                $this->stored->assertOwner($fresh, $current);
                if ($approval->state !== ApprovalState::Pending || $current->state !== JobState::AwaitingApproval->value) {
                    return new OperationException(OperationFailure::ApprovalConsumed);
                }
                if ($approval->expires_at->lte(now()) || $current->expires_at->lte(now())) {
                    app(OperationCancellation::class)->locked($current, OperationFailure::ApprovalExpired);

                    return new OperationException(OperationFailure::ApprovalExpired);
                }
                if (! hash_equals($current->binding_hash, $approval->binding_hash)
                    || ! hash_equals($current->proposal_hash, $approval->proposal_hash)
                    || ! hash_equals($current->authority_fingerprint, $fresh->authorityFingerprint())) {
                    app(OperationCancellation::class)->locked($current, OperationFailure::StaleProposal);

                    return new OperationException(OperationFailure::StaleProposal);
                }

                return $callback($fresh, $current, $approval, $proposal, $adapter, $frame);
            }, $proposal, snapshot: McpAuthoritySnapshot::record($operation));
        } catch (McpAuthorityChanged) {
            throw new OperationException(OperationFailure::ApprovalConsumed);
        } catch (OperationException $exception) {
            if (in_array($exception->failure, [OperationFailure::StaleProposal, OperationFailure::Expired], true)
                || ($operation->operation_type === CancellationSchemas::OPERATION && $exception->failure === OperationFailure::Revoked)) {
                app(OperationMaintenance::class)->invalidate($operation, $exception->failure);
            }
            throw $exception;
        } catch (McpOAuthException|AuthenticationException|AuthorizationException $exception) {
            if ($exception instanceof McpOAuthException
                && ! in_array($exception->status, [401, 403], true) && $exception->error !== 'invalid_grant') {
                throw $exception;
            }
            app(OperationMaintenance::class)->invalidate($operation, OperationFailure::Revoked);
            throw new OperationException(OperationFailure::Revoked);
        }
        if ($result instanceof OperationException) {
            throw $result;
        }

        return $result;
    }

    private function sessionHash(Request $request): string
    {
        $hash = $request->attributes->get(AuthenticateMcpBrowser::TOKEN_HASH);
        if (! $request->user() instanceof User || ! is_string($hash) || ! preg_match('/\A[a-f0-9]{64}\z/', $hash)) {
            throw new OperationException(OperationFailure::Forbidden);
        }

        return $hash;
    }
}
