<?php

use App\Models\Mcp\McpApproval;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpOutboxEffect;
use App\Service\Forms\FormDraftChangeService;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthorityPhases;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpExecutionGrantValidator;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\OperationRecordPolicy;
use App\Service\Mcp\Operations\ProjectedOperationOutcome;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementCapabilities;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Support\Facades\DB;
use Tests\Helpers\McpExecutionTestPolicy;
use Tests\Helpers\McpNativeAuthority;
use Tests\Helpers\McpOperationTestAdapter;
use Tests\Helpers\McpOperations;
use Tests\Helpers\McpOAuth;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    $this->probe = McpNativeAuthority::configure();
});

function nativeProjected(array $fixture, string $operation = 'forms.fields.draft', string $key = 'native-projected-0001'): ProjectedOperationOutcome
{
    return app(OperationLedger::class)->startDurableProjected(
        $fixture['context'],
        $operation,
        (object) ['form_id' => $fixture['form']->id, 'value' => 'Native private title'],
        $key,
    );
}

function installHistoricalNativePolicy(): void
{
    app()->instance(McpOperationPolicies::class, new McpOperationPolicies());
    app()->instance(OperationAdapters::class, new OperationAdapters());
    foreach (['forms.fields.draft', 'sending.dispatch'] as $id) {
        app(McpOperationPolicies::class)->register($id, new McpExecutionTestPolicy($id));
        app(OperationAdapters::class)->register(new McpOperationTestAdapter($id));
    }
    foreach (['operations.status', 'operations.result', 'operations.cancel'] as $id) {
        app(McpOperationPolicies::class)->register($id, app(OperationRecordPolicy::class));
    }
}

it('uses real native scope for new and replayed projected admissions while every boot capability stays closed', function () {
    $fixture = McpOperations::fixture(formData: ['visibility' => 'draft']);
    config(['mcp_test.reject_edited_authorization' => true]);
    $outcome = nativeProjected($fixture);
    $operation = McpOperation::findOrFail($outcome->receipt->operation_id);
    $proposal = app(StoredOperation::class)->proposal($operation);
    expect($outcome)->toBeInstanceOf(ProjectedOperationOutcome::class)
        ->and($outcome->receipt->state)->toBe('succeeded')
        ->and($outcome->approval)->toBeNull()
        ->and($outcome->result->recorded_revision)->toBe(2)
        ->and($proposal->entitlementWitness?->profile)->toBe(EntitlementProfile::FormDefinition)
        ->and($operation->execution_authority_version)->toBe(1)
        ->and($operation->executionGrant)->not->toBeNull()
        ->and(app(NativeEntitlementRoots::class)->current())->toBeNull();
    $after = $this->probe->calls;
    $again = nativeProjected($fixture);
    expect($again)->toEqual($outcome)
        ->and($this->probe->calls['prepare'])->toBe(1)
        ->and($this->probe->calls['commit'])->toBe(1)
        ->and($this->probe->calls['authorize'])->toBe($after['authorize'])
        ->and($this->probe->calls['authorize_retained'])->toBeGreaterThan($after['authorize_retained'])
        ->and($this->probe->calls['dispatch'] ?? 0)->toBe(0)
        ->and($fixture['form']->fresh()->definition_revision)->toBe(2)
        ->and(DB::table('mcp_test_commits')->count())->toBe(1);
    foreach (EntitlementProfile::cases() as $profile) {
        expect(app(NativeEntitlementCapabilities::class)->supports($profile))->toBeFalse();
    }
    expect(json_encode($outcome, JSON_THROW_ON_ERROR))->not->toContain('Native private title');
});

it('returns null only for locked uncommitted admission and later projects the genuine approved result', function () {
    $fixture = McpOperations::fixture(formData: ['visibility' => 'draft']);
    $pending = nativeProjected($fixture, 'sending.dispatch');
    expect($pending->receipt->state)->toBe('awaiting_approval')
        ->and($pending->approval)->not->toBeNull()
        ->and($pending->result)->toBeNull()
        ->and(McpOperation::findOrFail($pending->receipt->operation_id)->committed_at)->toBeNull()
        ->and($this->probe->calls['commit'] ?? 0)->toBe(0);
    McpOperations::approve($fixture, (object) ['receipt' => $pending->receipt, 'approval' => $pending->approval])->assertOk();
    $committed = nativeProjected($fixture, 'sending.dispatch');
    expect($committed->result->recorded_revision)->toBe(2)
        ->and($committed->approval)->toBeNull()
        ->and(McpOperation::findOrFail($pending->receipt->operation_id)->committed_at)->not->toBeNull()
        ->and($this->probe->calls['commit'])->toBe(1);
});

