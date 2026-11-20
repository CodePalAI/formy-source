<?php

use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpExecutionGrant;
use App\Service\Forms\FormVersionSnapshotter;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Lifecycle\FormTrashAdapter;
use App\Service\Mcp\Lifecycle\FormTrashTool;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\FormsLifecycle\TrashSchemas;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\McpFormLifecycle;
use Tests\Helpers\McpOperations;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    McpFormLifecycle::configure();
    Storage::fake('journey');
});

it('keeps exposure stateless closed and gated on the remaining production prerequisites', function () {
    $fixture = McpFormLifecycle::fixture();
    $tool = app(FormTrashTool::class);
    expect($tool->adapter())->toBe($tool->adapter())
        ->and($tool->policy())->toBe($tool->policy())
        ->and($tool->adapter()->operationId())->toBe(TrashSchemas::OPERATION)
        ->and($tool->resultSchema())->toEqual(TrashSchemas::result())
        ->and($tool->discoverable($fixture['context']))->toBeTrue()
        ->and($tool->ready())->toBeFalse()
        ->and(McpOperation::query()->count())->toBe(0);
});

it('does not advertise trash under finite field authority or without operation-read grants', function (bool $limitedFields) {
    $fields = $limitedFields ? fn (Form $form) => array_column($form->properties, 'id') : null;
    $fixture = McpFormLifecycle::fixture($fields, operationRead: $limitedFields);
    expect(app(FormTrashTool::class)->discoverable($fixture['context']))->toBeFalse()
        ->and(McpOperation::query()->count())->toBe(0);
})->with([true, false]);

it('rechecks native membership for discovery instead of trusting the old consent role', function () {
    $fixture = McpFormLifecycle::fixture();
    $tool = app(FormTrashTool::class);
    expect($tool->discoverable($fixture['context']))->toBeTrue();
    $fixture['workspace']->users()->updateExistingPivot($fixture['user']->id, ['role' => 'readonly']);
    expect($tool->discoverable($fixture['context']))->toBeFalse()
        ->and(McpOperation::query()->count())->toBe(0);
});

it('prepares a pure closed native trash preview without mutating or dispatching work', function () {
    $fixture = McpFormLifecycle::fixture();
    $arguments = McpFormLifecycle::arguments($fixture);
    $before = $fixture['form']->fresh()->getAttributes();
    $started = McpFormLifecycle::start($fixture, $arguments);
    $bound = McpOperations::bind($fixture, $started);

    expect($started->receipt->state)->toBe('awaiting_approval')
        ->and($bound['preview']['kind'])->toBe('form_lifecycle')
        ->and($bound['preview']['operation_type'])->toBe('forms.trash')
        ->and($bound['preview']['targets'][0]['expected_revision'])->toBe(1)
        ->and($bound['preview']['targets'][0]['transition'])->toBe('trash')
        ->and($bound['preview']['counts'])->toBe(['changes' => 1, 'targets' => 1, 'unchanged' => 0])
        ->and($bound['effect'])->toBe('not_executed')
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before);
    Http::assertNothingSent();
    Queue::assertNothingPushed();
});

