<?php

use App\Models\Integration\FormIntegration;
use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\DraftSchemas;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\Helpers\McpAuthoring;
use Tests\Helpers\McpOperations;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    $this->withExceptionHandling();
    McpAuthoring::configure();
});

it('requires explicit operation read authority before committing a mutation', function () {
    $fixture = McpAuthoring::fixture(grants: ['forms.drafts.write', 'forms.metadata.read']);
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Not authorized']],
    ]]);
    McpAuthoring::http($fixture, 'forms.fields.draft', $arguments)->assertForbidden();
    expect($fixture['form']->fresh()->properties[0]['name'])->toBe('Name')
        ->and(McpOperation::count())->toBe(0);
});

it('adds each reviewed root field kind through real canonical validation', function (string $type) {
    $fixture = McpAuthoring::fixture();
    $field = ['id' => 'new_field', 'type' => $type, 'name' => 'New field', 'required' => false, 'width' => '1/2'];
    if ($type === 'select') {
        $field['options'] = [['id' => 'one', 'name' => 'One'], ['id' => 'two', 'name' => 'Two']];
    }
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'add', 'field' => $field, 'before_field_id' => 'name'],
    ]]);
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    $stored = $fixture['form']->fresh()->properties[0];
    expect($stored['id'])->toBe('new_field')->and($stored['type'])->toBe($type)
        ->and($stored['width'])->toBe('1/2')
        ->and(McpAuthoring::result($fixture, $started)->data->changed_field_ids)->toBe(['new_field']);
    if ($type === 'select') {
        expect($stored['select']['options'])->toBe($field['options']);
    }
})->with(DraftSchemas::FIELD_TYPES);

it('applies ordered add, update and move commands atomically with one actual revision', function () {
    $fixture = McpAuthoring::fixture();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'add', 'field' => ['id' => 'extra', 'type' => 'text', 'name' => 'Extra'], 'before_field_id' => null],
        ['kind' => 'update', 'field_id' => 'extra', 'patch' => ['name' => 'Final label']],
        ['kind' => 'move', 'field_id' => 'name', 'before_field_id' => null],
    ]]);
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    expect(array_column($fixture['form']->fresh()->properties, 'id'))->toBe(['amount', 'total', 'extra', 'name'])
        ->and($fixture['form']->fresh()->properties[2]['name'])->toBe('Final label')
        ->and(McpAuthoring::result($fixture, $started)->data->revision)->toBe($arguments->expected_revision + 1);
});

it('freezes relative reordering even when removing another field leaves the same absolute index', function () {
    $fixture = McpAuthoring::fixture(fields: [
        ['id' => 'first', 'type' => 'text', 'name' => 'First'],
        ['id' => 'second', 'type' => 'text', 'name' => 'Second'],
        ['id' => 'third', 'type' => 'text', 'name' => 'Third'],
    ]);
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'remove', 'field_id' => 'first'],
        ['kind' => 'move', 'field_id' => 'second', 'before_field_id' => null],
    ]]);
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    $proposal = app(StoredOperation::class)->proposal(McpOperations::operation($started));
    $moves = array_values(array_filter($proposal->changes->preview->changes, fn ($change) => $change->kind === 'field_moved'));
    expect(array_column($fixture['form']->fresh()->properties, 'id'))->toBe(['third', 'second'])
        ->and($moves)->toHaveCount(1)->and($moves[0]->field_id)->toBe('second')
        ->and($moves[0]->facts[0]->name)->toBe('relative_position')
        ->and($moves[0]->facts[0]->before->value)->toBe(0)
        ->and($moves[0]->facts[0]->after->value)->toBe(1)
        ->and(McpAuthoring::result($fixture, $started)->data->changed_field_ids)->toBe(['first', 'second']);
});

