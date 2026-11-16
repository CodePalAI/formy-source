<?php

use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpConsent;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpRefreshFamily;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Approvals\ApprovalState;
use App\Service\Mcp\Auth\McpConsentService;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpCredentialReference;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpExecutionContext;
use App\Service\Mcp\Auth\McpExecutionGrantValidator;
use App\Service\Mcp\Auth\McpExecutionGrants;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Auth\McpOAuthConfig;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Operations\EffectExecutors;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationAdapter;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\OperationMaintenance;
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

it('binds a fixed durable proposal before genuine approval and mints only in its commit', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::startDurable($fixture);
    $operation = McpOperations::operation($started);
    $access = McpAccessToken::findOrFail($fixture['context']->tokenId);
    expect($operation->execution_authority_version)->toBe(1)
        ->and($operation->execution_family_revision)->toBe(0)
        ->and($operation->execution_targets_hash)->toMatch('/\A[a-f0-9]{64}\z/')
        ->and($operation->expires_at->gt($access->expires_at))->toBeTrue()
        ->and($operation->approval->expires_at->lte($access->expires_at))->toBeTrue()
        ->and($operation->executionGrant)->toBeNull();
    $deadline = $operation->expires_at;
    $bound = McpOperations::bind($fixture, $started);
    McpOperations::approve($fixture, $started, $bound)->assertOk()->assertJsonPath('state', 'queued');
    $grant = $operation->fresh()->executionGrant;
    expect($grant)->toBeInstanceOf(McpExecutionGrant::class)
        ->and($grant->expires_at->getTimestamp())->toBe($deadline->getTimestamp())
        ->and($grant->source_token_id)->toBe($fixture['context']->tokenId)
        ->and($grant->family_id)->toBe($fixture['context']->familyId)
        ->and($grant->scope_ceiling)->toBe($fixture['context']->scopeCeiling())
        ->and($grant->request_hash)->toBe($operation->request_hash)
        ->and($grant->proposal_hash)->toBe($operation->proposal_hash)
        ->and($grant->binding_hash)->toBe($operation->binding_hash)
        ->and($grant->approval_id)->toBe($bound['approval_id']);
});

it('executes approved work after natural original access expiry without renewing any horizon', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    $grant = $operation->executionGrant;
    $family = McpRefreshFamily::findOrFail($grant->family_id);
    $before = [$family->last_used_at->getTimestamp(), $family->expires_at->getTimestamp(), $grant->expires_at->getTimestamp()];
    $this->travel(301)->seconds();
    expect(fn () => app(McpCredentialValidator::class)->revalidate($fixture['context']))->toThrow(McpOAuthException::class);
    foreach ($operation->effects as $effect) {
        app(OutboxWorker::class)->run($effect->id);
    }
    $family->refresh();
    expect(DB::table('mcp_test_provider_effects')->count())->toBe(2)
        ->and($operation->fresh()->state)->toBe('accepted')
        ->and([$family->last_used_at->getTimestamp(), $family->expires_at->getTimestamp(), $grant->fresh()->expires_at->getTimestamp()])->toBe($before);
});

it('survives ordinary same-scope rotation but not explicit source-access revocation', function () {
    $fixture = McpOperations::fixture();
    $one = McpOperations::approvedDurable($fixture);
    $rotated = McpOAuth::refresh($fixture['client'], $fixture['tokens']['refresh_token'])->assertOk()->json();
    $source = McpAccessToken::findOrFail($fixture['context']->tokenId);
    expect($source->revoked)->toBeTrue()->and($source->explicit_revoked_at)->toBeNull()
        ->and(McpRefreshFamily::findOrFail($fixture['context']->familyId)->authority_revision)->toBe(0);
    $fixture['context'] = McpOAuth::context($rotated['access_token']);
    $two = McpOperations::approvedDurable($fixture, 'operation-key-0002');
    expect(app(McpExecutionGrantValidator::class)->forOperation($one))->toBeInstanceOf(McpExecutionContext::class);
    app(McpRevocationService::class)->accessToken($source->id);
    app(OutboxWorker::class)->run($one->effects()->firstOrFail()->id);
    app(OutboxWorker::class)->run($two->effects()->firstOrFail()->id);
    expect($one->fresh()->state)->toBe('revoked')
        ->and($two->fresh()->executionGrant->revoked_at)->toBeNull()
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(1)
        ->and(McpRefreshFamily::findOrFail($fixture['context']->familyId)->revoked_at)->toBeNull();
    McpOAuth::refresh($fixture['client'], $rotated['refresh_token'])->assertOk();
});

