<?php

use App\Events\Forms\FormSaved;
use App\Exceptions\FormRevisionException;
use App\Jobs\Forms\CheckFormSafety;
use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpOperation;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\FormLifecycleOperations;
use App\Service\Forms\FormRevision;
use App\Service\Forms\FormVersionSnapshotter;
use App\Service\Forms\RepeaterArchivist;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthorityPhases;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Lifecycle\FormUnpublishAdapter;
use App\Service\Mcp\Lifecycle\FormUnpublishTool;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\FormsLifecycle\UnpublishSchemas;
use App\Service\WorkspaceMemberships;
use App\Services\Signing\SigningFlowService;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\Helpers\McpFormLifecycle;
use Tests\Helpers\McpFormUnpublish;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpOperations;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    McpFormUnpublish::configure();
    Storage::fake('journey');
});

it('keeps the exact unpublish producer stateless and unavailable pending its own renderer qualification', function () {
    $fixture = McpFormUnpublish::fixture();
    $tool = app(FormUnpublishTool::class);
    expect($tool->adapter())->toBe($tool->adapter())
        ->and($tool->policy())->toBe($tool->policy())
        ->and($tool->adapter()->operationId())->toBe('forms.visibility')
        ->and($tool->resultSchema())->toEqual(UnpublishSchemas::result())
        ->and($tool->discoverable($fixture['context']))->toBeTrue()
        ->and($tool->ready())->toBeFalse()
        ->and(McpOperation::count())->toBe(0);
});

it('requires whole-form scope and operation-read authority for discovery and admission', function (bool $finiteFields) {
    $fixture = McpFormUnpublish::fixture(
        $finiteFields ? fn (Form $form) => array_column($form->properties, 'id') : null,
        operationRead: $finiteFields,
    );
    expect(app(FormUnpublishTool::class)->discoverable($fixture['context']))->toBeFalse()
        ->and(fn () => McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture)))
        ->toThrow(McpOAuthException::class)
        ->and(McpOperation::count())->toBe(0);
})->with([true, false]);

it('uses the actual update Gate rather than borrowing the trash Gate', function () {
    $fixture = McpFormUnpublish::fixture();
    Gate::before(fn ($user, string $ability) => match ($ability) {
        'delete' => true, 'update' => false, default => null,
    });
    expect(Gate::forUser($fixture['user'])->allows('delete', $fixture['form']))->toBeTrue()
        ->and(app(FormUnpublishTool::class)->discoverable($fixture['context']))->toBeFalse()
        ->and(fn () => McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture)))
        ->toThrow(McpOAuthException::class);
});

it('prepares a pure exact unpublish preview with honest link and native safety consequences', function () {
    $fixture = McpFormUnpublish::fixture();
    $arguments = McpFormUnpublish::arguments($fixture);
    $before = $fixture['form']->fresh()->getAttributes();
    Event::fake([FormSaved::class]);
    $adapter = app(FormUnpublishAdapter::class);
    $preview = app(McpAuthorityPhases::class)->run(
        $fixture['context'],
        $adapter->operationId(),
        get_object_vars($arguments),
        McpAuthorityPhase::Direct,
        function (McpCredentialContext $fresh) use ($adapter, $arguments) {
            app(McpGrantAuthorizer::class)->authorize($fresh, $adapter->operationId(), get_object_vars($arguments));
            $proposal = $adapter->prepare($fresh, $arguments);

            return $adapter->preview($fresh, $proposal);
        },
    );
    expect($preview->operation_type)->toBe('forms.visibility')
        ->and($preview->variant)->toBe('draft')
        ->and($preview->targets[0]->transition)->toBe('unpublish')
        ->and($preview->counts)->toEqual((object) ['targets' => 1, 'changes' => 1, 'unchanged' => 0])
        ->and($preview->consequences)->toBe([
            'public_form_and_edit_links_unavailable',
            'preserves_submissions_versions_and_integrations',
            'does_not_cancel_issued_signing_requests',
            'does_not_recall_prior_deliveries',
            'other_links_and_jobs_keep_existing_access_checks',
            'normal_platform_safety_checks',
        ])
        ->and($preview->effect)->toBe('not_executed')
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(McpOperation::count())->toBe(0);
    Event::assertNotDispatched(FormSaved::class);
    Queue::assertNothingPushed();
    Http::assertNothingSent();
    Mail::assertNothingOutgoing();
});

