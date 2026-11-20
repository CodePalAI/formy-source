<?php

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;

function automationPayload(array $overrides = []): array
{
    return array_merge([
        'key' => 'custom.win-back',
        'name' => 'החזרת משתמשים',
        'description' => 'רצף בדיקה',
        'trigger_event' => 'user.registered',
        'exit_events' => ['user.activated'],
        'reentry_policy' => EmailAutomation::REENTRY_ONCE,
        'steps' => [
            ['type' => 'wait', 'wait_minutes' => 60],
            ['type' => 'send', 'template_key' => 'lifecycle.win-back', 'conditions' => ['user.still_has_no_forms']],
        ],
    ], $overrides);
}

function automationAdmin(): User
{
    return User::factory()->create(['email' => 'automation-admin@example.com']);
}

beforeEach(function () {
    Config::set('opnform.admin_emails', ['automation-admin@example.com']);
    Config::set('opnform.moderator_emails', ['automation-admin@example.com']);

    EmailTemplate::factory()->create([
        'key' => 'lifecycle.win-back',
        'category' => 'lifecycle',
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);
});

it('lists journeys for an admin', function () {
    $this->actingAs(automationAdmin());
    EmailAutomation::factory()->create(['name' => 'ברוכים הבאים']);

    $this->getJson(route('admin.backoffice.email-automations.index'))
        ->assertSuccessful()
        ->assertJsonPath('data.0.name', 'ברוכים הבאים')
        ->assertJsonPath('data.0.sends', true);
});

it('refuses a non-admin and an anonymous caller', function () {
    $this->getJson(route('admin.backoffice.email-automations.index'))->assertUnauthorized();

    $this->actingAs(User::factory()->create())
        ->getJson(route('admin.backoffice.email-automations.index'))
        ->assertForbidden();

    $this->actingAs(User::factory()->create())
        ->postJson(route('admin.backoffice.email-automations.store'), automationPayload())
        ->assertForbidden();
});

it('filters by status and trigger', function () {
    $this->actingAs(automationAdmin());

    EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomation::factory()->shadow()->create(['trigger_event' => 'form.no_responses']);

    $this->getJson(route('admin.backoffice.email-automations.index', ['status' => 'shadow']))
        ->assertSuccessful()
        ->assertJsonCount(1, 'data')
        ->assertJsonPath('data.0.trigger_event', 'form.no_responses');

    $this->getJson(route('admin.backoffice.email-automations.index', ['trigger' => 'user.registered']))
        ->assertSuccessful()
        ->assertJsonCount(1, 'data');
});

it('creates a journey in draft no matter what the client asks for', function () {
    $this->actingAs(automationAdmin());

    $response = $this->postJson(
        route('admin.backoffice.email-automations.store'),
        automationPayload(['status' => 'active'])
    )->assertCreated();

    // Saving must never be the thing that starts mailing people.
    expect($response->json('status'))->toBe(EmailAutomation::STATUS_DRAFT);
    expect($response->json('sends'))->toBeFalse();
    expect($response->json('is_system'))->toBeFalse();
    expect($response->json('steps'))->toHaveCount(2);
});

it('renumbers steps from the submitted order', function () {
    $this->actingAs(automationAdmin());

    $response = $this->postJson(route('admin.backoffice.email-automations.store'), automationPayload([
        'steps' => [
            ['type' => 'wait', 'wait_minutes' => 30, 'position' => 99],
            ['type' => 'wait', 'wait_minutes' => 60, 'position' => 4],
            ['type' => 'send', 'template_key' => 'lifecycle.win-back', 'position' => 1],
        ],
    ]))->assertCreated();

    // current_position is an index into this sequence; a gap would strand a run.
    expect(array_column($response->json('steps'), 'position'))->toBe([1, 2, 3]);
});

it('rejects a send step without a template', function () {
    $this->actingAs(automationAdmin());

    $this->postJson(route('admin.backoffice.email-automations.store'), automationPayload([
        'steps' => [['type' => 'send']],
    ]))->assertStatus(422);
});

it('rejects a send step pointing at a template that does not exist', function () {
    $this->actingAs(automationAdmin());

    $this->postJson(route('admin.backoffice.email-automations.store'), automationPayload([
        'steps' => [['type' => 'send', 'template_key' => 'lifecycle.does-not-exist']],
    ]))->assertStatus(422);
});

it('rejects an unknown trigger, exit event and condition', function () {
    $this->actingAs(automationAdmin());

    $this->postJson(route('admin.backoffice.email-automations.store'), automationPayload([
        'trigger_event' => 'user.invented',
    ]))->assertStatus(422)->assertJsonValidationErrors('trigger_event');

    $this->postJson(route('admin.backoffice.email-automations.store'), automationPayload([
        'exit_events' => ['user.invented'],
    ]))->assertStatus(422)->assertJsonValidationErrors('exit_events.0');

    $this->postJson(route('admin.backoffice.email-automations.store'), automationPayload([
        'steps' => [['type' => 'send', 'template_key' => 'lifecycle.win-back', 'conditions' => ['user.is_nice']]],
    ]))->assertStatus(422)->assertJsonValidationErrors('steps.0.conditions.0');
});

it('rejects a duplicate key but allows a journey to keep its own', function () {
    $this->actingAs(automationAdmin());

    $this->postJson(route('admin.backoffice.email-automations.store'), automationPayload())->assertCreated();
    $this->postJson(route('admin.backoffice.email-automations.store'), automationPayload())
        ->assertStatus(422)
        ->assertJsonValidationErrors('key');

    $automation = EmailAutomation::query()->where('key', 'custom.win-back')->first();

    $this->putJson(
        route('admin.backoffice.email-automations.update', $automation->uuid),
        automationPayload(['name' => 'שם חדש'])
    )->assertSuccessful()->assertJsonPath('name', 'שם חדש');
});

it('replaces steps on update', function () {
    $this->actingAs(automationAdmin());
    $automation = EmailAutomation::factory()->create();
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(10)->create(['position' => 1]);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(20)->create(['position' => 2]);

    $this->putJson(
        route('admin.backoffice.email-automations.update', $automation->uuid),
        automationPayload(['steps' => [['type' => 'wait', 'wait_minutes' => 5]]])
    )->assertSuccessful()->assertJsonCount(1, 'steps');

    expect(EmailAutomationStep::query()->where('email_automation_id', $automation->id)->count())->toBe(1);
});

it('moves a journey between statuses', function () {
    $this->actingAs(automationAdmin());
    $automation = EmailAutomation::factory()->draft()->create();
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(10)->create(['position' => 1]);

    $this->patchJson(
        route('admin.backoffice.email-automations.status', $automation->uuid),
        ['status' => 'shadow']
    )->assertSuccessful()
        ->assertJsonPath('status', 'shadow')
        // Shadow enrols but never mails — the list must not read as live.
        ->assertJsonPath('sends', false);

    $this->patchJson(
        route('admin.backoffice.email-automations.status', $automation->uuid),
        ['status' => 'active']
    )->assertSuccessful()->assertJsonPath('sends', true);
});

it('refuses to activate a journey with no steps', function () {
    $this->actingAs(automationAdmin());
    $automation = EmailAutomation::factory()->draft()->create();

    $this->patchJson(
        route('admin.backoffice.email-automations.status', $automation->uuid),
        ['status' => 'active']
    )->assertStatus(422);

    expect($automation->fresh()->status)->toBe(EmailAutomation::STATUS_DRAFT);
});

it('ends active runs when a journey is deleted', function () {
    $this->actingAs(automationAdmin());
    $automation = EmailAutomation::factory()->create();
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(10)->create(['position' => 1]);

    $run = EmailAutomationRun::create([
        'email_automation_id' => $automation->id,
        'dedupe_key' => 'test-1',
        'email' => 'a@test.app',
        'status' => EmailAutomationRun::STATUS_ACTIVE,
        'current_position' => 1,
        'next_run_at' => now()->addHour(),
    ]);

    $this->deleteJson(route('admin.backoffice.email-automations.destroy', $automation->uuid))
        ->assertSuccessful();

    // A run left active would still be due, still pointing at a journey that
    // no longer appears anywhere.
    $fresh = $run->fresh();
    expect($fresh->status)->toBe(EmailAutomationRun::STATUS_EXITED);
    expect($fresh->exit_reason)->toBe('automation_deleted');
    expect($fresh->next_run_at)->toBeNull();
    expect($fresh->completed_at)->not->toBeNull();
});

it('refuses to delete a shipped journey', function () {
    $this->actingAs(automationAdmin());
    $automation = EmailAutomation::factory()->create(['is_system' => true]);

    $this->deleteJson(route('admin.backoffice.email-automations.destroy', $automation->uuid))
        ->assertStatus(422);

    expect(EmailAutomation::query()->find($automation->id))->not->toBeNull();
});

it('offers only triggers, conditions and templates the engine can resolve', function () {
    $this->actingAs(automationAdmin());

    $response = $this->getJson(route('admin.backoffice.email-automations.options'))->assertSuccessful();

    expect(collect($response->json('triggers'))->pluck('key'))->toContain('user.registered');
    expect(collect($response->json('conditions'))->pluck('key'))->toContain('user.still_has_no_forms');
    expect(collect($response->json('templates'))->pluck('key'))->toContain('lifecycle.win-back');
    expect($response->json('statuses'))->toBe(EmailAutomation::STATUSES);

    // The builder shows sample values so an author can see what a variable is
    // before they put it in a subject line.
    $registered = collect($response->json('triggers'))->firstWhere('key', 'user.registered');
    expect(collect($registered['variables'])->pluck('key'))->toContain('user.first_name');
});

it('hides an archived template from the builder', function () {
    $this->actingAs(automationAdmin());
    EmailTemplate::factory()->create([
        'key' => 'lifecycle.retired',
        'status' => EmailTemplate::STATUS_ARCHIVED,
    ]);

    $response = $this->getJson(route('admin.backoffice.email-automations.options'))->assertSuccessful();

    expect(collect($response->json('templates'))->pluck('key'))->not->toContain('lifecycle.retired');
});

it('reports a funnel that shows where runs stop', function () {
    $this->actingAs(automationAdmin());

    $automation = EmailAutomation::factory()->create();
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);
    EmailAutomationStep::factory()->for($automation, 'automation')
        ->send('lifecycle.win-back')->create(['position' => 2]);

    // Three runs: one still waiting, one stopped at the send, one finished.
    foreach ([
        ['status' => EmailAutomationRun::STATUS_ACTIVE, 'current_position' => 1],
        ['status' => EmailAutomationRun::STATUS_EXITED, 'current_position' => 2],
        ['status' => EmailAutomationRun::STATUS_COMPLETED, 'current_position' => 2],
    ] as $i => $attributes) {
        EmailAutomationRun::create(array_merge([
            'email_automation_id' => $automation->id,
            'dedupe_key' => 'funnel-'.$i,
            'email' => "user$i@test.app",
        ], $attributes));
    }

    $funnel = $this->getJson(route('admin.backoffice.email-automations.show', $automation->uuid))
        ->assertSuccessful()
        ->json('meta.funnel');

    expect($funnel)->toHaveCount(2);
    expect($funnel[0]['reached'])->toBe(3);
    // One is still sitting on step 1 and never reached step 2.
    expect($funnel[1]['reached'])->toBe(2);
    expect($funnel[1]['stopped_here'])->toBe(1);
});

