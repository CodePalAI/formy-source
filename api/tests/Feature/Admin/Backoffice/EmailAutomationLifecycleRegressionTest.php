<?php

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\EmailAutomationEngine;
use App\Service\Email\EmailContextBuilder;
use App\Service\Email\EmailEventBus;
use Illuminate\Support\Facades\Mail;

beforeEach(function () {
    Mail::fake();
    config()->set('opnform.admin_emails', ['automation-lifecycle-admin@example.test']);
    config()->set('email.automations.enabled', true);
    config()->set('email.send_window.categories', []);
    $this->actingAs(User::factory()->create(['email' => 'automation-lifecycle-admin@example.test']));
    $this->recipient = User::factory()->create();
    EmailTemplate::factory()->active()->create(['key' => 'lifecycle.user-registered']);
    $this->payload = [
        'key' => 'onboarding.welcome',
        'name' => 'Waiting journey',
        'trigger_event' => 'user.registered',
        'trigger_filters' => ['stage' => 'eligible'],
        'reentry_policy' => EmailAutomation::REENTRY_ONCE,
        'steps' => [
            ['type' => 'wait', 'wait_minutes' => 60],
            ['type' => 'send', 'template_key' => 'lifecycle.user-registered'],
        ],
    ];
    $this->postJson(route('admin.backoffice.email-automations.store'), $this->payload)->assertCreated();
    $this->automation = EmailAutomation::where('key', $this->payload['key'])->firstOrFail();
    $this->automation->update(['status' => EmailAutomation::STATUS_ACTIVE]);
});

it('rejects replacing positional steps while a real waiting run exists', function (string $status) {
    app(EmailEventBus::class)->dispatch('user.registered', $this->recipient, ['stage' => 'eligible']);
    $this->automation->update(['status' => $status]);
    $originalSteps = $this->automation->steps()->get()->toArray();
    $payload = $this->payload;
    $payload['name'] = 'Must roll back';
    $payload['steps'] = [['type' => 'send', 'template_key' => 'lifecycle.user-registered']];

    $response = $this->putJson(
        route('admin.backoffice.email-automations.update', $this->automation->uuid),
        $payload,
    )->assertStatus(422)->assertJsonValidationErrors('steps');

    expect($response->json('errors.steps.0'))->toContain('runs')
        ->and($this->automation->fresh()->name)->toBe('Waiting journey')
        ->and($this->automation->steps()->get()->toArray())->toBe($originalSteps)
        ->and($this->automation->runs()->firstOrFail()->current_position)->toBe(2);
})->with([EmailAutomation::STATUS_ACTIVE, EmailAutomation::STATUS_PAUSED]);

it('preserves unchanged steps and omitted trigger filters on metadata saves during a wait', function () {
    app(EmailEventBus::class)->dispatch('user.registered', $this->recipient, ['stage' => 'eligible']);
    $stepIds = $this->automation->steps()->pluck('id')->all();
    $payload = $this->payload;
    $payload['name'] = 'Renamed safely';
    $payload['steps'][0]['conditions'] = [];
    $payload['steps'][1]['conditions'] = [];
    unset($payload['trigger_filters']);

    $this->putJson(
        route('admin.backoffice.email-automations.update', $this->automation->uuid),
        $payload,
    )->assertOk()->assertJsonPath('trigger_filters.stage', 'eligible');

    expect($this->automation->fresh()->name)->toBe('Renamed safely')
        ->and($this->automation->steps()->pluck('id')->all())->toBe($stepIds);

    $this->travel(61)->minutes();
    app(EmailAutomationEngine::class)->tick();
    Mail::assertSentCount(1);
});

it('allows explicit null to clear trigger filters', function () {
    $payload = $this->payload;
    $payload['trigger_filters'] = null;

    $this->putJson(
        route('admin.backoffice.email-automations.update', $this->automation->uuid),
        $payload,
    )->assertOk()->assertJsonPath('trigger_filters', null);

    expect($this->automation->fresh()->trigger_filters)->toBeNull();
});

it('refuses shipped restoration and forced import while a waiting run uses the old steps', function (string $entrypoint) {
    $this->automation->update(['is_system' => true, 'customized_at' => now()]);
    app(EmailEventBus::class)->dispatch('user.registered', $this->recipient, ['stage' => 'eligible']);
    $originalSteps = $this->automation->steps()->get()->toArray();

    if ($entrypoint === 'restore') {
        $this->postJson(route('admin.backoffice.email-automations.restore-shipped', $this->automation->uuid))
            ->assertStatus(422)
            ->assertJsonPath('message', fn ($message) => str_contains($message, 'runs'));
    } else {
        $this->artisan('email:automations:import', [
            '--path' => 'database/email-automations/onboarding.welcome.json',
            '--force' => true,
        ])->expectsOutputToContain('runs')->assertFailed();
    }

    expect($this->automation->fresh()->name)->toBe('Waiting journey')
        ->and($this->automation->fresh()->customized_at)->not->toBeNull()
        ->and($this->automation->steps()->get()->toArray())->toBe($originalSteps)
        ->and($this->automation->runs()->firstOrFail()->current_position)->toBe(2);
})->with(['restore', 'import']);