it('commits genuine approved native unpublish without replacing paid or historical data or cascading children', function () {
    $fixture = McpFormUnpublish::fixture(formAttributes: [
        'no_branding' => true,
        'properties' => [
            ['id' => 'amount', 'name' => 'Amount', 'type' => 'number'],
            ['id' => 'total', 'name' => 'Total', 'type' => 'computed', 'computed' => ['formula' => '{amount} * 2']],
            ['id' => 'rows', 'name' => 'Rows', 'type' => 'repeater', 'repeater' => [
                'fields' => [['id' => 'current', 'name' => 'Current child', 'type' => 'text']],
                RepeaterArchivist::ARCHIVE_KEY => [['id' => 'archived', 'name' => 'Archived child', 'type' => 'text']],
            ]],
        ],
        'removed_properties' => [['id' => 'old', 'name' => 'Old choice', 'type' => 'select', 'select' => [
            'options' => [['id' => 'original', 'name' => 'Original option']],
        ]]],
    ]);
    $form = $fixture['form'];
    $integration = FormIntegration::factory()->create(['form_id' => $form->id, 'status' => 'inactive']);
    $submission = $form->submissions()->create(['data' => ['old' => 'original'], 'status' => FormSubmission::STATUS_COMPLETED]);
    $visit = McpFormLifecycle::journey($form);
    app(FormVersionSnapshotter::class)->snapshot($form, $fixture['user']->id);
    $before = $form->fresh()->getAttributes();
    $children = [
        $integration->fresh()->getAttributes(), $submission->fresh()->getAttributes(), $visit->fresh()->getAttributes(),
        $form->versions()->get()->toArray(),
    ];
    config(['formy.pricing_enabled' => true, 'feature-flags.enabled' => true]);
    McpFormLifecycle::adoptNativeFixtureConfiguration();
    Queue::fake();

    $started = McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture));
    $proposal = app(StoredOperation::class)->proposal(McpOperations::operation($started));
    expect($proposal->fields[0]->field_ids)->toBe(['amount', 'old', 'rows', 'rows::archived', 'rows::current', 'total']);
    $bound = McpOperations::bind($fixture, $started);
    Queue::assertNothingPushed();
    McpOperations::approve($fixture, $started, $bound)->assertOk()->assertJsonPath('state', 'succeeded');
    $operation = McpOperations::operation($started);
    $result = app(OperationLedger::class)->result($fixture['context'], $operation->id);
    $after = $form->fresh()->getAttributes();
    expect($after['visibility'])->toBe('draft')
        ->and($after['definition_revision'])->toBe($before['definition_revision'] + 1)
        ->and(Arr::except($after, ['visibility', 'updated_at', 'definition_revision']))
        ->toBe(Arr::except($before, ['visibility', 'updated_at', 'definition_revision']))
        ->and([
            $integration->fresh()->getAttributes(), $submission->fresh()->getAttributes(), $visit->fresh()->getAttributes(),
            $form->versions()->get()->toArray(),
        ])->toBe($children)
        ->and($operation->execution_authority_version)->toBe(1)
        ->and($operation->approval->consumed_at)->not->toBeNull()
        ->and(McpExecutionGrant::where('operation_id', $operation->id)->count())->toBe(1)
        ->and($operation->effects()->count())->toBe(0)
        ->and(DB::table('journey_blob_deletions')->count())->toBe(0)
        ->and($result->result->observation)->toBe('recorded')
        ->and($result->result->items[0]->outcome)->toBe('unpublished')
        ->and($result->result->items[0]->etag)->toBe($form->fresh()->definitionEtag())
        ->and(get_object_vars($result->result->items[0]))->not->toHaveKeys(['properties', 'title', 'visibility', 'password']);
    Queue::assertPushed(CheckFormSafety::class, 1);
    Http::assertNothingSent();
    Mail::assertNothingOutgoing();
    Storage::disk('journey')->assertExists($visit->segments()->firstOrFail()->storage_key);
});