it('retains operation authority independently of expired source-access storage', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    $source = $fixture['context']->tokenId;
    McpOAuth::refresh($fixture['client'], $fixture['tokens']['refresh_token'])->assertOk();
    McpAccessToken::whereKey($source)->delete();
    $this->travel(301)->seconds();
    app(OutboxWorker::class)->run($operation->effects()->firstOrFail()->id);
    expect(DB::table('mcp_test_provider_effects')->count())->toBe(1);
    app(McpRevocationService::class)->accessToken($source);
    app(OutboxWorker::class)->run($operation->effects()->reorder('position', 'desc')->firstOrFail()->id);
    expect($operation->fresh()->executionGrant->revoked_at)->not->toBeNull()
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(1);
});

it('keeps cached source-model revocation idempotent when the original access row has disappeared', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    $source = McpAccessToken::findOrFail($fixture['context']->tokenId);
    McpAccessToken::whereKey($source->id)->delete();
    expect($source->revoke())->toBeTrue()
        ->and($source->exists)->toBeFalse()
        ->and($source->revoked)->toBeTrue()
        ->and($operation->fresh()->executionGrant->revoked_at)->not->toBeNull()
        ->and(fn () => app(McpExecutionGrantValidator::class)->forOperation($operation))->toThrow(\App\Service\Mcp\Operations\OperationException::class);
});

it('fences subsequent phases after explicit family connection replay or scope attenuation', function (string $change) {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    if ($change === 'connection') {
        app(McpRevocationService::class)->connection($fixture['context']->identifiers()['connection_id']);
    } elseif ($change === 'family') {
        app(McpRevocationService::class)->family($fixture['context']->familyId, 'client_revoked');
    } elseif ($change === 'replay') {
        McpOAuth::refresh($fixture['client'], $fixture['tokens']['refresh_token'])->assertOk();
        McpOAuth::refresh($fixture['client'], $fixture['tokens']['refresh_token'])->assertStatus(400);
    } else {
        McpOAuth::refresh($fixture['client'], $fixture['tokens']['refresh_token'], ['scope' => 'mcp:use operations.read'])->assertOk();
        expect(McpRefreshFamily::findOrFail($fixture['context']->familyId)->authority_revision)->toBe(1);
    }
    app(OutboxWorker::class)->run($operation->effects()->firstOrFail()->id);
    expect($operation->fresh()->state)->toBe('revoked')
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(0);
})->with(['connection', 'family', 'replay', 'attenuation']);

it('fences current consent role security and entitlement changes before dispatch', function (string $change) {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    if ($change === 'consent') {
        app(McpConsentService::class)->reduce($fixture['user'], $fixture['context']->identifiers()['connection_id'], 1, [
            'account_grants' => [], 'workspaces' => [[
                'workspace_id' => $fixture['workspace']->id, 'grants' => ['operations.read'], 'forms' => null,
            ]],
        ]);
    } elseif ($change === 'role') {
        DB::table('user_workspace')->where('user_id', $fixture['user']->id)->where('workspace_id', $fixture['workspace']->id)
            ->update(['role' => 'readonly']);
    } elseif ($change === 'password') {
        $fixture['user']->forceFill(['password' => Hash::make('different-private-test-password')])->save();
    } elseif ($change === 'mfa') {
        $fixture['user']->createTwoFactorAuth();
    } else {
        DB::table('mcp_test_entitlements')->where('workspace_id', $fixture['workspace']->id)->update(['entitled' => false, 'revision' => 2]);
    }
    app(OutboxWorker::class)->run($operation->effects()->firstOrFail()->id);
    expect($operation->fresh()->state)->toBe('revoked')
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(0);
})->with(['consent', 'role', 'password', 'mfa', 'entitlement']);

it('rejects a changed entitlement revision even when the current tier still permits the action', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    DB::table('mcp_test_entitlements')->where('workspace_id', $fixture['workspace']->id)->update(['revision' => 2]);
    app(OutboxWorker::class)->run($operation->effects()->firstOrFail()->id);
    expect($operation->fresh()->state)->toBe('stale')
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(0);
});

