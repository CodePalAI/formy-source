<?php

use App\Models\Forms\Form;
use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthorityPhases;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpEntitlementPolicy;
use App\Service\Mcp\Auth\McpExecutionGrantValidator;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpRetainedReadPolicy;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Lifecycle\FormTrashTool;
use App\Service\Mcp\Lifecycle\FormUnpublishTool;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\RetainedResultAdapter;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementCapabilities;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\Helpers\McpFormLifecycle;
use Tests\Helpers\McpFormUnpublish;
use Tests\Helpers\McpOperations;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

dataset('rooted lifecycle profiles', [
    'trash' => [McpFormLifecycle::class, FormTrashTool::class],
    'draft unpublish' => [McpFormUnpublish::class, FormUnpublishTool::class],
]);

beforeEach(function () {
    McpFormLifecycle::configure();
});

it('admits and projects only genuine witnessed v1 outcomes while keeping both capabilities closed', function (string $helper, string $toolClass) {
    $fixture = $helper::fixture();
    $input = $helper::arguments($fixture);
    $tool = app($toolClass);
    $id = $tool->adapter()->operationId();
    $ledger = app(OperationLedger::class);
    $pending = $ledger->startDurableProjected($fixture['context'], $id, $input, $input->idempotency_key);
    $started = (object) get_object_vars($pending);
    $operation = McpOperations::operation($started);
    $proposal = app(StoredOperation::class)->proposal($operation);
    $witness = $proposal->entitlementWitness->value();
    expect($pending->result)->toBeNull()
        ->and($pending->receipt->state)->toBe('awaiting_approval')
        ->and($operation->execution_authority_version)->toBe(1)
        ->and($tool->policy())->toBeInstanceOf(McpEntitlementPolicy::class)->toBeInstanceOf(McpRetainedReadPolicy::class)
        ->and($tool->adapter())->toBeInstanceOf(RetainedResultAdapter::class)
        ->and($proposal->entitlementWitness->profile)->toBe(EntitlementProfile::FormDefinition)
        ->and($witness->operator_revision)->toBe(DB::table('native_entitlement_policy_state')->where('id', 1)->value('operator_revision'))
        ->and($witness->workspaces[0]->id)->toBe($fixture['workspace']->id)
        ->and($witness->owners[0]->user_id)->toBe($fixture['user']->id)
        ->and($witness->owners[0]->entitlement_revision)->toBe($fixture['user']->fresh()->entitlement_revision)
        ->and(app(NativeEntitlementRoots::class)->current())->toBeNull()
        ->and($tool->ready())->toBeFalse();
    foreach (EntitlementProfile::cases() as $profile) {
        expect(app(NativeEntitlementCapabilities::class)->supports($profile))->toBeFalse();
    }
    $bound = McpOperations::bind($fixture, $started);
    expect(json_encode($bound, JSON_THROW_ON_ERROR))->not->toContain('entitlement_witness', 'operator_revision', 'writer_generation');
    Queue::assertNothingPushed();
    McpOperations::approve($fixture, $started, $bound)->assertOk();
    $recorded = $ledger->result($fixture['context'], $operation->id);
    $after = Form::withTrashed()->findOrFail($fixture['form']->id)->getAttributes();
    Queue::fake();
    $replayed = $ledger->startDurableProjected($fixture['context'], $id, $input, $input->idempotency_key);
    expect($replayed->receipt->operation_id)->toBe($operation->id)
        ->and($replayed->approval)->toBeNull()
        ->and($replayed->result)->toEqual($recorded->result)
        ->and($replayed->result->items[0]->revision)->toBe(2)
        ->and(Form::withTrashed()->findOrFail($fixture['form']->id)->getAttributes())->toBe($after)
        ->and(McpOperation::count())->toBe(1)
        ->and(app(NativeEntitlementRoots::class)->current())->toBeNull()
        ->and(json_encode($replayed, JSON_THROW_ON_ERROR))->not->toContain('entitlement_witness', 'operator_revision', 'writer_generation');
    Queue::assertNothingPushed();
    Http::assertNothingSent();
    Mail::assertNothingOutgoing();
})->with('rooted lifecycle profiles');