it('counts sends per step from the ledger', function () {
    $this->actingAs(automationAdmin());

    $automation = EmailAutomation::factory()->create();
    EmailAutomationStep::factory()->for($automation, 'automation')
        ->send('lifecycle.win-back')->create(['position' => 1]);

    $run = EmailAutomationRun::create([
        'email_automation_id' => $automation->id,
        'dedupe_key' => 'sent-1',
        'email' => 'a@test.app',
        'status' => EmailAutomationRun::STATUS_COMPLETED,
        'current_position' => 1,
    ]);

    EmailMessage::factory()->create([
        'template_key' => 'lifecycle.win-back',
        'email_automation_run_id' => $run->id,
    ]);

    $funnel = $this->getJson(route('admin.backoffice.email-automations.show', $automation->uuid))
        ->assertSuccessful()
        ->json('meta.funnel');

    // High reach with a zero here is a condition that never passes — the
    // failure mode that hides longest.
    expect($funnel[0]['sent'])->toBe(1);
});

it('lists the runs a journey opened', function () {
    $this->actingAs(automationAdmin());
    $automation = EmailAutomation::factory()->create();

    EmailAutomationRun::create([
        'email_automation_id' => $automation->id,
        'dedupe_key' => 'r-1',
        'email' => 'seen@test.app',
        'status' => EmailAutomationRun::STATUS_COMPLETED,
    ]);
    EmailAutomationRun::create([
        'email_automation_id' => $automation->id,
        'dedupe_key' => 'r-2',
        'email' => 'active@test.app',
        'status' => EmailAutomationRun::STATUS_ACTIVE,
    ]);

    $this->getJson(route('admin.backoffice.email-automations.runs', $automation->uuid))
        ->assertSuccessful()
        ->assertJsonCount(2, 'data');

    $this->getJson(route('admin.backoffice.email-automations.runs', [
        'uuid' => $automation->uuid,
        'status' => 'active',
    ]))->assertSuccessful()
        ->assertJsonCount(1, 'data')
        ->assertJsonPath('data.0.email', 'active@test.app');
});

