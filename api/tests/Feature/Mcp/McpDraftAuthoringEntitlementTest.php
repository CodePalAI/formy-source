<?php

use App\Models\Forms\Form;
use App\Models\Forms\FormVersion;
use App\Models\Mcp\McpApproval;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpOutboxEffect;
use App\Models\User;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthorityPhases;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\ProjectedOperationOutcome;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Schemas\AuthoringSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementCapabilities;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\McpAuthoring;
use Tests\Helpers\McpOperations;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    $this->withExceptionHandling();
    McpAuthoring::configure();
});

function rootedDraftArguments(array $fixture, string $operation): stdClass
{
    return McpAuthoring::arguments($fixture, match ($operation) {
        'forms.fields.draft' => ['changes' => [['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Recorded name']]]],
        'forms.settings.draft' => ['changes' => [['setting' => 'set_experience.submit_button_text', 'value' => 'Send now']]],
        'forms.calculations.draft' => ['changes' => [['field_id' => 'total', 'formula' => '{amount} * 3']]],
        'forms.logic.draft' => ['field_ids' => ['name']],
    });
}

it('captures the genuine active full-definition witness and projects each new and replayed v1 outcome', function (string $id) {
    $fixture = McpAuthoring::fixture();
    $arguments = rootedDraftArguments($fixture, $id);
    $witness = null;
    $outcome = app(McpAuthorityPhases::class)->run(
        $fixture['context'],
        $id,
        get_object_vars($arguments),
        McpAuthorityPhase::Admission,
        function ($context) use ($id, $arguments, &$witness) {
            $witness = app(NativeEntitlementRoots::class)->current()->witness();

            return app(OperationLedger::class)->startDurableProjected($context, $id, $arguments, $arguments->idempotency_key);
        },
    );
    $operation = McpOperation::findOrFail($outcome->receipt->operation_id);
    $proposal = app(StoredOperation::class)->proposal($operation);
    $history = FormVersion::count();
    $bytes = JsonValue::canonical($proposal->value());
    expect($outcome)->toBeInstanceOf(ProjectedOperationOutcome::class)
        ->and($outcome->receipt->state)->toBe('succeeded')
        ->and($outcome->result->operation)->toBe($id)
        ->and($outcome->approval)->toBeNull()
        ->and($proposal->entitlementWitness->equals($witness))->toBeTrue()
        ->and($operation->execution_authority_version)->toBe(1)
        ->and($operation->executionGrant)->not->toBeNull()
        ->and($operation->effects()->count())->toBe(0)
        ->and(app(NativeEntitlementRoots::class)->current())->toBeNull()
        ->and(json_encode($outcome, JSON_THROW_ON_ERROR))->not->toContain('entitlement_witness', 'global_flag_revision');
    $replay = app(OperationLedger::class)->startDurableProjected($fixture['context'], $id, $arguments, $arguments->idempotency_key);
    expect($replay)->toEqual($outcome)
        ->and(JsonValue::canonical(app(StoredOperation::class)->proposal($operation->fresh())->value()))->toBe($bytes)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe(1)
        ->and(McpExecutionGrant::count())->toBe(1);
    foreach (EntitlementProfile::cases() as $profile) {
        expect(app(NativeEntitlementCapabilities::class)->supports($profile))->toBeFalse();
    }
    Http::assertNothingSent();
})->with(AuthoringSchemas::OPERATIONS);

it('rejects unrooted prepare and policy calls instead of manufacturing native authority', function (string $id) {
    $fixture = McpAuthoring::fixture();
    $arguments = rootedDraftArguments($fixture, $id);
    $adapter = app(OperationAdapters::class)->get($id);
    $policy = app(McpOperationPolicies::class)->forOperation($id);
    expect(fn () => $adapter->prepare($fixture['context'], $arguments))->toThrow(EntitlementException::class)
        ->and(fn () => $policy->authorize($fixture['context'], OperationRegistry::application()->get($id), get_object_vars($arguments)))
        ->toThrow(EntitlementException::class)
        ->and(McpOperation::count())->toBe(0);
})->with(AuthoringSchemas::OPERATIONS);

