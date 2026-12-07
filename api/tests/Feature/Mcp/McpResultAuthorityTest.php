<?php

use App\Models\Mcp\McpAccessToken;
use App\Models\Forms\Form;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpOAuthClient;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpRefreshFamily;
use App\Models\UserWorkspace;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpConsentService;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpExecutionAuthorizationLocks;
use App\Service\Mcp\Auth\McpExecutionContext;
use App\Service\Mcp\Auth\McpExecutionGrantValidator;
use App\Service\Mcp\Auth\McpExecutionPolicy;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Operations\EffectExecutors;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Operations\OutboxWorker;
use App\Service\Mcp\Operations\StoredOperation;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpOperations;
use Tests\Helpers\McpOperationTestExecutor;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    McpOperations::configure(durable: true);
    McpOperations::schema();
    app()->instance(McpOperationTestExecutor::class, new McpOperationTestExecutor());
    app(EffectExecutors::class)->register('test.delivery', app(McpOperationTestExecutor::class));
});

function mcpReadRetainedAuthority(array $fixture, McpOperation $operation): bool
{
    return app(McpCredentialValidator::class)->withLocked($fixture['context'], function (McpCredentialContext $fresh) use ($operation): bool {
        $stored = app(StoredOperation::class);
        $arguments = $stored->arguments($operation);
        $adapter = app(OperationAdapters::class)->get($operation->operation_type, $operation->operation_version);
        $adapter->lockTargets($fresh, $arguments, $stored->proposal($operation));
        app(McpExecutionAuthorizationLocks::class)->acquire($fresh, $operation->operation_type, get_object_vars($arguments));
        app(McpExecutionGrantValidator::class)->assertResultAuthority($fresh, $operation);
        if ($operation->operation_type === 'sending.dispatch') {
            // This synthetic delivery domain explicitly reuses its read-safe witness hook.
            $adapter->revalidateDispatch($fresh, $stored->proposal($operation), app(OperationPayloads::class)->open(
                $operation->result_ciphertext,
                app(OperationLimits::class)->get('result_bytes'),
            ));
        }

        return true;
    });
}

it('validates committed active and successful result authority without broadening worker states', function (string $state) {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    DB::table('mcp_operations')->where('id', $operation->id)->update(['state' => $state]);
    expect(mcpReadRetainedAuthority($fixture, $operation->fresh()))->toBeTrue();
    $worker = fn () => app(McpExecutionGrantValidator::class)->forOperation($operation);
    if (in_array($state, ['queued', 'running'], true)) {
        expect($worker())->toBeInstanceOf(McpExecutionContext::class);
    } else {
        expect($worker)->toThrow(OperationException::class, OperationFailure::Revoked->message());
    }
})->with(['queued', 'running', 'accepted', 'delivered', 'succeeded', 'partially_succeeded']);

it('permits genuinely committed direct v1 results without inventing approval or calling a forbidden worker hook', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::operation(McpOperations::startDurable($fixture, operation: 'forms.fields.draft'));
    expect($operation->state)->toBe('succeeded')
        ->and($operation->executionGrant)->toBeInstanceOf(McpExecutionGrant::class)
        ->and($operation->executionGrant->approval_id)->toBeNull()
        ->and($operation->approval)->toBeNull()
        ->and($operation->effects)->toHaveCount(0)
        ->and(mcpReadRetainedAuthority($fixture, $operation))->toBeTrue()
        ->and(fn () => app(McpExecutionGrantValidator::class)->forOperation($operation))
        ->toThrow(OperationException::class, OperationFailure::Revoked->message());
});

it('denies uncommitted or unsuccessful result states even with current live credentials', function (string $state) {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    DB::table('mcp_operations')->where('id', $operation->id)->update(['state' => $state]);
    expect(fn () => mcpReadRetainedAuthority($fixture, $operation->fresh()))
        ->toThrow(OperationException::class, OperationFailure::Revoked->message());
})->with(['awaiting_approval', 'failed', 'cancelled', 'uncertain', 'expired', 'denied', 'revoked', 'stale']);

it('requires a genuinely committed approved grant rather than a pending request or a transaction-free assertion', function () {
    $fixture = McpOperations::fixture();
    $pending = McpOperations::operation(McpOperations::startDurable($fixture));
    expect(fn () => app(McpExecutionGrantValidator::class)->assertResultAuthority($fixture['context'], $pending))
        ->toThrow(OperationException::class, OperationFailure::InvalidState->message())
        ->and(fn () => mcpReadRetainedAuthority($fixture, $pending))->toThrow(OperationException::class, OperationFailure::Revoked->message());
});

