<?php

use App\Jobs\Mcp\ExecuteMcpEffect;
use App\Models\Forms\FormVersion;
use App\Models\Mcp\McpApproval;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpOutboxEffect;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthorityPhases;
use App\Service\Mcp\Authoring\DraftAuthoringDomain;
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

it('keeps native draft previews free of unrelated definition changes', function () {
    $fixture = McpAuthoring::fixture();
    Queue::fake();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Full name']],
    ]]);
    app(McpAuthorityPhases::class)->run($fixture['context'], 'forms.fields.draft', get_object_vars($arguments), McpAuthorityPhase::Admission, function ($context) use ($arguments) {
        $domain = app(DraftAuthoringDomain::class);
        $domain->lock($context, $arguments);
        $plan = $domain->plan($context, 'forms.fields.draft', $arguments);
        $before = $domain->data($plan->before);
        $after = $domain->data($plan->after);
        $differences = [];
        foreach (array_unique([...array_keys($before), ...array_keys($after)]) as $key) {
            if ($key !== 'properties' && ($before[$key] ?? null) !== ($after[$key] ?? null)) {
                $differences[$key] = [$before[$key] ?? null, $after[$key] ?? null];
            }
        }
        expect($differences)->toBe([]);
    });
});

it('edits a real draft once and returns its actual revision, ETag and bounded result', function () {
    $fixture = McpAuthoring::fixture();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Full name']],
    ]]);
    $history = FormVersion::count();
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    $result = McpAuthoring::result($fixture, $started);
    expect($started->receipt->state)->toBe('succeeded')
        ->and($started->approval)->toBeNull()
        ->and($result->state)->toBe('saved')
        ->and($result->data->status)->toBe('updated')
        ->and($result->data->revision)->toBe($arguments->expected_revision + 1)
        ->and($result->data->etag)->toBe('"form-'.$fixture['form']->id.'-v'.$result->data->revision.'"')
        ->and($fixture['form']->fresh()->properties[0]['name'])->toBe('Full name')
        ->and(FormVersion::count())->toBe($history + 1);
    $replayed = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    expect($replayed)->toEqual($started)->and(FormVersion::count())->toBe($history + 1);
    expect(McpOutboxEffect::count())->toBe(0)->and(McpApproval::count())->toBe(0);
    Http::assertNothingSent();
    Queue::assertNotPushed(ExecuteMcpEffect::class);
});

it('uses the real MCP HTTP credential with the default Handler for native writes', function () {
    $fixture = McpAuthoring::fixture();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['help' => 'Your full name']],
    ]]);
    McpAuthoring::http($fixture, 'forms.fields.draft', $arguments)
        ->assertOk()->assertJsonPath('receipt.state', 'succeeded');
    expect($fixture['form']->fresh()->properties[0]['help'])->toBe('Your full name');
});

it('preserves real no-op revision, timestamps and history', function () {
    $fixture = McpAuthoring::fixture();
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Name']],
    ]]);
    $result = McpAuthoring::result($fixture, McpAuthoring::start($fixture, 'forms.fields.draft', $arguments));
    expect($result->state)->toBe('unchanged')
        ->and($result->data->status)->toBe('no_op')
        ->and($result->data->revision)->toBe($arguments->expected_revision)
        ->and($result->data->changed_field_ids)->toBe([])
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history);
});

it('replays a committed field removal without pretending the removed field still exists', function () {
    $fixture = McpAuthoring::fixture();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [['kind' => 'remove', 'field_id' => 'name']]]);
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    expect(McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))->toEqual($started)
        ->and(McpAuthoring::result($fixture, $started)->data->changed_field_ids)->toBe(['name'])
        ->and(array_column($fixture['form']->fresh()->properties, 'id'))->not->toContain('name')
        ->and(array_column($fixture['form']->fresh()->removed_properties, 'id'))->toContain('name');
});

it('changes scalar settings and explicitly clears nullable values through canonical replacement', function () {
    $fixture = McpAuthoring::fixture();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['setting' => 'set_experience.submit_button_text', 'value' => 'Send now'],
    ]]);
    $first = McpAuthoring::start($fixture, 'forms.settings.draft', $arguments);
    expect(McpAuthoring::result($fixture, $first)->data->changed_settings)->toBe(['set_experience.submit_button_text'])
        ->and($fixture['form']->fresh()->submit_button_text)->toBe('Send now');
    $fixture['form']->refresh();
    $clear = McpAuthoring::arguments($fixture, ['changes' => [
        ['setting' => 'set_experience.submit_button_text', 'value' => null],
    ]]);
    $second = McpAuthoring::start($fixture, 'forms.settings.draft', $clear);
    expect(McpAuthoring::result($fixture, $second)->state)->toBe('saved')
        ->and($fixture['form']->fresh()->submit_button_text)->toBeNull();
});

it('updates an actual computed formula with its full dependency authority', function () {
    $fixture = McpAuthoring::fixture(['amount', 'total']);
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['field_id' => 'total', 'formula' => 'ROUND({amount} * 3, 2)'],
    ]]);
    $started = McpAuthoring::start($fixture, 'forms.calculations.draft', $arguments);
    expect(McpAuthoring::result($fixture, $started)->data->changed_field_ids)->toBe(['total'])
        ->and($fixture['form']->fresh()->properties[2]['formula'])->toBe('ROUND({amount} * 3, 2)');
});

it('requires genuine immutable approval for active content and executes only after fresh browser confirmation', function () {
    $fixture = McpAuthoring::fixture();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['help' => 'Read https://example.test/terms']],
    ]]);
    $before = $fixture['form']->fresh()->getAttributes();
    $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    expect($started->receipt->state)->toBe('awaiting_approval')
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before);
    $bound = McpOperations::bind($fixture, $started);
    expect($bound['preview']['kind'])->toBe('form_authoring')
        ->and($bound['preview']['changes'][0]['facts'][0]['after']['text'])->toBe('Read https://example.test/terms');
    McpOperations::approve($fixture, $started, $bound)->assertOk()->assertJsonPath('state', 'succeeded');
    expect($fixture['form']->fresh()->properties[0]['help'])->toBe('Read https://example.test/terms');
    McpOperations::approve($fixture, $started, $bound)->assertStatus(409);
});

it('rolls back real form, history and ledger together on a later transaction failure', function () {
    $fixture = McpAuthoring::fixture();
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Rolled back']],
    ]]);
    try {
        app(McpAuthorityPhases::class)->run($fixture['context'], 'forms.fields.draft', get_object_vars($arguments), McpAuthorityPhase::Admission, function () use ($fixture, $arguments) {
            McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
            throw new RuntimeException('test-rollback');
        });
    } catch (RuntimeException $exception) {
        expect($exception->getMessage())->toBe('test-rollback');
    }
    expect($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe(0);
});