it('never repairs an absent mixed or changed witness during native refresh or commit', function (string $id, string $defect) {
    $fixture = McpAuthoring::fixture();
    $arguments = rootedDraftArguments($fixture, $id);
    $adapter = app(OperationAdapters::class)->get($id);
    $phases = app(McpAuthorityPhases::class);
    $proposal = $phases->run(
        $fixture['context'],
        $id,
        get_object_vars($arguments),
        McpAuthorityPhase::Admission,
        fn ($context) => $adapter->prepare($context, $arguments),
    );
    $value = $proposal->value();
    if ($defect === 'absent') {
        unset($value->entitlement_witness);
    } elseif ($defect === 'mixed') {
        $value->entitlement_witness->profile = EntitlementProfile::WorkspaceRead->value;
    } else {
        $value->entitlement_witness->owners[0]->entitlement_revision++;
    }
    $invalid = SemanticProposal::fromValue($value);
    $bytes = JsonValue::canonical($invalid->value());
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    Queue::fake();
    foreach (['refresh', 'commit'] as $method) {
        expect(fn () => $phases->run(
            $fixture['context'],
            $id,
            get_object_vars($arguments),
            McpAuthorityPhase::Admission,
            fn ($context) => $method === 'refresh'
                ? $adapter->refresh($context, $invalid)
                : $adapter->commit($context, $invalid, '00000000-0000-4000-8000-000000000001'),
        ))->toThrow(OperationException::class, OperationFailure::StaleProposal->message());
    }
    $called = false;
    expect(fn () => $phases->run(
        $fixture['context'],
        $id,
        get_object_vars($arguments),
        McpAuthorityPhase::Approval,
        function () use (&$called) {
            $called = true;
        },
        $invalid,
    ))->toThrow(OperationException::class, OperationFailure::StaleProposal->message())
        ->and($called)->toBeFalse()
        ->and(JsonValue::canonical($invalid->value()))->toBe($bytes)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe(0)
        ->and(McpExecutionGrant::count())->toBe(0)
        ->and(McpApproval::count())->toBe(0);
    Queue::assertNothingPushed();
    Http::assertNothingSent();
})->with(AuthoringSchemas::OPERATIONS)->with(['absent', 'mixed', 'changed']);

it('does not reuse a genuine active scope for another actor or target', function (string $mismatch) {
    $fixture = McpAuthoring::fixture();
    $other = McpAuthoring::fixture();
    $arguments = rootedDraftArguments($fixture, 'forms.fields.draft');
    $otherArguments = $mismatch === 'target' ? rootedDraftArguments($other, 'forms.fields.draft') : $arguments;
    expect(fn () => app(McpAuthorityPhases::class)->run(
        $fixture['context'],
        'forms.fields.draft',
        get_object_vars($arguments),
        McpAuthorityPhase::Admission,
        fn () => app(OperationAdapters::class)->get('forms.fields.draft')->prepare($other['context'], $otherArguments),
    ))->toThrow(OperationException::class, OperationFailure::InvalidState->message())
        ->and(McpOperation::count())->toBe(0)
        ->and($fixture['form']->fresh()->definition_revision)->toBe($fixture['form']->definition_revision)
        ->and($other['form']->fresh()->definition_revision)->toBe($other['form']->definition_revision);
})->with(['actor', 'target']);

it('rejects fresh browser approval after real owner or global ABA history without refreshing the proposal', function (string $writer) {
    $fixture = McpAuthoring::fixture();
    $owner = User::factory()->create();
    $fixture['workspace']->users()->attach($owner, ['role' => 'admin']);
    $subscription = app(AdminSubscriptionService::class)->grantTier($owner, 'pro', 30);
    $unrelated = User::factory()->create();
    FeatureFlags::set($unrelated, 'morning_integration', false);
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['help' => 'Read https://example.test/terms']],
    ]]);
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    $bound = McpOperations::bind($fixture, $started);
    $record = McpOperations::operation($started);
    $hash = $record->proposal_hash;
    $bytes = JsonValue::canonical(app(StoredOperation::class)->proposal($record)->value());
    $fingerprint = $fixture['context']->authorityFingerprint();
    if ($writer === 'owner') {
        $revision = $owner->fresh()->entitlement_revision;
        $subscription->update(['status' => 'canceled']);
        $subscription->update(['status' => 'active']);
        expect($owner->fresh()->entitlement_revision)->toBeGreaterThan($revision)
            ->and($subscription->fresh()->status)->toBe('active');
    } else {
        $revision = DB::table('native_entitlement_policy_state')->value('global_flag_revision');
        FeatureFlags::set($unrelated, 'morning_integration', true);
        FeatureFlags::set($unrelated, 'morning_integration', false);
        expect(DB::table('native_entitlement_policy_state')->value('global_flag_revision'))->toBeGreaterThan($revision);
    }
    expect(app(McpCredentialValidator::class)->revalidate($fixture['context'])->authorityFingerprint())->toBe($fingerprint);
    McpOperations::approve($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
    expect($record->fresh()->state)->toBe('stale')
        ->and($record->fresh()->proposal_hash)->toBe($hash)
        ->and(JsonValue::canonical(app(StoredOperation::class)->proposal($record->fresh())->value()))->toBe($bytes)
        ->and($record->fresh()->committed_at)->toBeNull()
        ->and($record->approval->consumed_at)->toBeNull()
        ->and($fixture['form']->fresh()->definition_revision)->toBe($arguments->expected_revision)
        ->and(McpExecutionGrant::count())->toBe(0)
        ->and(McpOutboxEffect::count())->toBe(0);
    Http::assertNothingSent();
})->with(['owner', 'global']);

