<?php

use App\Events\Forms\FormSaved;
use App\Models\Forms\FormVersion;
use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Authoring\DraftAuthoringArguments;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\DraftSchemas;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\ViolationCode;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\McpAuthoring;
use Tests\Helpers\McpDraftLogic;
use Tests\Helpers\McpDraftLogicVectors;
use Tests\Helpers\McpOperations;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    $this->withExceptionHandling();
    McpAuthoring::configure();
});

it('assigns real native logic with fresh metadata and precise original dependent field authority', function () {
    $fixture = McpAuthoring::fixture(['name', 'amount', 'total']);
    $before = $fixture['form']->fresh()->properties;
    $history = FormVersion::count();
    $arguments = McpDraftLogic::arguments($fixture);
    $started = McpAuthoring::start($fixture, 'forms.logic.draft', $arguments);
    $stored = $fixture['form']->fresh();
    $proposal = app(StoredOperation::class)->proposal(McpOperations::operation($started));

    expect($started->receipt->state)->toBe('succeeded')
        ->and($stored->properties[0]['logic'])->toBe([
            'conditions' => [
                'operatorIdentifier' => 'and',
                'children' => [[
                    'identifier' => 'amount',
                    'value' => [
                        'property_meta' => ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
                        'operator' => 'greater_than', 'value' => 10,
                    ],
                ]],
            ],
            'actions' => ['hide-block'],
        ])
        ->and(array_slice($stored->properties, 1))->toBe(array_slice($before, 1))
        ->and($stored->definition_revision)->toBe($arguments->expected_revision + 1)
        ->and(FormVersion::count())->toBe($history + 1)
        ->and($proposal->changes->preview->referenced_field_ids)->toBe(['amount', 'name', 'total'])
        ->and($proposal->changes->preview->changes[0]->kind)->toBe('logic_changed')
        ->and($proposal->changes->preview->changes[0]->facts[0]->before->kind)->toBe('absent')
        ->and($proposal->changes->preview->changes[0]->facts[0]->after->format)->toBe('logic')
        ->and(McpAuthoring::result($fixture, $started)->data->changed_field_ids)->toBe(['name']);
    Http::assertNothingSent();
});

it('replaces a typed rule then clears it using the unchanged version one request and receipt contract', function () {
    $fixture = McpAuthoring::fixture();
    $first = McpAuthoring::start($fixture, 'forms.logic.draft', McpDraftLogic::arguments($fixture));
    $fixture['form']->refresh();
    $replacement = McpDraftLogic::rule([
        'kind' => 'group', 'operator' => 'or', 'children' => [
            ['kind' => 'number', 'field_id' => 'amount', 'operator' => 'less_than', 'value' => 5],
            ['kind' => 'group', 'operator' => 'and', 'children' => [
                ['kind' => 'number', 'field_id' => 'amount', 'operator' => 'greater_than', 'value' => 20],
                ['kind' => 'state', 'field_id' => 'amount', 'operator' => 'is_not_empty'],
            ]],
        ],
    ]);
    $second = McpAuthoring::start($fixture, 'forms.logic.draft', McpDraftLogic::arguments($fixture, $replacement));
    $condition = $fixture['form']->fresh()->properties[0]['logic']['conditions'];
    expect($condition['operatorIdentifier'])->toBe('or')
        ->and($condition['children'][1]['operatorIdentifier'])->toBe('and')
        ->and($condition['children'][1]['children'][1]['value']['value'])->toBeTrue()
        ->and(McpAuthoring::result($fixture, $first)->state)->toBe('saved')
        ->and(McpAuthoring::result($fixture, $second)->state)->toBe('saved');

    $fixture['form']->refresh();
    $clear = McpAuthoring::arguments($fixture, ['field_ids' => ['name']]);
    $cleared = McpAuthoring::start($fixture, 'forms.logic.draft', $clear);
    $bytes = JsonValue::canonical(McpAuthoring::result($fixture, $cleared));
    $replayed = McpAuthoring::start($fixture, 'forms.logic.draft', $clear);
    expect($fixture['form']->fresh()->properties[0])->not->toHaveKey('logic')
        ->and($clear)->not->toHaveProperty('logic')
        ->and($replayed->receipt->operation_id)->toBe($cleared->receipt->operation_id)
        ->and(JsonValue::canonical(McpAuthoring::result($fixture, $replayed)))->toBe($bytes)
        ->and(McpOperation::count())->toBe(3);
});

it('does not save, version or emit native work when the exact assigned logic is already present', function () {
    $fixture = McpAuthoring::fixture();
    $arguments = McpDraftLogic::arguments($fixture);
    $started = McpAuthoring::start($fixture, 'forms.logic.draft', $arguments);
    $fixture['form']->refresh();
    $before = $fixture['form']->getAttributes();
    $history = FormVersion::count();
    Event::fake([FormSaved::class]);
    Queue::fake();

    $replay = McpAuthoring::start($fixture, 'forms.logic.draft', $arguments);
    $noOp = McpAuthoring::start($fixture, 'forms.logic.draft', McpDraftLogic::arguments($fixture));
    expect($replay->receipt->operation_id)->toBe($started->receipt->operation_id)
        ->and(McpAuthoring::result($fixture, $noOp)->state)->toBe('unchanged')
        ->and(McpAuthoring::result($fixture, $noOp)->data->changed_field_ids)->toBe([])
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history);
    Event::assertNotDispatched(FormSaved::class);
    Queue::assertNothingPushed();
    Http::assertNothingSent();
});