it('freezes the deadline no later than current consent family idle absolute and configured horizons', function (string $boundary) {
    $this->freezeTime();
    $fixture = McpOperations::fixture();
    $ceiling = now()->addSeconds(600)->toImmutable()->startOfSecond();
    if ($boundary === 'idle') {
        McpRefreshFamily::whereKey($fixture['context']->familyId)->update([
            'last_used_at' => $ceiling->subSeconds(app(McpOAuthConfig::class)->seconds('refresh_idle_seconds')),
        ]);
    } elseif ($boundary === 'family') {
        McpRefreshFamily::whereKey($fixture['context']->familyId)->update(['expires_at' => $ceiling]);
    } elseif ($boundary === 'consent') {
        McpConsent::whereKey($fixture['context']->identifiers()['consent_id'])->update(['expires_at' => $ceiling]);
    } else {
        config(['mcp-operations.execution_seconds' => 600]);
    }
    $operation = McpOperations::approvedDurable($fixture);
    expect($operation->expires_at->lte($ceiling))->toBeTrue();
    $expiry = $operation->expires_at;
    if ($boundary === 'idle') {
        McpOAuth::refresh($fixture['client'], $fixture['tokens']['refresh_token'])->assertOk();
        expect(McpRefreshFamily::findOrFail($fixture['context']->familyId)->last_used_at->addSeconds(app(McpOAuthConfig::class)->seconds('refresh_idle_seconds'))->gt($expiry))->toBeTrue();
    }
    $this->travelTo($expiry);
    app(OutboxWorker::class)->run($operation->effects()->firstOrFail()->id);
    expect($operation->fresh()->state)->toBe('expired')
        ->and($operation->fresh()->expires_at->getTimestamp())->toBe($expiry->getTimestamp())
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(0);
})->with(['idle', 'family', 'consent', 'execution']);

it('never upgrades legacy rows or shares their idempotency scope with durable admission', function () {
    $fixture = McpOperations::fixture();
    $legacy = McpOperations::start($fixture);
    $durable = McpOperations::startDurable($fixture);
    $legacyRecord = McpOperations::operation($legacy);
    expect($legacyRecord->execution_authority_version)->toBe(0)
        ->and($legacyRecord->executionGrant)->toBeNull()
        ->and($legacyRecord->id)->not->toBe($durable->receipt->operation_id)
        ->and($legacyRecord->expires_at->getTimestamp())->toBe(McpAccessToken::findOrFail($fixture['context']->tokenId)->expires_at->getTimestamp());
    expect(fn () => $legacyRecord->forceFill(['execution_authority_version' => 1])->save())->toThrow(OperationException::class);
});

it('does not authenticate HTTP or admit a new operation using a worker policy context', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    $context = app(McpExecutionGrantValidator::class)->forOperation($operation);
    expect($context)->toBeInstanceOf(McpExecutionContext::class)->not->toBeInstanceOf(McpCredentialContext::class)
        ->and(fn () => app(McpGrantAuthorizer::class)->authorizeDirect($context, 'forms.fields.draft', []))->toThrow(TypeError::class)
        ->and(fn () => McpCredentialReference::fromContext($context))->toThrow(TypeError::class)
        ->and($context->authorityFingerprint())->not->toBe($fixture['context']->authorityFingerprint());
    McpOAuth::resource($context->grantId)->assertUnauthorized();
});

it('never falls back to the original live bearer when a v1 grant is missing', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    $operation->executionGrant()->delete();
    app(OutboxWorker::class)->run($operation->effects()->firstOrFail()->id);
    expect($operation->fresh()->state)->toBe('revoked')
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(0);
});

it('rejects durable downgrades even after every added marker and grant row is erased', function (bool $eraseMarkers) {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    $change = ['execution_authority_version' => 0];
    if ($eraseMarkers) {
        $operation->executionGrant()->delete();
        $change += ['execution_family_revision' => null, 'execution_targets_hash' => null];
    }
    DB::table('mcp_operations')->where('id', $operation->id)->update($change);
    app(OutboxWorker::class)->run($operation->effects()->firstOrFail()->id);
    expect($operation->fresh()->state)->toBe('stale')
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(0);
})->with([false, true]);

it('rechecks revocation between a successful claim and the send boundary', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    $worker = app(OutboxWorker::class);
    $effect = $operation->effects()->firstOrFail();
    $claim = $worker->claim($effect->id);
    expect($claim)->not->toBeNull();
    app(McpRevocationService::class)->accessToken($fixture['context']->tokenId);
    expect(fn () => $worker->beginSend($claim))->toThrow(OperationException::class)
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(0)
        ->and($effect->fresh()->send_started_at)->toBeNull();
});

it('rejects changed hashes versions targets and deadlines rather than interpreting a mixed grant', function (array $change) {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    DB::table('mcp_operations')->where('id', $operation->id)->update($change);
    app(OutboxWorker::class)->run($operation->effects()->firstOrFail()->id);
    expect(DB::table('mcp_test_provider_effects')->count())->toBe(0);
})->with([
    [['request_hash' => str_repeat('0', 64)]],
    [['proposal_hash' => str_repeat('0', 64)]],
    [['execution_targets_hash' => str_repeat('0', 64)]],
    [['operation_version' => 2]],
    [['schema_version' => 2]],
    [['execution_authority_version' => 2]],
]);