it('atomically handles a frozen sorted mixed selection with explicit changed and no-op outcomes', function () {
    $fixture = McpFormUnpublish::fixture();
    $closed = $this->createForm($fixture['user'], $fixture['workspace'], ['visibility' => 'closed']);
    $draft = $this->createForm($fixture['user'], $fixture['workspace'], ['visibility' => 'draft']);
    $draftBefore = $draft->fresh()->getAttributes();
    Queue::fake();
    $started = McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture, [
        'targets' => [
            (object) ['form_id' => $draft->id, 'expected_revision' => 1],
            (object) ['form_id' => $closed->id, 'expected_revision' => 1],
            (object) ['form_id' => $fixture['form']->id, 'expected_revision' => 1],
        ],
    ]));
    $bound = McpOperations::bind($fixture, $started);
    expect(array_column($bound['preview']['targets'], 'form_id'))->toBe([$fixture['form']->id, $closed->id, $draft->id])
        ->and($bound['preview']['counts'])->toBe(['changes' => 2, 'targets' => 3, 'unchanged' => 1]);
    McpOperations::approve($fixture, $started, $bound)->assertOk();
    $result = app(OperationLedger::class)->result($fixture['context'], $started->receipt->operation_id);
    expect(array_column($result->result->items, 'outcome'))->toBe(['unpublished', 'unpublished', 'already_draft'])
        ->and(array_column($result->result->items, 'revision'))->toBe([2, 2, 1])
        ->and($draft->fresh()->getAttributes())->toBe($draftBefore)
        ->and($closed->fresh()->published_at)->toBeNull();
    Queue::assertPushed(CheckFormSafety::class, 2);
});

it('does not save dispatch or restamp an explicitly approved already-draft target', function () {
    $fixture = McpFormUnpublish::fixture(formAttributes: ['visibility' => 'draft']);
    $before = $fixture['form']->fresh()->getAttributes();
    $started = McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    expect($bound['preview']['targets'][0]['transition'])->toBe('no_op')
        ->and($bound['preview']['consequences'])->toBe(['no_change']);
    McpOperations::approve($fixture, $started, $bound)->assertOk();
    $result = app(OperationLedger::class)->result($fixture['context'], $started->receipt->operation_id);
    expect($result->result->items[0]->outcome)->toBe('already_draft')
        ->and($result->result->items[0]->revision)->toBe(1)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before);
    Queue::assertNothingPushed();
});

it('returns historical unpublish metadata after later native edits and republishing without replaying mutation', function () {
    $fixture = McpFormUnpublish::fixture();
    $arguments = McpFormUnpublish::arguments($fixture);
    $started = McpFormUnpublish::start($fixture, $arguments);
    McpOperations::approve($fixture, $started)->assertOk();
    $form = $fixture['form']->fresh();
    $definitions = app(FormDefinitionOperations::class);
    $data = $definitions->editableData($form);
    $data['visibility'] = 'public';
    $data['title'] = 'Published again by the owner';
    $data['properties'][] = ['id' => 'later-native-field', 'name' => 'Later native field', 'type' => 'text'];
    $definitions->replace($fixture['user'], $form, $form->definition_revision, $data);
    $before = $form->fresh()->getAttributes();
    Queue::fake();
    $replayed = McpFormUnpublish::start($fixture, $arguments);
    $result = app(OperationLedger::class)->result($fixture['context'], $started->receipt->operation_id);
    expect($replayed->receipt->operation_id)->toBe($started->receipt->operation_id)
        ->and($result->result->observation)->toBe('recorded')
        ->and($result->result->items[0]->outcome)->toBe('unpublished')
        ->and($result->result->items[0]->revision)->toBe(2)
        ->and($result->result->items[0]->etag)->toBe('"form-'.$form->id.'-v2"')
        ->and($form->fresh()->getAttributes())->toBe($before)
        ->and($form->fresh()->visibility)->toBe('public')
        ->and($form->fresh()->definition_revision)->toBe(3);
    Queue::assertNothingPushed();
});