it('requires both real native roots and the canonical OAuth lifecycle prefix for pure preparation', function (string $helper, string $toolClass) {
    $fixture = $helper::fixture();
    $input = $helper::arguments($fixture);
    $tool = app($toolClass);
    $adapter = $tool->adapter();
    $id = $adapter->operationId();
    $before = $fixture['form']->fresh()->getAttributes();
    expect(fn () => $adapter->prepare($fixture['context'], $input))
        ->toThrow(OperationException::class, OperationFailure::InvalidState->message());
    expect(fn () => DB::transaction(fn () => $adapter->prepare($fixture['context'], $input)))
        ->toThrow(EntitlementException::class);
    $readSet = $tool->policy()->entitlementReadSet(
        OperationRegistry::application()->get($id),
        get_object_vars($input),
        null,
        McpAuthorityPhase::Direct,
    );
    expect(fn () => app(NativeEntitlementRoots::class)->run(
        $readSet,
        [$fixture['user']->id],
        fn () => $adapter->prepare($fixture['context'], $input),
    ))->toThrow(OperationException::class, OperationFailure::InvalidState->message());
    $proposal = app(McpAuthorityPhases::class)->run(
        $fixture['context'],
        $id,
        get_object_vars($input),
        McpAuthorityPhase::Direct,
        function (McpCredentialContext $fresh) use ($adapter, $id, $input): SemanticProposal {
            app(McpGrantAuthorizer::class)->authorize($fresh, $id, get_object_vars($input));

            return $adapter->prepare($fresh, $input);
        },
    );
    expect($proposal->entitlementWitness->profile)->toBe(EntitlementProfile::FormDefinition)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(McpOperation::count())->toBe(0)
        ->and(app(NativeEntitlementRoots::class)->current())->toBeNull();
    Queue::assertNothingPushed();
    Http::assertNothingSent();
    Mail::assertNothingOutgoing();
})->with('rooted lifecycle profiles');

it('rejects v0 admission and refuses to refresh an unwitnessed proposal even inside genuine current roots', function (string $helper, string $toolClass) {
    $fixture = $helper::fixture();
    $input = $helper::arguments($fixture);
    $adapter = app($toolClass)->adapter();
    $id = $adapter->operationId();
    expect(fn () => app(OperationLedger::class)->start($fixture['context'], $id, $input, $input->idempotency_key))
        ->toThrow(OperationException::class, OperationFailure::NotConfigured->message())
        ->and(McpOperation::count())->toBe(0);
    $started = $helper::start($fixture, $input);
    $operation = McpOperations::operation($started);
    $before = $operation->getAttributes();
    $legacy = app(StoredOperation::class)->proposal($operation)->value();
    unset($legacy->entitlement_witness);
    $legacy = SemanticProposal::fromValue($legacy);
    expect(fn () => app(McpAuthorityPhases::class)->run(
        $fixture['context'],
        $id,
        get_object_vars($input),
        McpAuthorityPhase::Direct,
        fn (McpCredentialContext $fresh) => $adapter->refresh($fresh, $legacy),
    ))->toThrow(OperationException::class, OperationFailure::StaleProposal->message())
        ->and($legacy->entitlementWitness)->toBeNull()
        ->and($operation->fresh()->getAttributes())->toBe($before)
        ->and($fixture['form']->fresh()->definition_revision)->toBe(1);
    Queue::assertNothingPushed();
})->with('rooted lifecycle profiles');

it('rejects mismatched frozen target identities before discovering another root set', function (string $helper, string $toolClass, string $change) {
    $fixture = $helper::fixture();
    $input = $helper::arguments($fixture);
    $started = $helper::start($fixture, $input);
    $operation = McpOperations::operation($started);
    $proposal = app(StoredOperation::class)->proposal($operation);
    $value = json_decode(JsonValue::canonical($proposal->value()), false, flags: JSON_THROW_ON_ERROR);
    if ($change === 'workspace') {
        $value->targets[0]->workspace_id++;
    } elseif ($change === 'form') {
        $value->targets[0]->id++;
    } else {
        $value->targets[] = clone $value->targets[0];
        $value->targets[1]->id++;
    }
    $tool = app($toolClass);
    expect(fn () => $tool->policy()->entitlementReadSet(
        OperationRegistry::application()->get($tool->adapter()->operationId()),
        get_object_vars($input),
        SemanticProposal::fromValue($value),
        McpAuthorityPhase::Approval,
    ))->toThrow(OperationException::class, OperationFailure::StaleProposal->message())
        ->and(app(NativeEntitlementRoots::class)->current())->toBeNull()
        ->and(app(StoredOperation::class)->proposal($operation->fresh())->value())->toEqual($proposal->value())
        ->and($operation->fresh()->committed_at)->toBeNull();
})->with('rooted lifecycle profiles')->with(['workspace', 'form', 'extra']);