it('keeps safe status and receipt-only replay separate from frozen retained content after native history changes', function () {
    $fixture = McpAuthoring::fixture();
    $arguments = rootedDraftArguments($fixture, 'forms.fields.draft');
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    $saved = $fixture['form']->fresh()->getAttributes();
    $hash = McpOperations::operation($started)->proposal_hash;
    $customer = $fixture['user']->customer()->create(['paddle_id' => 'authoring-native-history', 'trial_ends_at' => now()->addDay()]);
    $customer->update(['trial_ends_at' => null]);
    $ledger = app(OperationLedger::class);
    $status = $ledger->status($fixture['context'], $started->receipt->operation_id);
    $metadata = $ledger->startDurable($fixture['context'], 'forms.fields.draft', $arguments, $arguments->idempotency_key);
    expect($status->state)->toBe('succeeded')
        ->and($metadata->receipt)->toEqual($started->receipt)
        ->and(property_exists($metadata, 'result'))->toBeFalse()
        ->and(fn () => McpAuthoring::result($fixture, $started))->toThrow(OperationException::class, OperationFailure::StaleProposal->message())
        ->and(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))->toThrow(OperationException::class, OperationFailure::StaleProposal->message())
        ->and($fixture['form']->fresh()->getAttributes())->toBe($saved)
        ->and(McpOperations::operation($started)->proposal_hash)->toBe($hash);
});

it('clamps native authoring to the genuine trial cutoff and rolls back a save crossing it', function (bool $crossDuringSave) {
    $fixture = McpAuthoring::fixture();
    $cutoff = now()->addSeconds(60)->startOfSecond();
    $fixture['user']->customer()->create(['paddle_id' => 'authoring-native-cutoff', 'trial_ends_at' => $cutoff]);
    $arguments = rootedDraftArguments($fixture, 'forms.fields.draft');
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    $updated = 0;
    if ($crossDuringSave) {
        Event::listen('eloquent.updated: '.Form::class, function (Form $form) use ($fixture, $cutoff, &$updated) {
            if ($form->id === $fixture['form']->id) {
                $updated++;
                $this->travelTo($cutoff);
            }
        });
    }
    Queue::fake();
    try {
        if ($crossDuringSave) {
            expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))
                ->toThrow(OperationException::class, OperationFailure::Expired->message())
                ->and($updated)->toBe(1)
                ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
                ->and(FormVersion::count())->toBe($history)
                ->and(McpOperation::count())->toBe(0)
                ->and(McpExecutionGrant::count())->toBe(0);
            Queue::assertNothingPushed();
        } else {
            $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
            $operation = McpOperations::operation($started);
            $witness = app(StoredOperation::class)->proposal($operation)->entitlementWitness;
            expect($operation->expires_at->getTimestamp())->toBe($cutoff->getTimestamp())
                ->and($operation->executionGrant->expires_at->getTimestamp())->toBe($cutoff->getTimestamp())
                ->and($witness->deadline()->getTimestamp())->toBe($cutoff->getTimestamp());
            $this->travelTo($cutoff);
            expect(fn () => McpAuthoring::result($fixture, $started))->toThrow(OperationException::class)
                ->and($operation->fresh()->expires_at->getTimestamp())->toBe($cutoff->getTimestamp());
        }
    } finally {
        $this->travelBack();
    }
    Http::assertNothingSent();
})->with([false, true]);