it('retains genuine completed-result authority after natural source expiry and ordinary rotation without renewal', function () {
    config(['mcp.formy.oauth.access_token_seconds' => 10]);
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    foreach ($operation->effects as $effect) {
        app(OutboxWorker::class)->run($effect->id);
    }
    expect($operation->fresh()->state)->toBe('accepted');
    $deadline = $operation->executionGrant->expires_at->getTimestamp();
    $source = McpAccessToken::findOrFail($fixture['context']->tokenId);
    $wait = max(1, $source->expires_at->getTimestamp() - time() + 1);
    expect($wait)->toBeLessThanOrEqual(11);
    // League uses the real clock, so qualify the actual bearer cutoff rather than a Carbon-only clock.
    sleep($wait);
    expect($source->expires_at->isPast())->toBeTrue();
    expect(fn () => mcpReadRetainedAuthority($fixture, $operation))->toThrow(McpOAuthException::class, 'invalid_token');
    $tokens = McpOAuth::refresh($fixture['client'], $fixture['tokens']['refresh_token'])->assertOk()->json();
    $fixture['context'] = McpOAuth::context($tokens['access_token']);
    $family = McpRefreshFamily::findOrFail($fixture['context']->familyId);
    $horizons = [$family->last_used_at->getTimestamp(), $family->expires_at->getTimestamp()];
    expect(mcpReadRetainedAuthority($fixture, $operation))->toBeTrue()
        ->and($operation->fresh()->executionGrant->expires_at->getTimestamp())->toBe($deadline);
    $family->refresh();
    expect([$family->last_used_at->getTimestamp(), $family->expires_at->getTimestamp()])->toBe($horizons);
});

it('denies retained results after explicit original-access revocation while a newer live bearer remains valid', function (bool $removeSource) {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    $source = $fixture['context']->tokenId;
    $tokens = McpOAuth::refresh($fixture['client'], $fixture['tokens']['refresh_token'])->assertOk()->json();
    $fixture['context'] = McpOAuth::context($tokens['access_token']);
    DB::table('mcp_operations')->where('id', $operation->id)->update(['state' => 'succeeded']);
    if ($removeSource) {
        McpAccessToken::whereKey($source)->delete();
    }
    expect(mcpReadRetainedAuthority($fixture, $operation))->toBeTrue();
    app(McpRevocationService::class)->accessToken($source);
    McpOAuth::resource($tokens['access_token'])->assertOk();
    expect(fn () => mcpReadRetainedAuthority($fixture, $operation))->toThrow(OperationException::class, OperationFailure::Revoked->message())
        ->and(McpRefreshFamily::findOrFail($fixture['context']->familyId)->revoked_at)->toBeNull();
})->with([false, true]);

it('rejects revoked consent family client native security and restored membership authority', function (string $change) {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    if ($change === 'family') {
        app(McpRevocationService::class)->family($fixture['context']->familyId, 'client_revoked');
    } elseif ($change === 'connection') {
        app(McpRevocationService::class)->connection($fixture['context']->identifiers()['connection_id']);
    } elseif ($change === 'consent') {
        app(McpConsentService::class)->reduce($fixture['user'], $fixture['context']->identifiers()['connection_id'], 1, [
            'account_grants' => [], 'workspaces' => [[
                'workspace_id' => $fixture['workspace']->id, 'grants' => ['operations.read'], 'forms' => null,
            ]],
        ]);
    } elseif ($change === 'client') {
        McpOAuthClient::whereKey($fixture['client']['client_id'])->update(['revoked' => true]);
    } elseif ($change === 'security') {
        $fixture['user']->forceFill(['password' => Hash::make('different-synthetic-password')])->save();
    } else {
        $membership = UserWorkspace::where('user_id', $fixture['user']->id)->where('workspace_id', $fixture['workspace']->id)->sole();
        $membership->update(['role' => 'readonly']);
        $membership->update(['role' => 'admin']);
    }
    expect(fn () => mcpReadRetainedAuthority($fixture, $operation))->toThrow(McpOAuthException::class, 'invalid_token');
})->with(['family', 'connection', 'consent', 'client', 'security', 'restored_role']);

it('does not convert a later scope reduction into retained original authority', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    $tokens = McpOAuth::refresh($fixture['client'], $fixture['tokens']['refresh_token'], [
        'scope' => 'mcp:use operations.read',
    ])->assertOk()->json();
    $fixture['context'] = McpOAuth::context($tokens['access_token']);
    McpOAuth::resource($tokens['access_token'])->assertOk();
    expect(fn () => mcpReadRetainedAuthority($fixture, $operation))->toThrow(OperationException::class, OperationFailure::Revoked->message());
});

it('requires current JobsRead on the original targets not just another account scope', function (string $location) {
    $fixture = McpOperations::fixture();
    $grants = array_values(array_diff(McpOperations::grants(), ['operations.read']));
    $tokens = McpOAuth::tokens($fixture['client'], $fixture['browser'], [
        'account_grants' => $location === 'account' ? ['operations.read'] : [],
        'workspaces' => [['workspace_id' => $fixture['workspace']->id, 'grants' => $grants, 'forms' => null]],
    ], ['scope' => 'mcp:use '.implode(' ', McpOperations::grants())]);
    $fixture['context'] = McpOAuth::context($tokens['access_token']);
    $operation = McpOperations::approvedDurable($fixture);
    expect(fn () => mcpReadRetainedAuthority($fixture, $operation))->toThrow(McpOAuthException::class, 'insufficient_scope');
})->with(['absent', 'account']);