it('does not project a historical result through a deleted relocated or revision-regressed object', function (string $change) {
    $fixture = McpFormUnpublish::fixture();
    $started = McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture));
    McpOperations::approve($fixture, $started)->assertOk();
    $form = $fixture['form']->fresh();
    if ($change === 'deleted') {
        app(FormLifecycleOperations::class)->trash($fixture['user'], $form, $form->definition_revision);
    } elseif ($change === 'relocated') {
        $destination = $this->createUserWorkspace($fixture['user']);
        $this->actingAs($fixture['user'], 'api');
        $this->postJson(route('open.forms.workspace.update', [$form->id, $destination->id]), [
            'expected_revision' => $form->definition_revision,
        ])->assertOk();
    } else {
        // Explicit legacy corruption: ordinary writers cannot reduce the server-owned revision.
        DB::table('forms')->where('id', $form->id)->update(['definition_revision' => 1]);
    }
    $read = fn () => app(OperationLedger::class)->result($fixture['context'], $started->receipt->operation_id);
    if ($change === 'relocated') {
        expect($read)->toThrow(OperationException::class, OperationFailure::NotFound->message());
    } else {
        expect($read)->toThrow(McpOAuthException::class);
    }
})->with(['deleted', 'relocated', 'regressed']);

it('does not regain retained outcome authority after a genuine native role loss and restoration', function () {
    $fixture = McpFormUnpublish::fixture();
    $administrator = $this->createUser();
    $fixture['workspace']->users()->attach($administrator->id, ['role' => 'admin']);
    $started = McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture));
    McpOperations::approve($fixture, $started)->assertOk();
    $memberships = app(WorkspaceMemberships::class);
    foreach (['readonly', 'admin'] as $role) {
        $memberships->locked($fixture['user'], $fixture['workspace'], function ($member, $workspace) use ($memberships, $administrator, $role): void {
            Gate::forUser($administrator)->authorize('adminAction', $workspace);
            $memberships->changeRoleLocked($member, $workspace, $role);
        });
    }
    expect($fixture['form']->fresh()->visibility)->toBe('draft')
        ->and(fn () => app(OperationLedger::class)->result($fixture['context'], $started->receipt->operation_id))
        ->toThrow(McpOAuthException::class);
});

it('rejects stale admission or approval instead of rebasing a no-op or overwriting a newer native edit', function (bool $afterPreview) {
    $fixture = McpFormUnpublish::fixture();
    $arguments = McpFormUnpublish::arguments($fixture);
    $started = $afterPreview ? McpFormUnpublish::start($fixture, $arguments) : null;
    $bound = $started ? McpOperations::bind($fixture, $started) : null;
    $fixture['form']->update(['title' => 'Newer native definition']);
    $before = $fixture['form']->fresh()->getAttributes();
    Queue::fake();
    if ($started) {
        McpOperations::approve($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
        expect(McpOperations::operation($started)->state)->toBe('stale')
            ->and(McpOperations::operation($started)->approval->consumed_at)->toBeNull();
    } else {
        expect(fn () => McpFormUnpublish::start($fixture, $arguments))
            ->toThrow(OperationException::class, OperationFailure::StaleProposal->message());
        expect(McpOperation::count())->toBe(0);
    }
    expect($fixture['form']->fresh()->getAttributes())->toBe($before);
    Queue::assertNothingPushed();
})->with([false, true]);

it('rolls back every target and its native callbacks when a later target fails inside commit', function () {
    $fixture = McpFormUnpublish::fixture();
    $second = $this->createForm($fixture['user'], $fixture['workspace'], ['visibility' => 'public']);
    $before = [$fixture['form']->fresh()->getAttributes(), $second->fresh()->getAttributes()];
    $started = McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture, [
        'targets' => [
            (object) ['form_id' => $fixture['form']->id, 'expected_revision' => 1],
            (object) ['form_id' => $second->id, 'expected_revision' => 1],
        ],
    ]));
    $bound = McpOperations::bind($fixture, $started);
    Queue::fake();
    $dispatcher = Form::getEventDispatcher();
    Form::setEventDispatcher(clone $dispatcher);
    try {
        Form::updating(function (Form $form) use ($second): void {
            if ($form->id === $second->id) {
                throw new FormRevisionException('form_revision_conflict', 412, $form);
            }
        });
        McpOperations::approve($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
    } finally {
        Form::setEventDispatcher($dispatcher);
    }
    $operation = McpOperations::operation($started);
    expect([$fixture['form']->fresh()->getAttributes(), $second->fresh()->getAttributes()])->toBe($before)
        ->and($operation->state)->toBe('stale')
        ->and($operation->committed_at)->toBeNull()
        ->and($operation->approval->consumed_at)->toBeNull()
        ->and(McpExecutionGrant::where('operation_id', $operation->id)->count())->toBe(0);
    Queue::assertNothingPushed();
});

