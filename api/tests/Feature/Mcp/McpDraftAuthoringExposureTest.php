<?php

use App\Events\Forms\FormSaved;
use App\Models\Mcp\McpOperation;
use App\Models\User;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Authoring\DraftAuthoringAdapter;
use App\Service\Mcp\Authoring\DraftAuthoringPolicy;
use App\Service\Mcp\Authoring\DraftAuthoringTool;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Schemas\Authoring\AuthoringPreviewContract;
use App\Service\Mcp\Schemas\AuthoringSchemas;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use Illuminate\Queue\Events\JobFailed;
use Illuminate\Queue\Events\JobQueueing;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Tests\Helpers\McpAuthoring;
use Tests\Helpers\McpOAuth;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    $this->withExceptionHandling();
    McpAuthoring::configure();
    config([
        'queue.default' => 'sync', 'mail.default' => 'array',
        'formy.moderation.recipient' => 'operator@example.test',
    ]);
});

function mcpDraftTool(string $id, array $overrides = []): DraftAuthoringTool
{
    return app()->makeWith(DraftAuthoringTool::class, [
        'domain' => app(OperationAdapters::class)->get($id, 1),
        'authorization' => app(McpOperationPolicies::class)->forOperation($id),
        'preview' => app(ApprovalPreviewContracts::class)->forOperation($id, 1),
        ...$overrides,
    ]);
}

it('keeps exact composed draft identities unavailable pending native entitlement fences without discovery I/O', function (string $id) {
    $fixture = McpAuthoring::fixture();
    $tool = mcpDraftTool($id);
    DB::flushQueryLog();
    DB::enableQueryLog();
    expect($tool->ready())->toBeFalse()->and($tool->discoverable($fixture['context']))->toBeTrue()
        ->and($tool->adapter())->toBe(app(OperationAdapters::class)->get($id, 1))
        ->and($tool->policy())->toBe(app(McpOperationPolicies::class)->forOperation($id))
        ->and($tool->resultSchema())->toBe(app(OperationSchemaRegistry::class)->get($id)->output)
        ->and($tool->description())->toContain('operations.read', 'Unsupported variants fail closed')
        ->and(DB::getQueryLog())->toBe([]);
    DB::disableQueryLog();
    Http::assertNothingSent();
})->with(AuthoringSchemas::OPERATIONS);

it('refuses new legacy native admission rather than falling back from rooted v1 writes', function () {
    $fixture = McpAuthoring::fixture();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Must not save']],
    ]]);
    try {
        app(OperationLedger::class)->start(
            $fixture['context'],
            'forms.fields.draft',
            $arguments,
            $arguments->idempotency_key,
        );
        $this->fail('Expected native admission to reject the witness-absent legacy path.');
    } catch (OperationException $exception) {
        expect($exception->failure)->toBe(OperationFailure::NotConfigured);
    }
    expect(McpOperation::count())->toBe(0)
        ->and($fixture['form']->fresh()->properties[0]['name'])->toBe('Name');
});

it('fails readiness for absent or mismatched actually registered composition', function (string $part) {
    $id = 'forms.fields.draft';
    $overrides = match ($part) {
        'missing preview' => ['previews' => new ApprovalPreviewContracts()],
        'different preview' => ['preview' => new AuthoringPreviewContract($id)],
        'wrong preview operation' => ['preview' => new AuthoringPreviewContract('forms.logic.draft')],
        'missing adapter' => ['adapters' => new OperationAdapters()],
        'different adapter' => ['domain' => app()->makeWith(DraftAuthoringAdapter::class, ['operation' => $id])],
        'missing policy' => ['policies' => new McpOperationPolicies()],
        'different policy' => ['authorization' => app(DraftAuthoringPolicy::class)],
    };
    expect(mcpDraftTool($id, $overrides)->ready())->toBeFalse();
})->with([
    'missing preview', 'different preview', 'wrong preview operation',
    'missing adapter', 'different adapter', 'missing policy', 'different policy',
]);

it('does not advertise authoring without the actual native callback and privacy listeners', function (string $event) {
    Event::forget($event);
    expect(mcpDraftTool('forms.fields.draft')->ready())->toBeFalse();
})->with([FormSaved::class, JobQueueing::class, JobFailed::class]);

it('does not advertise unavailable native queue or operator notification configuration', function (array $settings) {
    config($settings);
    expect(mcpDraftTool('forms.fields.draft')->ready())->toBeFalse();
})->with([
    [['queue.default' => 'database', 'queue.connections.database.retry_after' => 300]],
    [['queue.default' => 'sqs']],
    [['mail.default' => 'sendmail']],
    [['formy.moderation.recipient' => null, 'opnform.admin_emails' => []]],
]);

it('requires matching scope ceilings and application grants before discovery', function (array $grants) {
    $fixture = McpAuthoring::fixture(grants: $grants);
    expect(mcpDraftTool('forms.fields.draft')->discoverable($fixture['context']))->toBeFalse();
})->with([
    [['forms.drafts.write', 'forms.metadata.read']],
    [['forms.drafts.write', 'operations.read']],
    [['forms.metadata.read', 'operations.read']],
]);

it('does not combine grants from different workspaces into authoring visibility', function () {
    $fixture = McpAuthoring::fixture();
    $other = $this->createUserWorkspace($fixture['user']);
    $tokens = McpOAuth::tokens($fixture['client'], $fixture['browser'], [
        'account_grants' => [],
        'workspaces' => [
            ['workspace_id' => $fixture['workspace']->id, 'forms' => null, 'grants' => ['forms.drafts.write']],
            ['workspace_id' => $other->id, 'forms' => null, 'grants' => ['forms.metadata.read', 'operations.read']],
        ],
    ], ['scope' => 'mcp:use forms.drafts.write forms.metadata.read operations.read']);
    expect(mcpDraftTool('forms.fields.draft')->discoverable(McpOAuth::context($tokens['access_token'])))->toBeFalse();
});

it('keeps finite field consent distinct from whole-form settings', function (?array $bounds, bool $fields, bool $settings) {
    $fixture = McpAuthoring::fixture($bounds);
    expect(mcpDraftTool('forms.fields.draft')->discoverable($fixture['context']))->toBe($fields)
        ->and(mcpDraftTool('forms.settings.draft')->discoverable($fixture['context']))->toBe($settings);
})->with([
    [null, true, true],
    [['name'], true, false],
]);

it('hides draft tools for a genuinely issued current readonly membership', function () {
    $fixture = McpAuthoring::fixture();
    $fixture['user']->workspaces()->updateExistingPivot($fixture['workspace']->id, ['role' => User::ROLE_READONLY]);
    $tokens = McpOAuth::tokens($fixture['client'], $fixture['browser'], [
        'account_grants' => [], 'workspaces' => [[
            'workspace_id' => $fixture['workspace']->id, 'forms' => null,
            'grants' => ['forms.drafts.write', 'forms.metadata.read', 'operations.read'],
        ]],
    ], ['scope' => 'mcp:use forms.drafts.write forms.metadata.read operations.read']);
    expect(mcpDraftTool('forms.fields.draft')->discoverable(McpOAuth::context($tokens['access_token'])))->toBeFalse();
});