it('summarises statuses and outstanding work', function () {
    $this->actingAs(automationAdmin());

    $automation = EmailAutomation::factory()->create();
    EmailAutomation::factory()->shadow()->create();

    EmailAutomationRun::create([
        'email_automation_id' => $automation->id,
        'dedupe_key' => 'due-1',
        'email' => 'a@test.app',
        'status' => EmailAutomationRun::STATUS_ACTIVE,
        'next_run_at' => now()->subMinute(),
    ]);

    $this->getJson(route('admin.backoffice.email-automations.summary'))
        ->assertSuccessful()
        ->assertJsonPath('total', 2)
        ->assertJsonPath('by_status.active', 1)
        ->assertJsonPath('by_status.shadow', 1)
        ->assertJsonPath('active_runs', 1)
        ->assertJsonPath('due_now', 1);
});

it('rejects two send steps that share a template', function () {
    $this->actingAs(automationAdmin());

    // The funnel counts a step's sends by template key, so two steps on one
    // template report each other's numbers instead of their own.
    $this->postJson(route('admin.backoffice.email-automations.store'), automationPayload([
        'steps' => [
            ['type' => 'send', 'template_key' => 'lifecycle.win-back'],
            ['type' => 'wait', 'wait_minutes' => 60],
            ['type' => 'send', 'template_key' => 'lifecycle.win-back'],
        ],
    ]))->assertStatus(422);
});

