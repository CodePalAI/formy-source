<?php

use App\Events\Forms\FormSaved;
use App\Models\Forms\Form;
use App\Models\Forms\FormVersion;
use App\Models\Mcp\McpApproval;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpOutboxEffect;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpEntitlementPolicy;
use App\Service\Mcp\Auth\McpExecutionPolicy;
use App\Service\Mcp\Auth\McpRetainedReadPolicy;
use App\Service\Mcp\Authoring\DraftAuthoringPolicy;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Plans\EntitlementProfile;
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

it('discovers one real full-definition target in every phase without model callbacks locks or effects', function () {
    $fixture = McpAuthoring::fixture();
    $policy = app(DraftAuthoringPolicy::class);
    $operations = OperationRegistry::application();
    $changes = [
        'forms.fields.draft' => ['changes' => [['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Later name']]]],
        'forms.settings.draft' => ['changes' => [['setting' => 'set_experience.submit_button_text', 'value' => 'Send later']]],
        'forms.calculations.draft' => ['changes' => [['field_id' => 'total', 'formula' => '{amount} * 3']]],
        'forms.logic.draft' => ['field_ids' => ['name']],
    ];
    $history = FormVersion::count();
    $retrieved = $saved = 0;
    Event::listen('eloquent.retrieved: '.Form::class, function () use (&$retrieved): void {
        $retrieved++;
    });
    Event::listen(FormSaved::class, function () use (&$saved): void {
        $saved++;
    });
    Queue::fake();
    DB::flushQueryLog();
    DB::enableQueryLog();
    try {
        foreach ($changes as $id => $change) {
            $arguments = McpAuthoring::arguments($fixture, $change);
            foreach (McpAuthorityPhase::cases() as $phase) {
                $readSet = $policy->entitlementReadSet($operations->get($id), get_object_vars($arguments), null, $phase);
                expect($readSet->profile)->toBe(EntitlementProfile::FormDefinition)
                    ->and($readSet->workspaceIds)->toBe([$fixture['workspace']->id])
                    ->and($readSet->formWorkspaces)->toBe([$fixture['form']->id => $fixture['workspace']->id]);
            }
        }
        $queries = DB::getQueryLog();
    } finally {
        DB::disableQueryLog();
    }
    expect($queries)->toHaveCount(count($changes) * count(McpAuthorityPhase::cases()));
    foreach ($queries as $query) {
        expect($query['query'])->toContain('select "id", "workspace_id"', 'from "forms"', 'limit 1')
            ->not->toContain('for update', 'for share');
    }
    expect($retrieved)->toBe(0)->and($saved)->toBe(0)
        ->and($policy)->toBeInstanceOf(McpEntitlementPolicy::class)
        ->toBeInstanceOf(McpExecutionPolicy::class)
        ->toBeInstanceOf(McpRetainedReadPolicy::class)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe(0)
        ->and(McpApproval::count())->toBe(0)
        ->and(McpOutboxEffect::count())->toBe(0);
    Queue::assertNothingPushed();
    Http::assertNothingSent();
});

it('uses real historical result identity without refreshing its revision or changing its witness', function () {
    $fixture = McpAuthoring::fixture();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Recorded name']],
    ]]);
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    $proposal = app(StoredOperation::class)->proposal(McpOperations::operation($started));
    $result = McpAuthoring::result($fixture, $started);
    $proposalBytes = JsonValue::canonical($proposal->value());
    $resultBytes = JsonValue::canonical($result);
    $definitions = app(FormDefinitionOperations::class);
    $current = $fixture['form']->fresh();
    $data = $definitions->editableData($current);
    $data['properties'][0]['name'] = 'Later ordinary name';
    $definitions->replace($fixture['user'], $current, $current->definition_revision, $data);

    foreach ([McpAuthorityPhase::Admission, McpAuthorityPhase::Status, McpAuthorityPhase::Result] as $phase) {
        $readSet = app(DraftAuthoringPolicy::class)->entitlementReadSet(
            OperationRegistry::application()->get('forms.fields.draft'),
            get_object_vars($arguments),
            $proposal,
            $phase,
            $result,
        );
        expect($readSet->profile)->toBe(EntitlementProfile::FormDefinition)
            ->and($readSet->formWorkspaces)->toBe([$fixture['form']->id => $fixture['workspace']->id]);
    }
    expect($fixture['form']->fresh()->definition_revision)->toBeGreaterThan($result->data->revision)
        ->and(JsonValue::canonical($proposal->value()))->toBe($proposalBytes)
        ->and(JsonValue::canonical($result))->toBe($resultBytes)
        ->and($proposal->entitlementWitness?->profile)->toBe(EntitlementProfile::FormDefinition);
    Http::assertNothingSent();
});