it('consumes genuine fresh approval and commits the native trash revision with its durable result', function () {
    $fixture = McpFormLifecycle::fixture();
    app(FormVersionSnapshotter::class)->snapshot($fixture['form'], $fixture['user']->id);
    $versions = $fixture['form']->versions()->pluck('id')->all();
    $started = McpFormLifecycle::start($fixture, McpFormLifecycle::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    McpOperations::approve($fixture, $started, $bound)->assertOk()->assertJsonPath('state', 'succeeded');
    $operation = McpOperations::operation($started);
    $form = Form::withTrashed()->findOrFail($fixture['form']->id);
    $result = app(OperationLedger::class)->result($fixture['context'], $operation->id);

    expect($form->trashed())->toBeTrue()
        ->and($form->definition_revision)->toBe(2)
        ->and($form->versions()->pluck('id')->all())->toBe($versions)
        ->and($operation->approval->consumed_at)->not->toBeNull()
        ->and($operation->execution_authority_version)->toBe(1)
        ->and(McpExecutionGrant::query()->where('operation_id', $operation->id)->count())->toBe(1)
        ->and($operation->effects()->count())->toBe(0)
        ->and(DB::table('journey_blob_deletions')->count())->toBe(0)
        ->and($result->result->items[0]->outcome)->toBe('trashed')
        ->and($result->result->items[0]->revision)->toBe(2)
        ->and($result->result->items[0]->etag)->toBe('"form-'.$form->id.'-v2"')
        ->and(get_object_vars($result->result->items[0]))->not->toHaveKeys(['properties', 'password', 'title']);
    Queue::assertNothingPushed();
    Http::assertNothingSent();
});

it('leaves journey rows and storage untouched when their erasure was not modeled', function () {
    $fixture = McpFormLifecycle::fixture();
    $visit = McpFormLifecycle::journey($fixture['form']);
    $key = $visit->segments()->firstOrFail()->storage_key;

    expect(fn () => McpFormLifecycle::start($fixture, McpFormLifecycle::arguments($fixture)))
        ->toThrow(OperationException::class, OperationFailure::NotConfigured->message());
    expect(McpOperation::query()->count())->toBe(0)
        ->and($visit->fresh())->not->toBeNull()
        ->and($visit->segments()->count())->toBe(1)
        ->and(DB::table('journey_blob_deletions')->count())->toBe(0)
        ->and($fixture['form']->fresh()->trashed())->toBeFalse();
    Storage::disk('journey')->assertExists($key);
});

it('invalidates an approval if new journey data appears without a definition revision change', function () {
    $fixture = McpFormLifecycle::fixture();
    $started = McpFormLifecycle::start($fixture, McpFormLifecycle::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    $visit = McpFormLifecycle::journey($fixture['form']);
    $key = $visit->segments()->firstOrFail()->storage_key;
    expect($fixture['form']->fresh()->definition_revision)->toBe(1);
    McpOperations::approve($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'stale_proposal');

    expect(McpOperations::operation($started)->state)->toBe('stale')
        ->and($fixture['form']->fresh()->trashed())->toBeFalse()
        ->and(DB::table('journey_blob_deletions')->count())->toBe(0)
        ->and($visit->fresh())->not->toBeNull();
    Storage::disk('journey')->assertExists($key);
});

it('does not disable integrations through an unmodeled native cascade', function () {
    $fixture = McpFormLifecycle::fixture();
    $integration = FormIntegration::factory()->create(['form_id' => $fixture['form']->id]);
    expect(fn () => McpFormLifecycle::start($fixture, McpFormLifecycle::arguments($fixture)))
        ->toThrow(OperationException::class, OperationFailure::NotConfigured->message());
    expect($integration->fresh()->trashed())->toBeFalse()
        ->and($fixture['form']->fresh()->trashed())->toBeFalse()
        ->and(McpOperation::query()->count())->toBe(0);
});

it('invalidates a prior approval when an unversioned integration dependency is added', function () {
    $fixture = McpFormLifecycle::fixture();
    $started = McpFormLifecycle::start($fixture, McpFormLifecycle::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    $integration = FormIntegration::factory()->create(['form_id' => $fixture['form']->id]);
    expect($fixture['form']->fresh()->definition_revision)->toBe(1);
    McpOperations::approve($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
    expect($integration->fresh()->trashed())->toBeFalse()
        ->and($fixture['form']->fresh()->trashed())->toBeFalse()
        ->and(McpOperations::operation($started)->state)->toBe('stale');
});

it('does not repeat deletion when a successful operation is replayed after a native restore', function () {
    $fixture = McpFormLifecycle::fixture();
    $arguments = McpFormLifecycle::arguments($fixture);
    $started = McpFormLifecycle::start($fixture, $arguments);
    McpOperations::approve($fixture, $started)->assertOk();
    $form = Form::withTrashed()->findOrFail($fixture['form']->id);
    $form->restore();
    expect($form->definition_revision)->toBe(3);
    $replayed = McpFormLifecycle::start($fixture, $arguments);
    $result = app(OperationLedger::class)->result($fixture['context'], $started->receipt->operation_id);
    expect($replayed->receipt->operation_id)->toBe($started->receipt->operation_id)
        ->and($result->result->items[0]->revision)->toBe(2)
        ->and($result->result->items[0]->outcome)->toBe('trashed')
        ->and($form->fresh()->trashed())->toBeFalse()
        ->and($form->fresh()->definition_revision)->toBe(3);
});

it('replays the original success after its own deletion changed the target revision', function () {
    $fixture = McpFormLifecycle::fixture();
    $arguments = McpFormLifecycle::arguments($fixture);
    $started = McpFormLifecycle::start($fixture, $arguments);
    McpOperations::approve($fixture, $started)->assertOk();
    $first = Form::withTrashed()->findOrFail($fixture['form']->id)->getAttributes();
    $replay = McpFormLifecycle::start($fixture, $arguments);

    expect($replay->receipt->operation_id)->toBe($started->receipt->operation_id)
        ->and($replay->receipt->state)->toBe('succeeded')
        ->and($replay->approval)->toBeNull()
        ->and(McpOperation::query()->count())->toBe(1)
        ->and(Form::withTrashed()->findOrFail($fixture['form']->id)->getAttributes())->toBe($first);
});

it('returns an explicit approved no-op without repeating a trash cascade', function () {
    $fixture = McpFormLifecycle::fixture();
    $started = McpFormLifecycle::start($fixture, McpFormLifecycle::arguments($fixture));
    McpOperations::approve($fixture, $started)->assertOk();
    $fixture['form'] = Form::withTrashed()->findOrFail($fixture['form']->id);
    $before = $fixture['form']->getAttributes();
    $again = McpFormLifecycle::start($fixture, McpFormLifecycle::arguments($fixture));
    $bound = McpOperations::bind($fixture, $again);

    expect($bound['preview']['targets'][0]['transition'])->toBe('no_op')
        ->and($bound['preview']['consequences'])->toBe(['no_change']);
    McpOperations::approve($fixture, $again, $bound)->assertOk();
    $result = app(OperationLedger::class)->result($fixture['context'], $again->receipt->operation_id);
    expect($result->result->items[0]->outcome)->toBe('already_trashed')
        ->and($result->result->items[0]->revision)->toBe(2)
        ->and(Form::withTrashed()->findOrFail($fixture['form']->id)->getAttributes())->toBe($before);
});

it('rejects a native edit committed after preview without deleting any frozen target', function () {
    $fixture = McpFormLifecycle::fixture();
    $second = $this->createForm($fixture['user'], $fixture['workspace'], ['visibility' => 'draft']);
    $arguments = McpFormLifecycle::arguments($fixture, [
        'variant' => 'trash',
        'targets' => [
            (object) ['form_id' => $second->id, 'expected_revision' => 1],
            (object) ['form_id' => $fixture['form']->id, 'expected_revision' => 1],
        ],
    ]);
    $started = McpFormLifecycle::start($fixture, $arguments);
    $bound = McpOperations::bind($fixture, $started);
    $second->update(['title' => 'Newer native definition']);
    McpOperations::approve($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'stale_proposal');

    expect(McpOperations::operation($started)->state)->toBe('stale')
        ->and($fixture['form']->fresh()->trashed())->toBeFalse()
        ->and($fixture['form']->fresh()->definition_revision)->toBe(1)
        ->and($second->fresh()->trashed())->toBeFalse()
        ->and($second->fresh()->definition_revision)->toBe(2);
});

it('requires explicit whole-form authority rather than expanding a finite field selection', function () {
    $fixture = McpFormLifecycle::fixture(fn (Form $form) => array_column($form->properties, 'id'));
    expect(fn () => McpFormLifecycle::start($fixture, McpFormLifecycle::arguments($fixture)))
        ->toThrow(McpOAuthException::class);
    expect(McpOperation::query()->count())->toBe(0)
        ->and($fixture['form']->fresh()->trashed())->toBeFalse();
});

it('requires target-bound operation-read authority before admitting a mutation', function () {
    $fixture = McpFormLifecycle::fixture(operationRead: false);
    expect(fn () => McpFormLifecycle::start($fixture, McpFormLifecycle::arguments($fixture)))
        ->toThrow(McpOAuthException::class, 'insufficient_scope');
    expect(McpOperation::query()->count())->toBe(0)
        ->and($fixture['form']->fresh()->trashed())->toBeFalse();
});

it('does not expose a colleagues trash through a new no-op preview', function (bool $currentRevision) {
    $fixture = McpFormLifecycle::fixture();
    $colleague = $this->createUser();
    $form = $this->createForm($colleague, $fixture['workspace'], ['visibility' => 'draft']);
    $form->delete();
    $arguments = McpFormLifecycle::arguments($fixture, [
        'targets' => [(object) ['form_id' => $form->id, 'expected_revision' => $currentRevision ? $form->definition_revision : 1]],
    ]);
    expect(fn () => McpFormLifecycle::start($fixture, $arguments))->toThrow(McpOAuthException::class, 'access_denied');
    expect(McpOperation::query()->count())->toBe(0);
})->with([true, false]);

it('can replay its own authorized deletion of a colleagues originally non-trashed form', function () {
    $fixture = McpFormLifecycle::fixture();
    $colleague = $this->createUser();
    $form = $this->createForm($colleague, $fixture['workspace'], ['visibility' => 'draft']);
    $arguments = McpFormLifecycle::arguments($fixture, [
        'targets' => [(object) ['form_id' => $form->id, 'expected_revision' => 1]],
    ]);
    $started = McpFormLifecycle::start($fixture, $arguments);
    McpOperations::approve($fixture, $started)->assertOk();
    $replay = McpFormLifecycle::start($fixture, $arguments);
    expect($replay->receipt->operation_id)->toBe($started->receipt->operation_id)
        ->and($replay->receipt->state)->toBe('succeeded');
});

it('retains native automation field locks for whole-form deletion', function () {
    $fixture = McpFormLifecycle::fixture();
    $fixture['form']->update(['properties' => [['id' => 'locked-field', 'type' => 'text', 'name' => 'Locked', 'ai_locked' => true]]]);
    expect(fn () => McpFormLifecycle::start($fixture, McpFormLifecycle::arguments($fixture)))
        ->toThrow(OperationException::class, OperationFailure::Forbidden->message());
    expect(McpOperation::query()->count())->toBe(0);
});

it('uses the same concealed failure for a foreign and a nonexistent target', function () {
    $fixture = McpFormLifecycle::fixture();
    $outsider = $this->createUser();
    $outsideWorkspace = $this->createUserWorkspace($outsider);
    $outside = $this->createForm($outsider, $outsideWorkspace);
    foreach ([$outside->id, 9007199254740000] as $id) {
        $arguments = McpFormLifecycle::arguments($fixture, [
            'targets' => [(object) ['form_id' => $id, 'expected_revision' => 999]],
        ]);
        expect(fn () => McpFormLifecycle::start($fixture, $arguments))->toThrow(McpOAuthException::class, 'access_denied');
    }
    expect(McpOperation::query()->count())->toBe(0);
});

it('refuses stale initial revisions before admitting an approval or mutation', function () {
    $fixture = McpFormLifecycle::fixture();
    $arguments = McpFormLifecycle::arguments($fixture);
    $fixture['form']->update(['title' => 'New current version']);
    expect(fn () => McpFormLifecycle::start($fixture, $arguments))
        ->toThrow(OperationException::class, OperationFailure::StaleProposal->message());
    expect(McpOperation::query()->count())->toBe(0);
});

it('does not reuse a previous approval after the connection was revoked', function () {
    $fixture = McpFormLifecycle::fixture();
    $started = McpFormLifecycle::start($fixture, McpFormLifecycle::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    app(McpRevocationService::class)->connection($fixture['tokens']['connection_id']);
    McpOperations::approve($fixture, $started, $bound)->assertForbidden();
    expect($fixture['form']->fresh()->trashed())->toBeFalse();
});

it('rolls back the entire native selection and approval consumption on a late domain failure', function () {
    $fixture = McpFormLifecycle::fixture();
    $second = $this->createForm($fixture['user'], $fixture['workspace'], ['visibility' => 'draft']);
    $started = McpFormLifecycle::start($fixture, McpFormLifecycle::arguments($fixture, [
        'variant' => 'trash',
        'targets' => [
            (object) ['form_id' => $fixture['form']->id, 'expected_revision' => 1],
            (object) ['form_id' => $second->id, 'expected_revision' => 1],
        ],
    ]));
    $bound = McpOperations::bind($fixture, $started);
    Form::deleting(function (Form $form) use ($second): void {
        if ($form->id === $second->id) {
            throw new RuntimeException('test-only native failure');
        }
    });
    McpOperations::approve($fixture, $started, $bound)->assertStatus(500)->assertDontSee('test-only native failure', false);

    expect($fixture['form']->fresh()->trashed())->toBeFalse()
        ->and($second->fresh()->trashed())->toBeFalse()
        ->and(McpOperations::operation($started)->approval->consumed_at)->toBeNull()
        ->and(McpOperations::operation($started)->committed_at)->toBeNull();
});

it('requires genuine fresh password verification before its native callback', function () {
    $fixture = McpFormLifecycle::fixture();
    $started = McpFormLifecycle::start($fixture, McpFormLifecycle::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    \Tests\Helpers\McpOAuth::browser($fixture['browser'], 'POST', '/mcp/approvals/'.$bound['approval_id'].'/decision', [
        'decision' => 'approve', 'decision_token' => $bound['decision_token'], 'password' => 'incorrect',
    ])->assertForbidden()->assertJsonPath('error', 'reauthentication_required');
    expect($fixture['form']->fresh()->trashed())->toBeFalse();
});

it('rejects missing malformed and unknown input semantics without persistence', function ($revision) {
    $fixture = McpFormLifecycle::fixture();
    $arguments = McpFormLifecycle::arguments($fixture);
    $arguments->targets[0]->expected_revision = $revision;
    expect(fn () => McpFormLifecycle::start($fixture, $arguments))->toThrow(ContractViolation::class);
    expect(McpOperation::query()->count())->toBe(0);
})->with([null, 0, -1, true, 1.0, '1', 9007199254740992]);

it('binds numeric field identities without losing their string representation', function () {
    $fixture = McpFormLifecycle::fixture();
    $fixture['form']->update(['properties' => [['id' => '100', 'type' => 'text', 'name' => 'Numeric ID']]]);
    $started = McpFormLifecycle::start($fixture, McpFormLifecycle::arguments($fixture));
    $proposal = app(StoredOperation::class)->proposal(McpOperations::operation($started));
    expect($proposal->fields[0]->field_ids)->toBe(['100']);
});

it('rejects duplicate targets and a caller-authored approval flag during shape validation', function () {
    $fixture = McpFormLifecycle::fixture();
    $input = McpFormLifecycle::arguments($fixture);
    $input->approved = true;
    expect(fn () => app(FormTrashAdapter::class)->validate($input))->toThrow(ContractViolation::class);
    unset($input->approved);
    $input->variant = 'trash';
    $input->targets[] = clone $input->targets[0];
    expect(fn () => app(FormTrashAdapter::class)->validate($input))->toThrow(ContractViolation::class);
});

it('enforces the exact bounded target count', function () {
    $input = (object) [
        'variant' => 'trash', 'workspace_id' => 1, 'idempotency_key' => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        'targets' => array_map(fn (int $id) => (object) ['form_id' => $id, 'expected_revision' => 1], range(1, TrashSchemas::MAX_TARGETS)),
    ];
    expect(app(FormTrashAdapter::class)->validate($input)->targets)->toHaveCount(TrashSchemas::MAX_TARGETS);
    $input->targets[] = (object) ['form_id' => TrashSchemas::MAX_TARGETS + 1, 'expected_revision' => 1];
    expect(fn () => app(FormTrashAdapter::class)->validate($input))->toThrow(ContractViolation::class);
    expect(DB::table('mcp_operations')->count())->toBe(0);
});