it('still allows the same template in a send step and nowhere else', function () {
    $this->actingAs(automationAdmin());

    $this->postJson(route('admin.backoffice.email-automations.store'), automationPayload([
        'steps' => [
            ['type' => 'send', 'template_key' => 'lifecycle.win-back'],
            ['type' => 'wait', 'wait_minutes' => 60],
        ],
    ]))->assertCreated();
});

it('reads the funnel without a query per metric', function () {
    $admin = automationAdmin();
    $this->actingAs($admin);

    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    foreach ([1, 2, 3] as $i) {
        EmailAutomationStep::factory()->for($automation, 'automation')
            ->send("lifecycle.step-{$i}")
            ->create(['position' => $i]);
    }

    $queries = 0;
    DB::listen(function () use (&$queries) {
        $queries++;
    });

    $this->getJson(route('admin.backoffice.email-automations.show', $automation->uuid))->assertOk();

    // Three send steps. The old shape ran thirteen counts each — this asserts
    // the aggregate stayed an aggregate rather than quietly regressing.
    expect($queries)->toBeLessThan(25);
});

/**
 * Quiet hours decide whether a journey can wake someone at 03:00, and until
 * now they were reachable only through the JSON importer.
 */
it('stores a custom quiet window and reads it back', function () {
    $this->actingAs(automationAdmin());

    $response = $this->postJson(route('admin.backoffice.email-automations.store'), automationPayload([
        'quiet_hours' => ['enabled' => true, 'start' => 22, 'end' => 7],
    ]))->assertCreated();

    $automation = EmailAutomation::query()->where('key', 'custom.win-back')->firstOrFail();

    expect($automation->quiet_hours)->toBe(['enabled' => true, 'start' => 22, 'end' => 7]);
    expect($response->json('quiet_hours.start'))->toBe(22);

    // `show` wraps in `data` because `additional()` needs somewhere to put
    // `meta`; `store` returns the resource bare. Both shapes asserted on purpose.
    $this->getJson(route('admin.backoffice.email-automations.show', $automation->uuid))
        ->assertSuccessful()
        ->assertJsonPath('data.quiet_hours.start', 22)
        ->assertJsonPath('data.quiet_hours.end', 7);
});