it('clears actual bounded logic without evaluating conditions or respondent answers', function () {
    $fixture = McpAuthoring::fixture(fields: [
        ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
        ['id' => 'name', 'type' => 'text', 'name' => 'Name', 'logic' => [
            'conditions' => ['operatorIdentifier' => 'and', 'children' => [[
                'identifier' => 'amount',
                'value' => ['property_meta' => ['id' => 'amount', 'type' => 'number'], 'operator' => 'greater_than', 'value' => 10],
            ]]],
            'actions' => ['show-block'],
        ]],
    ]);
    $arguments = McpAuthoring::arguments($fixture, ['field_ids' => ['name']]);
    $started = McpAuthoring::start($fixture, 'forms.logic.draft', $arguments);
    $proposal = app(StoredOperation::class)->proposal(McpOperations::operation($started));
    expect($proposal->changes->preview->referenced_field_ids)->toBe(['amount', 'name'])
        ->and($proposal->changes->preview->changes[0]->facts[0]->before->format)->toBe('logic')
        ->and($fixture['form']->fresh()->properties[1])->not->toHaveKey('logic')
        ->and(McpAuthoring::result($fixture, $started)->state)->toBe('saved');
    Http::assertNothingSent();
});

it('requires upstream and downstream formula fields rather than only the edited identifier', function (array $bounds, string $field) {
    $fixture = McpAuthoring::fixture($bounds);
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => $field, 'patch' => ['name' => 'Edited']],
    ]]);
    expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))->toThrow(McpOAuthException::class)
        ->and(McpOperation::count())->toBe(0);
})->with([
    'upstream' => [['total'], 'total'],
    'downstream' => [['amount'], 'amount'],
]);

it('checks references in proposed rich text before offering human approval', function (string $mention) {
    $fixture = McpAuthoring::fixture(['name']);
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['help' => $mention]],
    ]]);
    expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))->toThrow(McpOAuthException::class)
        ->and(McpOperation::count())->toBe(0);
})->with([
    '<span mention="true" mention-field-id="amount">Amount</span>',
    "<span mention='true' mention-field-id='amount'>Amount</span>",
    '<span mention mention-field-id=amount>Amount</span>',
    '<span mention mention-field-id="&#97;mount">Amount</span>',
]);

it('never converts an explicit finite field list into whole-form structural or setting authority', function (string $operation, array $changes) {
    $fixture = McpAuthoring::fixture(['name', 'amount', 'total']);
    $arguments = McpAuthoring::arguments($fixture, ['changes' => $changes]);
    expect(fn () => McpAuthoring::start($fixture, $operation, $arguments))->toThrow(McpOAuthException::class)
        ->and(McpOperation::count())->toBe(0);
})->with([
    ['forms.fields.draft', [['kind' => 'add', 'field' => ['id' => 'new', 'type' => 'text', 'name' => 'New'], 'before_field_id' => null]]],
    ['forms.fields.draft', [['kind' => 'remove', 'field_id' => 'name']]],
    ['forms.fields.draft', [['kind' => 'move', 'field_id' => 'name', 'before_field_id' => null]]],
    ['forms.settings.draft', [['setting' => 'set_branding.color', 'value' => '#123456']]],
]);

it('preserves locked, secret, unknown, conditional and unsupported definitions instead of simplifying them', function (array $field, string $exception) {
    $fixture = McpAuthoring::fixture(fields: [
        ['id' => 'name', 'type' => 'text', 'name' => 'Name', ...$field],
    ]);
    $before = $fixture['form']->fresh()->getAttributes();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Edited']],
    ]]);
    expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))->toThrow($exception)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(McpOperation::count())->toBe(0);
})->with([
    [['ai_locked' => true], ContractViolation::class],
    [['secret_input' => true], McpOAuthException::class],
    [['unknown_future_semantics' => ['field' => 'amount']], OperationException::class],
    [['show_when' => null], OperationException::class],
    [['type' => 'rich_text'], OperationException::class],
]);

it('rejects live targets and never turns them into drafts', function () {
    $fixture = McpAuthoring::fixture();
    $fixture['form']->update(['visibility' => 'public']);
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'No live shortcut']],
    ]]);
    expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))->toThrow(OperationException::class)
        ->and($fixture['form']->fresh()->visibility)->toBe('public')
        ->and(McpOperation::count())->toBe(0);
});