it('requires the actual active witness before new native proposal persistence or commit', function (string $fault) {
    $fixture = McpOperations::fixture(formData: ['visibility' => 'draft']);
    config([$fault => true]);
    expect(fn () => nativeProjected($fixture))->toThrow(OperationException::class, OperationFailure::StaleProposal->message())
        ->and(McpOperation::count())->toBe(0)
        ->and(McpApproval::count())->toBe(0)
        ->and(McpOutboxEffect::count())->toBe(0)
        ->and(DB::table('mcp_test_commits')->count())->toBe(0)
        ->and($this->probe->calls['commit'] ?? 0)->toBe(0)
        ->and($fixture['form']->fresh()->definition_revision)->toBe(1);
})->with(['mcp_test.omit_native_witness', 'mcp_test.mix_native_profile']);

it('denies native authority outside its real lifecycle-bound root scope', function () {
    $fixture = McpOperations::fixture(formData: ['visibility' => 'draft']);
    expect(fn () => app(McpGrantAuthorizer::class)->authorize($fixture['context'], 'forms.fields.draft', [
        'form_id' => $fixture['form']->id, 'value' => 'not written',
    ]))->toThrow(OperationException::class, OperationFailure::InvalidState->message())
        ->and($this->probe->calls['authorize'] ?? 0)->toBe(0);
    $called = false;
    app(McpAuthorityPhases::class)->run(
        $fixture['context'],
        'forms.fields.draft',
        ['form_id' => $fixture['form']->id, 'value' => 'not written'],
        McpAuthorityPhase::Direct,
        function ($fresh) use ($fixture, &$called): void {
            $scope = app(NativeEntitlementRoots::class)->active(McpNativeAuthority::readSet($fixture['form']->id));
            $scope->assertUser($fresh->actor()->id);
            app(McpGrantAuthorizer::class)->authorizeDirect($fresh, 'forms.fields.draft', ['form_id' => $fixture['form']->id, 'value' => 'not written']);
            $called = true;
        },
    );
    expect($called)->toBeTrue();
});

it('binds worker phase inputs to the actual granted operation before acquiring unrelated roots', function () {
    $fixture = McpOperations::fixture(formData: ['visibility' => 'draft']);
    $operation = McpOperations::approvedDurable($fixture);
    $context = app(McpExecutionGrantValidator::class)->forOperation($operation);
    $stored = app(StoredOperation::class);
    $arguments = get_object_vars($stored->arguments($operation));
    $proposal = $stored->proposal($operation);
    $calls = $this->probe->calls;
    $callback = static fn () => throw new LogicException('A mismatched worker phase must not invoke its callback.');
    expect(fn () => app(McpAuthorityPhases::class)->run($context, 'forms.fields.draft', $arguments, McpAuthorityPhase::Execution, $callback, $proposal))
        ->toThrow(OperationException::class, OperationFailure::StaleProposal->message())
        ->and(fn () => app(McpAuthorityPhases::class)->run($context, 'sending.dispatch', [...$arguments, 'value' => 'other'], McpAuthorityPhase::Execution, $callback, $proposal))
        ->toThrow(OperationException::class, OperationFailure::StaleProposal->message())
        ->and($this->probe->calls)->toBe($calls);
});

it('clamps the fixed operation horizon to the real native trial cutoff without changing the OAuth fingerprint', function () {
    $fixture = McpOperations::fixture(formData: ['visibility' => 'draft']);
    $cutoff = now()->addSeconds(90)->startOfSecond();
    $customer = $fixture['user']->customer()->create(['paddle_id' => 'native-trial-test', 'trial_ends_at' => $cutoff]);
    $fingerprint = $fixture['context']->authorityFingerprint();
    $outcome = nativeProjected($fixture);
    $operation = McpOperation::findOrFail($outcome->receipt->operation_id);
    expect($operation->expires_at->getTimestamp())->toBe($cutoff->getTimestamp())
        ->and(app(StoredOperation::class)->proposal($operation)->entitlementWitness->deadline()->getTimestamp())->toBe($cutoff->getTimestamp())
        ->and(app(McpCredentialValidator::class)->revalidate($fixture['context'])->authorityFingerprint())->toBe($fingerprint);
    $customer->update(['trial_ends_at' => $cutoff->copy()->addDay()]);
    $customer->update(['trial_ends_at' => $cutoff]);
    expect(app(McpCredentialValidator::class)->revalidate($fixture['context'])->authorityFingerprint())->toBe($fingerprint)
        ->and(fn () => app(OperationLedger::class)->result($fixture['context'], $operation->id))
        ->toThrow(OperationException::class, OperationFailure::StaleProposal->message())
        ->and($operation->fresh()->expires_at->getTimestamp())->toBe($cutoff->getTimestamp());
});