it('assigns all fifty selected fields in one native hundred-command batch and one history revision', function () {
    $targets = array_map(static fn ($index) => 'field_'.$index, range(1, 50));
    $fields = [['id' => 'amount', 'type' => 'number', 'name' => 'Amount']];
    foreach ($targets as $id) {
        $fields[] = ['id' => $id, 'type' => 'text', 'name' => $id];
    }
    $fixture = McpAuthoring::fixture(['amount', ...$targets], $fields);
    $before = $fixture['form']->fresh()->properties[0];
    $history = FormVersion::count();
    Event::fake([FormSaved::class]);
    $arguments = McpDraftLogic::arguments($fixture, fieldIds: $targets);
    $started = McpAuthoring::start($fixture, 'forms.logic.draft', $arguments);
    $proposal = app(StoredOperation::class)->proposal(McpOperations::operation($started));
    expect($proposal->changes->batch->operations)->toHaveCount(100)
        ->and(FormVersion::count())->toBe($history + 1)
        ->and($fixture['form']->fresh()->definition_revision)->toBe($arguments->expected_revision + 1)
        ->and($fixture['form']->fresh()->properties[0])->toBe($before)
        ->and(McpAuthoring::result($fixture, $started)->data->changed_field_ids)->toBe($targets);
    foreach (array_slice($fixture['form']->fresh()->properties, 1) as $field) {
        expect($field['logic']['actions'])->toBe(['hide-block']);
    }
    Event::assertDispatchedTimes(FormSaved::class, 1);
});

it('persists the exact nested group boundary and rejects one-over without new effects', function () {
    $fixture = McpAuthoring::fixture();
    $arguments = McpDraftLogic::arguments($fixture, McpDraftLogicVectors::depth(DraftSchemas::LOGIC_GROUP_DEPTH));
    $started = McpAuthoring::start($fixture, 'forms.logic.draft', $arguments);
    $condition = $fixture['form']->fresh()->properties[0]['logic']['conditions'];
    expect($started->receipt->state)->toBe('succeeded')
        ->and($condition['operatorIdentifier'])->toBe('and')
        ->and($condition['children'][0]['operatorIdentifier'])->toBe('or')
        ->and($condition['children'][0]['children'][0]['operatorIdentifier'])->toBe('and')
        ->and($condition['children'][0]['children'][0]['children'][0]['value']['value'])->toBe(10)
        ->and(app(StoredOperation::class)->proposal(McpOperations::operation($started))->changes->arguments->logic)
        ->toEqual($arguments->logic);

    $fixture['form']->refresh();
    $before = $fixture['form']->getAttributes();
    $history = FormVersion::count();
    Event::fake([FormSaved::class]);
    Queue::fake();
    $over = McpDraftLogic::arguments($fixture, McpDraftLogicVectors::depth(DraftSchemas::LOGIC_GROUP_DEPTH + 1));
    expect(fn () => McpAuthoring::start($fixture, 'forms.logic.draft', $over))->toThrow(ContractViolation::class)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe(1);
    Event::assertNotDispatched(FormSaved::class);
    Queue::assertNothingPushed();
    Http::assertNothingSent();
});

it('refuses a valid large assignment whose complete proposal exceeds existing budgets without truncation or effects', function () {
    $targets = array_map(static fn ($index) => 'field_'.$index, range(1, 50));
    $fields = [['id' => 'source', 'type' => 'text', 'name' => 'Source']];
    foreach ($targets as $id) {
        $fields[] = ['id' => $id, 'type' => 'text', 'name' => $id];
    }
    $fixture = McpAuthoring::fixture(['source', ...$targets], $fields);
    $arguments = McpDraftLogic::arguments($fixture, McpDraftLogicVectors::bytes(DraftSchemas::LOGIC_BYTES), $targets);
    expect(app(DraftAuthoringArguments::class)->validate('forms.logic.draft', $arguments))->toEqual($arguments);
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    Event::fake([FormSaved::class]);
    Queue::fake();
    try {
        McpAuthoring::start($fixture, 'forms.logic.draft', $arguments);
        test()->fail('The complete proposal must fit the existing immutable budget.');
    } catch (ContractViolation $exception) {
        expect($exception->errorCode)->toBe(ErrorCode::InvalidInput)
            ->and($exception->issues)->toHaveCount(1)
            ->and($exception->issues[0]->code)->toBe(ViolationCode::Limit);
    }
    expect($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe(0);
    Event::assertNotDispatched(FormSaved::class);
    Queue::assertNothingPushed();
    Http::assertNothingSent();
});