it('requires fresh browser verification and current writable native membership', function (string $change) {
    $fixture = McpFormUnpublish::fixture();
    $started = McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    if ($change === 'password') {
        McpOAuth::browser($fixture['browser'], 'POST', '/mcp/approvals/'.$bound['approval_id'].'/decision', [
            'decision' => 'approve', 'decision_token' => $bound['decision_token'], 'password' => 'incorrect',
        ])->assertForbidden()->assertJsonPath('error', 'reauthentication_required');
    } else {
        if ($change === 'role') {
            $fixture['workspace']->users()->updateExistingPivot($fixture['user']->id, ['role' => 'readonly']);
            expect(app(FormUnpublishTool::class)->discoverable($fixture['context']))->toBeFalse();
        } else {
            app(McpRevocationService::class)->connection($fixture['tokens']['connection_id']);
        }
        McpOperations::approve($fixture, $started, $bound)->assertForbidden();
    }
    expect($fixture['form']->fresh()->visibility)->toBe('public')
        ->and($fixture['form']->fresh()->definition_revision)->toBe(1);
})->with(['password', 'role', 'connection']);

it('does not commit an approved success receipt when a native saving listener cancels the write', function () {
    $fixture = McpFormUnpublish::fixture();
    $before = $fixture['form']->fresh()->getAttributes();
    $started = McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    $dispatcher = Form::getEventDispatcher();
    Form::setEventDispatcher(clone $dispatcher);
    try {
        Form::saving(fn (Form $form) => $form->id === $fixture['form']->id ? false : null);
        McpOperations::approve($fixture, $started, $bound)->assertStatus(500)
            ->assertDontSee('The native form save', false);
    } finally {
        Form::setEventDispatcher($dispatcher);
    }
    $operation = McpOperations::operation($started);
    expect($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and($operation->state)->not->toBe('succeeded')
        ->and($operation->committed_at)->toBeNull()
        ->and($operation->approval->consumed_at)->toBeNull()
        ->and(McpExecutionGrant::where('operation_id', $operation->id)->count())->toBe(0);
    Queue::assertNothingPushed();
});

it('conceals missing foreign and deleted targets before revealing revision state', function () {
    $fixture = McpFormUnpublish::fixture();
    $outsider = $this->createUser();
    $outside = $this->createForm($outsider, $this->createUserWorkspace($outsider));
    $deleted = $this->createForm($fixture['user'], $fixture['workspace']);
    $deleted->delete();
    foreach ([$outside->id, $deleted->id, 9007199254740000] as $id) {
        $input = McpFormUnpublish::arguments($fixture, ['targets' => [(object) ['form_id' => $id, 'expected_revision' => 999]]]);
        expect(fn () => McpFormUnpublish::start($fixture, $input))->toThrow(McpOAuthException::class, 'access_denied');
    }
    expect(McpOperation::count())->toBe(0);
});

it('keeps current historical and archived repeater automation locks inside the reviewed whole-form scope', function (string $location) {
    $fixture = McpFormUnpublish::fixture();
    $field = ['id' => 'locked', 'type' => 'text', 'name' => 'Locked', 'ai_locked' => true];
    $input = match ($location) {
        'current' => ['properties' => [$field]],
        'historical' => ['removed_properties' => [$field]],
        default => ['properties' => [[
            'id' => 'rows', 'type' => 'repeater', 'name' => 'Rows', 'repeater' => [
                'fields' => $location === 'child' ? [$field] : [],
                RepeaterArchivist::ARCHIVE_KEY => $location === 'archived' ? [$field] : [],
            ],
        ]]],
    };
    $fixture['form']->update($input);
    expect(fn () => McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture)))
        ->toThrow(OperationException::class, OperationFailure::Forbidden->message());
    expect(McpOperation::count())->toBe(0);
})->with(['current', 'historical', 'child', 'archived']);