it('rejects mismatched frozen hints before discovering native roots', function (string $change) {
    $fixture = McpAuthoring::fixture();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Recorded name']],
    ]]);
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    $proposal = app(StoredOperation::class)->proposal(McpOperations::operation($started));
    $result = McpAuthoring::result($fixture, $started);
    if ($change === 'request') {
        $arguments->changes[0]->patch->name = 'Different command';
    } elseif (in_array($change, ['target', 'revision'], true)) {
        $value = json_decode(JsonValue::canonical($proposal->value()), false, 32, JSON_THROW_ON_ERROR);
        $key = $change === 'target' ? 'workspace_id' : 'revision';
        $value->targets[0]->{$key}++;
        $proposal = SemanticProposal::fromValue($value);
    } elseif ($change === 'recorded_form') {
        $result->data->form_id++;
    } elseif ($change === 'recorded_workspace') {
        $result->data->workspace_id++;
    } elseif ($change === 'recorded_key') {
        $result->data->idempotency_key = '01900000-0000-7000-8000-000000000002';
    } else {
        $result->data->unknown = 'Unsupported result field';
    }
    $policy = app(DraftAuthoringPolicy::class);
    $operation = OperationRegistry::application()->get('forms.fields.draft');
    DB::flushQueryLog();
    DB::enableQueryLog();
    try {
        expect(fn () => $policy->entitlementReadSet($operation, get_object_vars($arguments), $proposal, McpAuthorityPhase::Result, $result))
            ->toThrow($change === 'result_shape' ? ContractViolation::class : OperationException::class);
        expect(DB::getQueryLog())->toBe([]);
    } finally {
        DB::disableQueryLog();
    }
    Http::assertNothingSent();
})->with(['request', 'target', 'revision', 'recorded_form', 'recorded_workspace', 'recorded_key', 'result_shape']);

it('does not turn a missing trashed or differently scoped form into a caller-declared root', function (string $change) {
    $fixture = McpAuthoring::fixture();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Not a root']],
    ]]);
    if ($change === 'missing') {
        $arguments->form_id = 9007199254740991;
    } elseif ($change === 'workspace') {
        $arguments->workspace_id = $this->createUserWorkspace($fixture['user'])->id;
    } else {
        $fixture['form']->delete();
    }
    expect(fn () => app(DraftAuthoringPolicy::class)->entitlementReadSet(
        OperationRegistry::application()->get('forms.fields.draft'),
        get_object_vars($arguments),
        null,
        McpAuthorityPhase::Status,
    ))->toThrow(OperationException::class, OperationFailure::NotFound->message());
    Http::assertNothingSent();
})->with(['missing', 'workspace', 'trashed']);

it('does not accept caller-supplied owner or profile roots', function (string $key) {
    $fixture = McpAuthoring::fixture();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Not root authority']],
    ]]);
    $arguments->{$key} = $key === 'owner_ids' ? [$fixture['user']->id] : 'empty';
    expect(fn () => app(DraftAuthoringPolicy::class)->entitlementReadSet(
        OperationRegistry::application()->get('forms.fields.draft'),
        get_object_vars($arguments),
        null,
        McpAuthorityPhase::Admission,
    ))->toThrow(ContractViolation::class);
    Http::assertNothingSent();
})->with(['owner_ids', 'entitlement_profile']);