it('protects the positional cursor of a genuinely failed run that can still be retried', function () {
    app(EmailEventBus::class)->dispatch('user.registered', $this->recipient, ['stage' => 'eligible']);
    EmailTemplate::where('key', 'lifecycle.user-registered')->update(['status' => EmailTemplate::STATUS_ARCHIVED]);
    $this->travel(61)->minutes();
    app(EmailAutomationEngine::class)->tick();
    expect($this->automation->runs()->firstOrFail()->status)->toBe(EmailAutomationRun::STATUS_FAILED);

    $payload = $this->payload;
    $payload['steps'] = [['type' => 'wait', 'wait_minutes' => 5]];
    $this->putJson(
        route('admin.backoffice.email-automations.update', $this->automation->uuid),
        $payload,
    )->assertStatus(422)->assertJsonValidationErrors('steps');
});

it('checks in-flight step protection on dry-run imports without writing metadata', function () {
    app(EmailEventBus::class)->dispatch('user.registered', $this->recipient, ['stage' => 'eligible']);
    $this->artisan('email:automations:import', [
        '--path' => 'database/email-automations/onboarding.welcome.json',
        '--dry-run' => true,
    ])->expectsOutputToContain('runs')->assertFailed();

    expect($this->automation->fresh()->name)->toBe('Waiting journey')
        ->and($this->automation->steps()->count())->toBe(2);
});

it('rechecks enrollment eligibility after a definition update overtakes context building', function (string $change) {
    $contexts = app(EmailContextBuilder::class);
    $payload = $this->payload;
    if ($change === 'filters') {
        $payload['trigger_filters'] = ['stage' => 'different'];
    } else {
        $payload['trigger_event'] = 'user.email_unverified';
    }
    $payload['steps'] = [['type' => 'wait', 'wait_minutes' => 5]];
    $this->partialMock(EmailContextBuilder::class, function ($mock) use ($contexts, $payload) {
        $mock->shouldReceive('build')->once()->andReturnUsing(function ($subject, $data) use ($contexts, $payload) {
            $this->putJson(
                route('admin.backoffice.email-automations.update', $this->automation->uuid),
                $payload,
            )->assertOk();

            return $contexts->build($subject, $data);
        });
    });

    expect(app(EmailEventBus::class)->dispatch('user.registered', $this->recipient, ['stage' => 'eligible']))
        ->toBe(0)
        ->and($this->automation->runs()->count())->toBe(0);
})->with(['filters', 'trigger']);

it('rejects a definition update overtaken by enrollment after validation started', function (string $entrypoint) {
    $this->automation->update(['is_system' => true]);
    $enrolled = false;
    $contexts = app(EmailEventBus::class);
    $automation = $this->automation;
    $user = $this->recipient;
    \Illuminate\Support\Facades\DB::listen(function ($query) use (&$enrolled, $contexts, $automation, $user) {
        if (! $enrolled && str_contains($query->sql, 'email_templates') && str_contains($query->sql, 'select')) {
            $enrolled = true;
            $contexts->enrol($automation, $user, ['stage' => 'eligible']);
        }
    });
    $payload = $this->payload;
    $payload['steps'] = [['type' => 'send', 'template_key' => 'lifecycle.user-registered']];

    if ($entrypoint === 'update') {
        $this->putJson(
            route('admin.backoffice.email-automations.update', $this->automation->uuid),
            $payload,
        )->assertStatus(422)->assertJsonValidationErrors('steps');
    } elseif ($entrypoint === 'restore') {
        $this->postJson(route('admin.backoffice.email-automations.restore-shipped', $this->automation->uuid))
            ->assertStatus(422);
    } else {
        $this->artisan('email:automations:import', [
            '--path' => 'database/email-automations/onboarding.welcome.json',
            '--force' => true,
        ])->expectsOutputToContain('runs')->assertFailed();
    }

    expect($enrolled)->toBeTrue()
        ->and($this->automation->runs()->firstOrFail()->status)->toBe(EmailAutomationRun::STATUS_ACTIVE)
        ->and($this->automation->steps()->count())->toBe(2);
})->with(['update', 'restore', 'import']);