it('keeps status metadata readable after native history changes without granting retained content or calling execution hooks', function () {
    $fixture = McpOperations::fixture(formData: ['visibility' => 'draft']);
    $outcome = nativeProjected($fixture);
    $customer = $fixture['user']->customer()->create(['paddle_id' => 'native-history-test', 'trial_ends_at' => now()->addDay()]);
    $customer->update(['trial_ends_at' => null]);
    $before = $this->probe->calls;
    $receipt = app(OperationLedger::class)->status($fixture['context'], $outcome->receipt->operation_id);
    expect($receipt->state)->toBe('succeeded')
        ->and($this->probe->calls)->toBe($before)
        ->and(fn () => app(OperationLedger::class)->result($fixture['context'], $receipt->operation_id))
        ->toThrow(OperationException::class, OperationFailure::StaleProposal->message());
});

it('retains historical native metadata instead of reapplying the originating mutation policy or rebasing its result', function () {
    $fixture = McpOperations::fixture(formData: ['visibility' => 'draft']);
    config(['mcp_test.reject_edited_authorization' => true]);
    $outcome = nativeProjected($fixture);
    $form = $fixture['form']->fresh();
    app(FormDraftChangeService::class)->apply($fixture['user'], $form, $form->definition_revision, ['title' => 'Later native title']);
    $before = $this->probe->calls['authorize'];
    $result = app(OperationLedger::class)->result($fixture['context'], $outcome->receipt->operation_id);
    expect($fixture['form']->fresh()->definition_revision)->toBe(3)
        ->and($result->result)->toEqual($outcome->result)
        ->and($result->result->recorded_revision)->toBe(2)
        ->and($this->probe->calls['authorize'])->toBe($before)
        ->and($this->probe->calls['commit'])->toBe(1);
});

it('propagates projection failure rather than substituting null or retaining a partially admitted native write', function (bool $replay) {
    $fixture = McpOperations::fixture(formData: ['visibility' => 'draft']);
    if ($replay) {
        nativeProjected($fixture);
    }
    config(['mcp_test.fail_projection' => true]);
    expect(fn () => nativeProjected($fixture))->toThrow(OperationException::class, OperationFailure::PayloadUnavailable->message())
        ->and(McpOperation::count())->toBe($replay ? 1 : 0)
        ->and(DB::table('mcp_test_commits')->count())->toBe($replay ? 1 : 0)
        ->and($fixture['form']->fresh()->definition_revision)->toBe($replay ? 2 : 1);
})->with([false, true]);

it('ANDs current retained disclosure and additional grants before invoking result or authorization lock hooks', function (string $requirement) {
    $fixture = McpOperations::fixture(formData: ['visibility' => 'draft']);
    $outcome = nativeProjected($fixture);
    $before = $this->probe->calls;
    config([$requirement => true]);
    expect(fn () => nativeProjected($fixture))->toThrow(McpOAuthException::class, 'insufficient_scope')
        ->and($this->probe->calls['lock_result'])->toBe($before['lock_result'])
        ->and($this->probe->calls['lock_retained'])->toBe($before['lock_retained'])
        ->and($this->probe->calls['project'])->toBe($before['project'])
        ->and(McpOperation::findOrFail($outcome->receipt->operation_id)->committed_at)->not->toBeNull();
})->with(['mcp_test.current_sensitive', 'mcp_test.current_extra_grant']);

it('passes the verified sealed original requirements to retained hooks instead of reconstructing them from current policy', function () {
    $fixture = McpOperations::fixture(formData: ['visibility' => 'draft']);
    $grants = [...McpOperations::grants(), Grant::SensitiveDataRead->value];
    $fixture['tokens'] = McpOAuth::tokens($fixture['client'], $fixture['browser'], [
        'account_grants' => [],
        'workspaces' => [['workspace_id' => $fixture['workspace']->id, 'grants' => $grants, 'forms' => null]],
    ], ['scope' => 'mcp:use '.implode(' ', $grants)]);
    $fixture['context'] = McpOAuth::context($fixture['tokens']['access_token']);
    config(['mcp_test.original_sensitive' => true, 'mcp_test.original_extra_grant' => true]);
    $outcome = nativeProjected($fixture);
    config(['mcp_test.original_sensitive' => false, 'mcp_test.original_extra_grant' => false]);
    nativeProjected($fixture);
    foreach ($this->probe->requirements as $requirements) {
        expect($requirements->usesSensitiveData)->toBeTrue()
            ->and($requirements->additionalGrants)->toBe([Grant::SensitiveDataRead])
            ->and($requirements->targets[0]->workspaceId)->toBe($fixture['workspace']->id)
            ->and($requirements->targets[0]->formId)->toBe($fixture['form']->id);
    }
    $operation = McpOperation::findOrFail($outcome->receipt->operation_id);
    $before = $this->probe->calls;
    DB::table('mcp_execution_grants')->where('operation_id', $operation->id)->update(['payload_ciphertext' => 'not-an-authentic-sealed-payload']);
    expect(fn () => nativeProjected($fixture))->toThrow(OperationException::class, OperationFailure::PayloadUnavailable->message())
        ->and($this->probe->calls)->toBe($before);
});

