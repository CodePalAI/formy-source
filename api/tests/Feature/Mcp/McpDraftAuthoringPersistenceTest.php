<?php

use App\Models\Forms\Form;
use App\Models\Forms\FormVersion;
use App\Models\Mcp\McpApproval;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpOutboxEffect;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\Helpers\McpAuthoring;
use Tests\Helpers\McpOperations;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    $this->withExceptionHandling();
    McpAuthoring::configure();
    DB::statement('PRAGMA foreign_keys = ON');
});

it('rejects vetoed native saves without committing a successful draft receipt or history', function (string $operation, string $event) {
    $fixture = McpAuthoring::fixture(fields: $operation === 'forms.logic.draft' ? [
        ['id' => 'amount', 'name' => 'Amount', 'type' => 'number'],
        ['id' => 'name', 'name' => 'Name', 'type' => 'text', 'logic' => [
            'conditions' => ['operatorIdentifier' => 'and', 'children' => [[
                'identifier' => 'amount',
                'value' => ['property_meta' => ['id' => 'amount', 'type' => 'number'], 'operator' => 'greater_than', 'value' => 10],
            ]]],
            'actions' => ['show-block'],
        ]],
    ] : null);
    $changes = match ($operation) {
        'forms.fields.draft' => ['changes' => [['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Must persist']]]],
        'forms.settings.draft' => ['changes' => [['setting' => 'set_experience.submit_button_text', 'value' => 'Must persist']]],
        'forms.calculations.draft' => ['changes' => [['field_id' => 'total', 'formula' => '{amount} * 3']]],
        'forms.logic.draft' => ['field_ids' => ['name']],
    };
    $arguments = McpAuthoring::arguments($fixture, $changes);
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    $veto = true;
    $attempts = 0;
    Event::listen('eloquent.'.$event.': '.Form::class, function (Form $form) use ($fixture, &$veto, &$attempts): ?bool {
        if ($form->id === $fixture['form']->id) {
            $attempts++;

            return $veto ? false : null;
        }

        return null;
    });
    Queue::fake();
    $response = McpAuthoring::http($fixture, $operation, $arguments);

    $response->assertStatus(500)->assertExactJson([
        'error' => 'server_error',
        'error_description' => 'Internal server error.',
        'error_reference' => $response->json('error_reference'),
    ])->assertHeader('Pragma', 'no-cache');
    expect(Str::isUuid($response->json('error_reference')))->toBeTrue()
        ->and($attempts)->toBe(1)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe(0)
        ->and(McpApproval::count())->toBe(0)
        ->and(McpExecutionGrant::count())->toBe(0)
        ->and(McpOutboxEffect::count())->toBe(0);
    Queue::assertNothingPushed();
    Http::assertNothingSent();

    $veto = false;
    $retried = McpAuthoring::http($fixture, $operation, $arguments)
        ->assertOk()->assertJsonPath('receipt.state', 'succeeded');
    $saved = $fixture['form']->fresh()->getAttributes();
    McpAuthoring::http($fixture, $operation, $arguments)->assertOk()
        ->assertJsonPath('receipt.operation_id', $retried->json('receipt.operation_id'));
    expect($attempts)->toBe(2)
        ->and($saved['definition_revision'])->toBe($arguments->expected_revision + 1)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($saved)
        ->and(FormVersion::count())->toBe($history + 1)
        ->and(McpOperation::count())->toBe(1);
})->with([
    ['forms.fields.draft', 'saving'], ['forms.fields.draft', 'updating'],
    ['forms.settings.draft', 'saving'], ['forms.settings.draft', 'updating'],
    ['forms.calculations.draft', 'saving'], ['forms.calculations.draft', 'updating'],
    ['forms.logic.draft', 'saving'], ['forms.logic.draft', 'updating'],
]);

it('does not consume genuine human approval when native persistence is vetoed', function () {
    $fixture = McpAuthoring::fixture();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['help' => 'Read https://example.test/terms']],
    ]]);
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    $bound = McpOperations::bind($fixture, $started);
    $pending = McpOperations::operation($started);
    $pendingOperation = $pending->getAttributes();
    $pendingApproval = $pending->approval->getAttributes();
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    $veto = true;
    $attempts = 0;
    Event::listen('eloquent.saving: '.Form::class, function (Form $form) use ($fixture, &$veto, &$attempts): ?bool {
        if ($form->id === $fixture['form']->id) {
            $attempts++;

            return $veto ? false : null;
        }

        return null;
    });
    Queue::fake();
    $response = McpOperations::approve($fixture, $started, $bound);
    $operation = McpOperations::operation($started);

    $response->assertStatus(500)->assertExactJson([
        'error' => 'server_error',
        'error_description' => 'Internal server error.',
        'error_reference' => $response->json('error_reference'),
    ])->assertHeader('Pragma', 'no-cache');
    expect(Str::isUuid($response->json('error_reference')))->toBeTrue()
        ->and($attempts)->toBe(1)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and($operation->getAttributes())->toBe($pendingOperation)
        ->and($operation->approval->getAttributes())->toBe($pendingApproval)
        ->and($operation->committed_at)->toBeNull()
        ->and($operation->approval->consumed_at)->toBeNull()
        ->and(FormVersion::count())->toBe($history)
        ->and(McpExecutionGrant::count())->toBe(0)
        ->and(McpOutboxEffect::count())->toBe(0);
    Queue::assertNothingPushed();
    Http::assertNothingSent();

    $veto = false;
    McpOperations::approve($fixture, $started, $bound)->assertOk()->assertJsonPath('state', 'succeeded');
    $saved = $fixture['form']->fresh()->getAttributes();
    $operation->refresh();
    expect($attempts)->toBe(2)
        ->and($saved['definition_revision'])->toBe($arguments->expected_revision + 1)
        ->and($operation->committed_at)->not->toBeNull()
        ->and($operation->approval->consumed_at)->not->toBeNull()
        ->and(FormVersion::count())->toBe($history + 1);
    McpOperations::approve($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'approval_consumed');
    expect($attempts)->toBe(2)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($saved)
        ->and(FormVersion::count())->toBe($history + 1);
});

it('preserves a genuine no-op without invoking a vetoed save', function () {
    $fixture = McpAuthoring::fixture();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Name']],
    ]]);
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    $vetoed = 0;
    Event::listen('eloquent.saving: '.Form::class, function (Form $form) use ($fixture, &$vetoed): ?bool {
        if ($form->id === $fixture['form']->id) {
            $vetoed++;

            return false;
        }

        return null;
    });
    Queue::fake();
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    $result = McpAuthoring::result($fixture, $started);

    expect($vetoed)->toBe(0)
        ->and($result->state)->toBe('unchanged')
        ->and($result->data->revision)->toBe($arguments->expected_revision)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history);
    Queue::assertNothingPushed();
    Http::assertNothingSent();
});