it('rolls back the grant with a failed genuine approval commit and permits the original retry', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::startDurable($fixture);
    $bound = McpOperations::bind($fixture, $started);
    config(['mcp_test.fail_commit' => true]);
    McpOperations::approve($fixture, $started, $bound)->assertStatus(500);
    expect(McpExecutionGrant::count())->toBe(0)
        ->and(McpOperations::operation($started)->approval->state)->toBe(ApprovalState::Pending)
        ->and(DB::table('mcp_test_commits')->count())->toBe(0);
    config(['mcp_test.fail_commit' => false]);
    McpOperations::approve($fixture, $started, $bound)->assertOk();
    expect(McpExecutionGrant::count())->toBe(1);
});

it('refuses a fabricated consumed state without genuine bound browser verification', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::operation(McpOperations::startDurable($fixture));
    $operation->approval->forceFill(['state' => ApprovalState::Approved, 'consumed_at' => now(), 'decided_at' => now()])->save();
    expect(fn () => DB::transaction(fn () => app(OperationLedger::class)->commit(
        $fixture['context'],
        $operation,
        app(StoredOperation::class)->proposal($operation),
        app(OperationAdapters::class)->get($operation->operation_type),
    )))->toThrow(OperationException::class);
    expect(McpExecutionGrant::count())->toBe(0)->and(DB::table('mcp_test_commits')->count())->toBe(0);
});

it('allows direct no-effect commits but grants no later generic worker authority', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::startDurable($fixture, operation: 'forms.fields.draft');
    $operation = McpOperations::operation($started);
    expect($operation->state)->toBe('succeeded')->and($operation->approval)->toBeNull()
        ->and($operation->executionGrant)->not->toBeNull()->and($operation->effects()->count())->toBe(0)
        ->and(fn () => app(McpExecutionGrantValidator::class)->forOperation($operation))->toThrow(OperationException::class);
});

it('erases grant payloads with the existing operation privacy cutoff', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    app(OperationMaintenance::class)->erase($operation);
    expect($operation->fresh()->executionGrant->payload_ciphertext)->toBeNull()
        ->and($operation->fresh()->executionGrant->revoked_at)->not->toBeNull();
    app(OutboxWorker::class)->run($operation->effects()->firstOrFail()->id);
    expect(DB::table('mcp_test_provider_effects')->count())->toBe(0);
});

it('denies admission when no reviewed closed preview contract is installed', function () {
    $fixture = McpOperations::fixture();
    app()->instance(ApprovalPreviewContracts::class, new ApprovalPreviewContracts());
    expect(fn () => McpOperations::startDurable($fixture))->toThrow(OperationException::class);
    expect(McpOperation::count())->toBe(0)->and(McpExecutionGrant::count())->toBe(0);
});

it('requires explicit worker-policy opt-in independently of valid live authority', function () {
    app()->instance(McpOperationPolicies::class, new McpOperationPolicies());
    McpOAuth::policy('sending.dispatch', static fn () => throw new LogicException('Unreviewed worker policy must not execute.'));
    $fixture = McpOperations::fixture();
    expect(fn () => McpOperations::startDurable($fixture))->toThrow(OperationException::class)
        ->and(McpOperation::count())->toBe(0)
        ->and(McpExecutionGrant::count())->toBe(0);
    expect(fn () => app(McpExecutionGrants::class)->assertAvailable(Mockery::mock(OperationAdapter::class)))
        ->toThrow(OperationException::class);
});

it('rejects nonfinite or excessive execution configuration without admitting work', function (mixed $limit) {
    $fixture = McpOperations::fixture();
    config(['mcp-operations.execution_seconds' => $limit]);
    expect(fn () => McpOperations::startDurable($fixture))->toThrow(OperationException::class)
        ->and(McpOperation::count())->toBe(0);
})->with([[0], [-1], [604801], ['86400'], [null]]);

it('keeps all captured grant horizons immutable at the model boundary', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    foreach (['expires_at', 'consent_expires_at', 'family_expires_at', 'family_idle_expires_at'] as $column) {
        $grant = $operation->executionGrant()->firstOrFail();
        $original = $grant->{$column};
        expect(fn () => $grant->forceFill([$column => $original->addSecond()])->save())->toThrow(OperationException::class)
            ->and($grant->fresh()->{$column}->equalTo($original))->toBeTrue();
    }
});

it('rejects a jointly extended operation and grant deadline without the original bound approval', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    $extended = $operation->expires_at->addSecond();
    DB::table('mcp_operations')->where('id', $operation->id)->update(['expires_at' => $extended]);
    DB::table('mcp_execution_grants')->where('operation_id', $operation->id)->update(['expires_at' => $extended]);
    app(OutboxWorker::class)->run($operation->effects()->firstOrFail()->id);
    expect($operation->fresh()->state)->toBe('stale')
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(0);
});