it('retains the native signing-document invariant for changed legacy definitions without manufacturing a save for no-op', function (bool $alreadyDraft) {
    $fixture = McpFormUnpublish::fixture(formAttributes: ['visibility' => $alreadyDraft ? 'draft' : 'public']);
    // A historical unsupported definition, not a new setup allowed by current native writers.
    DB::table('forms')->where('id', $fixture['form']->id)->update([
        'signing_document_type' => 'will', 'signing_flow_enabled' => true,
    ]);
    $fixture['form']->refresh();
    $before = $fixture['form']->getAttributes();
    if ($alreadyDraft) {
        $started = McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture));
        McpOperations::approve($fixture, $started)->assertOk();
    } else {
        expect(fn () => McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture)))
            ->toThrow(OperationException::class, OperationFailure::NotConfigured->message());
        expect(McpOperation::count())->toBe(0);
    }
    expect($fixture['form']->fresh()->getAttributes())->toBe($before);
    Queue::assertNothingPushed();
})->with([true, false]);

it('rejects missing malformed and caller-authored broader semantics without persistence', function ($revision) {
    $fixture = McpFormUnpublish::fixture();
    $input = McpFormUnpublish::arguments($fixture);
    $input->targets[0]->expected_revision = $revision;
    expect(fn () => McpFormUnpublish::start($fixture, $input))->toThrow(ContractViolation::class);
    unset($input->targets[0]->expected_revision);
    expect(fn () => McpFormUnpublish::start($fixture, $input))->toThrow(ContractViolation::class);
    expect(McpOperation::count())->toBe(0);
})->with([null, 0, -1, true, 1.0, '1', 9007199254740992]);

it('permits an exact exhausted-revision no-op but never overflows a changed revision', function (bool $alreadyDraft) {
    $fixture = McpFormUnpublish::fixture(formAttributes: ['visibility' => $alreadyDraft ? 'draft' : 'public']);
    DB::table('forms')->where('id', $fixture['form']->id)->update(['definition_revision' => FormRevision::MAX]);
    $fixture['form']->refresh();
    if ($alreadyDraft) {
        $started = McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture));
        McpOperations::approve($fixture, $started)->assertOk();
        expect($fixture['form']->fresh()->definition_revision)->toBe(FormRevision::MAX);
    } else {
        expect(fn () => McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture)))
            ->toThrow(OperationException::class, OperationFailure::LimitExceeded->message());
        expect(McpOperation::count())->toBe(0);
    }
    Queue::assertNothingPushed();
})->with([true, false]);

it('does not cancel an issued signing request even though ordinary public and edit loaders become unavailable', function () {
    $fixture = McpFormUnpublish::fixture(formAttributes: [
        'signing_flow_enabled' => true, 'editable_submissions' => true,
        'properties' => [['id' => 'q', 'name' => 'Question', 'type' => 'text']],
    ]);
    $form = $fixture['form'];
    FormSigningStep::factory()->forForm($form)->atOrder(1)->create(['assigned_email' => 'manager@example.test']);
    $submission = $form->submissions()->create(['data' => ['q' => 'Original answer'], 'status' => FormSubmission::STATUS_COMPLETED]);
    $participant = SigningFlowService::make()->initiate($submission, $form->fresh())[0];
    $token = SigningFlowService::make()->issueTokenFor($participant);
    $before = [$participant->fresh()->getAttributes(), $submission->fresh()->getAttributes()];
    $form->refresh();
    $started = McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture));
    McpOperations::approve($fixture, $started)->assertOk();
    expect([$participant->fresh()->getAttributes(), $submission->fresh()->getAttributes()])->toBe($before);
    $this->getJson(route('forms.show', $form->slug))->assertNotFound();
    $this->getJson(route('forms.fetchSubmission', [$form->slug, (string) Str::uuid()]))->assertNotFound();
    $this->postJson(route('forms.answer', $form->slug), ['q' => 'Not accepted'])->assertForbidden();
    $this->getJson(route('signing.show', $token))->assertOk()->assertJsonPath('state', 'actionable');
    $this->postJson(route('signing.submit', $token), [
        'decision' => 'approved', 'signature' => 'typed:Dana',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertSuccessful();
});