it('reuses the domain witness check when an entitlement or source revision changes and is restored', function (string $change) {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    if ($change === 'entitlement') {
        DB::table('mcp_test_entitlements')->where('workspace_id', $fixture['workspace']->id)->update(['revision' => 2]);
    } else {
        DB::table('mcp_test_targets')->where('form_id', $fixture['form']->id)->update(['revision' => 2]);
    }
    expect(fn () => mcpReadRetainedAuthority($fixture, $operation))->toThrow(OperationException::class, OperationFailure::StaleProposal->message());
})->with(['entitlement', 'source']);

it('fails closed for changed payloads bindings mixed versions missing grants and pruned authority', function (string $change) {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    if ($change === 'missing') {
        $operation->executionGrant()->delete();
    } elseif ($change === 'approval') {
        McpExecutionGrant::where('operation_id', $operation->id)->update(['approval_id' => null]);
    } elseif ($change === 'grant_version') {
        McpExecutionGrant::where('operation_id', $operation->id)->update(['authority_version' => 2]);
    } else {
        DB::table('mcp_operations')->where('id', $operation->id)->update(match ($change) {
            'payload' => ['request_hash' => str_repeat('1', 64)],
            'binding' => ['binding_hash' => str_repeat('2', 64)],
            'legacy' => ['execution_authority_version' => 0],
            'operation_version' => ['operation_version' => 2],
            'pruned' => ['payload_pruned_at' => now()],
            'uncommitted' => ['committed_at' => null],
        });
    }
    expect(fn () => app(McpCredentialValidator::class)->withLocked(
        $fixture['context'],
        fn (McpCredentialContext $fresh) => app(McpExecutionGrantValidator::class)->assertResultAuthority($fresh, $operation)
    ))
        ->toThrow(OperationException::class);
})->with(['missing', 'approval', 'grant_version', 'payload', 'binding', 'legacy', 'operation_version', 'pruned', 'uncommitted']);

it('never extends the fixed execution deadline for retained reads even with a current refreshed bearer', function () {
    config(['mcp-operations.execution_seconds' => 60]);
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    $tokens = McpOAuth::refresh($fixture['client'], $fixture['tokens']['refresh_token'])->assertOk()->json();
    $fixture['context'] = McpOAuth::context($tokens['access_token']);
    $this->travelTo($operation->expires_at);
    expect(fn () => mcpReadRetainedAuthority($fixture, $operation))->toThrow(OperationException::class, OperationFailure::Expired->message());
});

it('requires the same current owner and never accepts a worker context as a result credential', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    $other = McpOperations::fixture();
    $worker = app(McpExecutionGrantValidator::class)->forOperation($operation);
    expect(fn () => app(McpCredentialValidator::class)->withLocked(
        $other['context'],
        fn (McpCredentialContext $fresh) => app(McpExecutionGrantValidator::class)->assertResultAuthority($fresh, $operation)
    ))
        ->toThrow(OperationException::class, OperationFailure::NotFound->message())
        ->and(fn () => app(McpExecutionGrantValidator::class)->assertResultAuthority($worker, $operation))
        ->toThrow(TypeError::class);
});

it('compares current authorization targets to the exact original grant rather than only repeating its action name', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    $other = $this->createForm($fixture['user'], $fixture['workspace']);
    app()->instance(McpOperationPolicies::class, new McpOperationPolicies());
    app(McpOperationPolicies::class)->register('sending.dispatch', new class ($other) implements McpExecutionPolicy {
        public function __construct(private Form $form)
        {
        }

        public function authorize(McpPolicyContext $context, OperationContract $operation, array $arguments): McpOperationAuthorization
        {
            return new McpOperationAuthorization([McpAuthorizationTarget::form($this->form)]);
        }

        public function lockAuthorization(McpPolicyContext $context, OperationContract $operation, array $arguments): void
        {
            throw new LogicException('This changed-target policy is never eligible for an execution phase.');
        }
    });
    expect(fn () => app(McpCredentialValidator::class)->withLocked(
        $fixture['context'],
        fn (McpCredentialContext $fresh) => app(McpExecutionGrantValidator::class)->assertResultAuthority($fresh, $operation)
    ))
        ->toThrow(OperationException::class, OperationFailure::StaleProposal->message());
});

it('never falls back to a plain live policy after the reviewed durable policy is removed', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    app()->instance(McpOperationPolicies::class, new McpOperationPolicies());
    McpOAuth::policy('sending.dispatch', fn () => new McpOperationAuthorization([McpAuthorizationTarget::form($fixture['form'])]));
    expect(fn () => app(McpCredentialValidator::class)->withLocked(
        $fixture['context'],
        fn (McpCredentialContext $fresh) => app(McpExecutionGrantValidator::class)->assertResultAuthority($fresh, $operation)
    ))
        ->toThrow(OperationException::class, OperationFailure::NotConfigured->message());
});