it('preserves unreviewed nested option semantics rather than treating them as a simple option list', function (array $select) {
    $fixture = McpAuthoring::fixture(fields: [
        ['id' => 'choice', 'type' => 'select', 'name' => 'Choice', 'select' => $select],
    ]);
    $before = $fixture['form']->fresh()->getAttributes();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'choice', 'patch' => ['name' => 'Edited']],
    ]]);
    expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))->toThrow(OperationException::class)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(McpOperation::count())->toBe(0);
})->with([
    [['options' => [['id' => 'one', 'name' => 'One']], 'future_dependency' => ['field_id' => 'amount']]],
    [['options' => [['id' => 'one', 'name' => 'One', 'future_dependency' => ['field_id' => 'amount']]]]],
]);

it('does not omit integration-related consequences from a draft proposal', function (string $integration) {
    $fixture = McpAuthoring::fixture();
    FormIntegration::factory()->create([
        'form_id' => $fixture['form']->id, 'integration_id' => $integration,
        'data' => ['synthetic_private_configuration' => 'not-a-preview'],
    ]);
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'remove', 'field_id' => 'name'],
    ]]);
    expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))->toThrow(OperationException::class)
        ->and(McpOperation::count())->toBe(0)
        ->and($fixture['form']->fresh()->properties[0]['id'])->toBe('name');
})->with(['email', 'webhook']);

it('rejects a protected-preset setting rather than claiming an ignored clear or enable succeeded', function () {
    $fixture = McpAuthoring::fixture();
    $fixture['form']->update(['privacy_preset' => 'protected']);
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['setting' => 'set_experience.auto_save', 'value' => true],
    ]]);
    expect(fn () => McpAuthoring::start($fixture, 'forms.settings.draft', $arguments))->toThrow(OperationException::class)
        ->and(McpOperation::count())->toBe(0)
        ->and($fixture['form']->fresh()->auto_save)->toBeFalse();
});

it('returns conflict for changed replay payload and stale for a new request at an old revision', function () {
    $fixture = McpAuthoring::fixture();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'First']],
    ]]);
    McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    $arguments->changes[0]->patch->name = 'Second';
    try {
        McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
        $this->fail('Changed idempotent payload must fail.');
    } catch (OperationException $exception) {
        expect($exception->failure)->toBe(OperationFailure::IdempotencyConflict);
    }
    $arguments->idempotency_key = (string) Str::uuid();
    try {
        McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
        $this->fail('Stale new mutation must fail.');
    } catch (OperationException $exception) {
        expect($exception->failure)->toBe(OperationFailure::StaleProposal);
    }
    expect(McpOperation::count())->toBe(1)->and($fixture['form']->fresh()->properties[0]['name'])->toBe('First');
});

it('rechecks revoked authority for replay, status and result without undoing the committed form', function () {
    $fixture = McpAuthoring::fixture();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Committed']],
    ]]);
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    app(McpRevocationService::class)->connection($fixture['context']->identifiers()['connection_id']);
    expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))->toThrow(McpOAuthException::class)
        ->and(fn () => app(OperationLedger::class)->status($fixture['context'], $started->receipt->operation_id))->toThrow(McpOAuthException::class)
        ->and(fn () => McpAuthoring::result($fixture, $started))->toThrow(McpOAuthException::class)
        ->and($fixture['form']->fresh()->properties[0]['name'])->toBe('Committed');
});

it('marks a genuinely approved but revision-stale proposal stale without applying or consuming it as success', function () {
    $fixture = McpAuthoring::fixture();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['help' => 'Read https://example.test/review']],
    ]]);
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    $bound = McpOperations::bind($fixture, $started);
    $fixture['form']->update(['title' => 'Changed after preview']);
    McpOperations::approve($fixture, $started, $bound)->assertStatus(409);
    expect(McpOperations::operation($started)->state)->toBe('stale')
        ->and($fixture['form']->fresh()->properties[0])->not->toHaveKey('help');
});