it('rejects non-actor owner history ABA at approval and retained entry without changing form revisions or OAuth history', function (string $helper, string $toolClass, string $entry) {
    $fixture = $helper::fixture();
    $owner = $this->createUser();
    $fixture['workspace']->users()->attach($owner, ['role' => 'admin']);
    $cutoff = now()->toImmutable()->addHours(2);
    $customer = $owner->customer()->create(['paddle_id' => 'lifecycle-'.Str::uuid(), 'trial_ends_at' => $cutoff]);
    $input = $helper::arguments($fixture);
    $started = $helper::start($fixture, $input);
    $bound = McpOperations::bind($fixture, $started);
    if ($entry !== 'approval') {
        McpOperations::approve($fixture, $started, $bound)->assertOk();
    }
    $operation = McpOperations::operation($started);
    $proposalBytes = $operation->proposal_ciphertext;
    $before = Form::withTrashed()->findOrFail($fixture['form']->id)->getAttributes();
    $ownerRevision = $owner->fresh()->entitlement_revision;
    $customer->update(['trial_ends_at' => $cutoff->addDay()]);
    $customer->update(['trial_ends_at' => $cutoff]);
    expect($owner->fresh()->entitlement_revision)->toBe($ownerRevision + 2)
        ->and(app(McpCredentialValidator::class)->revalidate($fixture['context'])->authorityFingerprint())
        ->toBe($fixture['context']->authorityFingerprint());
    Queue::fake();
    if ($entry === 'approval') {
        McpOperations::approve($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
        expect($operation->fresh()->committed_at)->toBeNull()
            ->and($operation->fresh()->approval->consumed_at)->toBeNull()
            ->and($operation->fresh()->executionGrant)->toBeNull();
    } else {
        $ledger = app(OperationLedger::class);
        expect(fn () => $entry === 'result'
            ? $ledger->result($fixture['context'], $operation->id)
            : $ledger->startDurableProjected($fixture['context'], app($toolClass)->adapter()->operationId(), $input, $input->idempotency_key))
            ->toThrow(OperationException::class, OperationFailure::StaleProposal->message());
    }
    expect(app(OperationLedger::class)->status($fixture['context'], $operation->id)->state)
        ->toBe($entry === 'approval' ? 'stale' : 'succeeded')
        ->and($operation->fresh()->proposal_ciphertext)->toBe($proposalBytes)
        ->and(Form::withTrashed()->findOrFail($fixture['form']->id)->getAttributes())->toBe($before);
    Queue::assertNothingPushed();
    Http::assertNothingSent();
    Mail::assertNothingOutgoing();
})->with('rooted lifecycle profiles')->with(['approval', 'result', 'replay']);

it('clamps genuine approval to the native trial deadline and never refreshes it at expiry', function (string $helper, string $toolClass) {
    $fixture = $helper::fixture();
    $cutoff = now()->toImmutable()->addMinute()->startOfSecond();
    $fixture['user']->customer()->create(['paddle_id' => 'lifecycle-'.Str::uuid(), 'trial_ends_at' => $cutoff]);
    $started = $helper::start($fixture, $helper::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    $operation = McpOperations::operation($started);
    $proposal = app(StoredOperation::class)->proposal($operation);
    expect($proposal->entitlementWitness->deadline()->getTimestamp())->toBe($cutoff->getTimestamp())
        ->and($operation->expires_at->getTimestamp())->toBe($cutoff->getTimestamp());
    try {
        $this->travelTo($cutoff);
        McpOperations::approve($fixture, $started, $bound)->assertStatus(410)->assertJsonPath('error', 'approval_expired');
        expect($operation->fresh()->committed_at)->toBeNull()
            ->and($operation->fresh()->approval->consumed_at)->toBeNull()
            ->and($operation->fresh()->expires_at->getTimestamp())->toBe($cutoff->getTimestamp())
            ->and(app(StoredOperation::class)->proposal($operation->fresh())->value())->toEqual($proposal->value())
            ->and($fixture['form']->fresh()->definition_revision)->toBe(1);
        Queue::assertNothingPushed();
    } finally {
        $this->travelBack();
    }
})->with('rooted lifecycle profiles');

it('retains original sealed fields AND current native fields without reapplying the old mutation', function (string $helper, string $toolClass) {
    $fixture = $helper::fixture(formAttributes: ['properties' => [['id' => 'original', 'type' => 'text', 'name' => 'Original']]]);
    $input = $helper::arguments($fixture);
    $started = $helper::start($fixture, $input);
    McpOperations::approve($fixture, $started)->assertOk();
    $operation = McpOperations::operation($started);
    $ledger = app(OperationLedger::class);
    $original = $ledger->result($fixture['context'], $operation->id)->result;
    $form = Form::withTrashed()->findOrFail($fixture['form']->id);
    if ($form->trashed()) {
        $form->restore();
    }
    $form->update([
        'title' => 'Later native definition',
        'properties' => [['id' => 'current', 'type' => 'text', 'name' => 'Current']],
        'removed_properties' => [['id' => 'original', 'type' => 'text', 'name' => 'Original']],
    ]);
    $before = $form->fresh()->getAttributes();
    $proposal = app(StoredOperation::class)->proposal($operation);
    $tool = app($toolClass);
    $id = $tool->adapter()->operationId();
    $current = app(McpAuthorityPhases::class)->run(
        $fixture['context'],
        $id,
        get_object_vars($input),
        McpAuthorityPhase::Result,
        function (McpCredentialContext $fresh) use ($tool, $id, $input, $operation, $proposal, $original) {
            $requirements = app(McpExecutionGrantValidator::class)->retainedRequirements($fresh, $operation);
            expect($requirements->targets[0]->fieldIds)->toBe(['original']);

            return $tool->policy()->authorizeRetained(
                $fresh,
                OperationRegistry::application()->get($id),
                get_object_vars($input),
                $proposal,
                $original,
                $requirements,
            );
        },
        $proposal,
        $original,
    );
    expect($current->targets[0]->fieldIds)->toBe(['current', 'original'])
        ->and($ledger->startDurableProjected($fixture['context'], $id, $input, $input->idempotency_key)->result)->toEqual($original)
        ->and($form->fresh()->getAttributes())->toBe($before);
})->with('rooted lifecycle profiles');

it('allows only fresh metadata after an unpublished target is deleted', function () {
    $fixture = McpFormUnpublish::fixture();
    $started = McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture));
    McpOperations::approve($fixture, $started)->assertOk();
    $fixture['form']->fresh()->delete();
    expect(app(OperationLedger::class)->status($fixture['context'], $started->receipt->operation_id)->state)->toBe('succeeded')
        ->and(fn () => app(OperationLedger::class)->result($fixture['context'], $started->receipt->operation_id))
        ->toThrow(McpOAuthException::class, 'access_denied');
});

it('rejects a regressed native revision for its own retained trash outcome', function () {
    $fixture = McpFormLifecycle::fixture();
    $input = McpFormLifecycle::arguments($fixture);
    $started = McpFormLifecycle::start($fixture, $input);
    McpOperations::approve($fixture, $started)->assertOk();
    DB::table('forms')->where('id', $fixture['form']->id)->update(['definition_revision' => 1]);
    expect(fn () => app(OperationLedger::class)->result($fixture['context'], $started->receipt->operation_id))
        ->toThrow(McpOAuthException::class, 'access_denied')
        ->and(fn () => app(OperationLedger::class)->startDurableProjected(
            $fixture['context'],
            'forms.trash',
            $input,
            $input->idempotency_key,
        ))->toThrow(McpOAuthException::class, 'access_denied');
});