it('rejects a mixed persisted native witness before refresh without changing its original digest or bytes', function () {
    $fixture = McpOperations::fixture(formData: ['visibility' => 'draft']);
    $pending = nativeProjected($fixture, 'sending.dispatch');
    $operation = McpOperation::findOrFail($pending->receipt->operation_id);
    $value = app(StoredOperation::class)->proposal($operation)->value();
    $value->entitlement_witness->profile = EntitlementProfile::WorkspaceRead->value;
    $payloads = app(\App\Service\Mcp\Operations\OperationPayloads::class);
    $limit = app(\App\Service\Mcp\Operations\OperationLimits::class)->get('proposal_bytes');
    DB::table('mcp_operations')->where('id', $operation->id)->update([
        'proposal_ciphertext' => $payloads->seal($value, $limit), 'proposal_hash' => $payloads->digest($value, $limit),
    ]);
    $before = $this->probe->calls;
    parse_str(parse_url($pending->approval->url, PHP_URL_FRAGMENT), $fragment);
    McpOAuth::browser($fixture['browser'], 'POST', '/mcp/approvals/'.$pending->approval->approval_id.'/bind', [
        'handoff' => $fragment['handoff'],
    ])->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
    expect($this->probe->calls)->toBe($before)
        ->and(app(StoredOperation::class)->proposal($operation->fresh())->value())->toEqual($value)
        ->and($operation->fresh()->committed_at)->toBeNull();
});

it('rolls back a native write if its real trial boundary is crossed before projection completes', function () {
    $fixture = McpOperations::fixture(formData: ['visibility' => 'draft']);
    $cutoff = now()->addSeconds(60)->startOfSecond();
    $fixture['user']->customer()->create(['paddle_id' => 'native-cutoff-test', 'trial_ends_at' => $cutoff]);
    DB::listen(function ($query) use ($cutoff): void {
        if (str_starts_with($query->sql, 'insert into "mcp_test_commits"')) {
            $this->travelTo($cutoff);
        }
    });
    try {
        expect(fn () => nativeProjected($fixture))->toThrow(OperationException::class, OperationFailure::Expired->message())
            ->and(McpOperation::count())->toBe(0)
            ->and(DB::table('mcp_test_commits')->count())->toBe(0)
            ->and($fixture['form']->fresh()->definition_revision)->toBe(1);
    } finally {
        $this->travelBack();
    }
});

it('rejects pre-witness v0 and v1 approval before target hooks or refresh and never retrofits stored bytes', function (int $version) {
    $fixture = McpOperations::fixture(formData: ['visibility' => 'draft']);
    $nativePolicies = app(McpOperationPolicies::class);
    $nativeAdapters = app(OperationAdapters::class);
    installHistoricalNativePolicy();
    $started = $version === 1 ? McpOperations::startDurable($fixture) : McpOperations::start($fixture);
    $operation = McpOperations::operation($started);
    $bytes = app(StoredOperation::class)->proposal($operation)->value();
    $hash = $operation->proposal_hash;
    $expires = $operation->expires_at->getTimestamp();
    app()->instance(McpOperationPolicies::class, $nativePolicies);
    app()->instance(OperationAdapters::class, $nativeAdapters);
    parse_str(parse_url($started->approval->url, PHP_URL_FRAGMENT), $fragment);
    \Tests\Helpers\McpOAuth::browser($fixture['browser'], 'POST', '/mcp/approvals/'.$started->approval->approval_id.'/bind', [
        'handoff' => $fragment['handoff'],
    ])->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
    $operation->refresh();
    expect($operation->state)->toBe('stale')
        ->and($operation->committed_at)->toBeNull()
        ->and($operation->proposal_hash)->toBe($hash)
        ->and($operation->expires_at->getTimestamp())->toBe($expires)
        ->and(app(StoredOperation::class)->proposal($operation)->value())->toEqual($bytes)
        ->and(property_exists($bytes, 'entitlement_witness'))->toBeFalse()
        ->and($this->probe->calls)->toBe([]);
})->with([0, 1]);