it('stores an opt-out as a flag rather than as empty hours', function () {
    $this->actingAs(automationAdmin());

    $this->postJson(route('admin.backoffice.email-automations.store'), automationPayload([
        'quiet_hours' => ['enabled' => false],
    ]))->assertCreated();

    expect(EmailAutomation::query()->where('key', 'custom.win-back')->firstOrFail()->quiet_hours)
        ->toBe(['enabled' => false]);
});

it('treats an omitted window as inheriting the global one', function () {
    $this->actingAs(automationAdmin());

    $this->postJson(route('admin.backoffice.email-automations.store'), automationPayload([
        'quiet_hours' => null,
    ]))->assertCreated();

    expect(EmailAutomation::query()->where('key', 'custom.win-back')->firstOrFail()->quiet_hours)
        ->toBeNull();
});

it('refuses a half-filled or meaningless quiet window', function () {
    $this->actingAs(automationAdmin());

    // Only a start would silently take its end from the global config, which
    // reads as a setting that did not save.
    $this->postJson(route('admin.backoffice.email-automations.store'), automationPayload([
        'quiet_hours' => ['enabled' => true, 'start' => 22],
    ]))->assertStatus(422);

    $this->postJson(route('admin.backoffice.email-automations.store'), automationPayload([
        'quiet_hours' => ['enabled' => true, 'start' => 9, 'end' => 9],
    ]))->assertStatus(422);

    $this->postJson(route('admin.backoffice.email-automations.store'), automationPayload([
        'quiet_hours' => ['enabled' => true, 'start' => 24, 'end' => 7],
    ]))->assertStatus(422)->assertJsonValidationErrors('quiet_hours.start');
});

it('lets an update change the quiet window', function () {
    $this->actingAs(automationAdmin());
    $automation = EmailAutomation::factory()->create([
        'key' => 'custom.quiet-window',
        'quiet_hours' => ['enabled' => true, 'start' => 21, 'end' => 8],
    ]);

    $this->putJson(
        route('admin.backoffice.email-automations.update', $automation->uuid),
        automationPayload(['key' => $automation->key, 'quiet_hours' => ['enabled' => false]]),
    )->assertSuccessful();

    expect($automation->fresh()->quiet_hours)->toBe(['enabled' => false]);
});

it('tells the editor which window an automation would inherit', function () {
    Config::set('email.send_window.quiet_start', 21);
    Config::set('email.send_window.quiet_end', 8);
    $this->actingAs(automationAdmin());

    $this->getJson(route('admin.backoffice.email-automations.options'))
        ->assertSuccessful()
        ->assertJsonPath('default_quiet_hours.start', 21)
        ->assertJsonPath('default_quiet_hours.end', 8);
});

/**
 * The detail envelope, pinned.
 *
 * `additional()` makes Laravel wrap the resource in `data` even though the app
 * calls `JsonResource::withoutWrapping()`, so this endpoint is shaped unlike
 * every other one in the panel. The editor shipped reading the envelope as if
 * it were the resource, which loaded a blank form over a real automation. If
 * this shape ever changes, the page has to change with it.
 */
it('returns the automation under data alongside meta', function () {
    $this->actingAs(automationAdmin());
    $automation = EmailAutomation::factory()->create(['key' => 'custom.envelope', 'name' => 'מעטפה']);

    $response = $this->getJson(route('admin.backoffice.email-automations.show', $automation->uuid))
        ->assertSuccessful();

    expect(array_keys($response->json()))->toBe(['data', 'meta']);
    expect($response->json('data.name'))->toBe('מעטפה');
    expect($response->json('name'))->toBeNull();
});
