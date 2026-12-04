<?php

use App\Mail\Email\RenderedTemplateMail;
use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\EmailAutomationEngine;
use App\Service\Email\EmailContextBuilder;
use App\Service\Email\EmailDeliverabilityGuard;
use App\Service\Email\EmailEventBus;
use App\Service\Email\TemplateMailer;
use Illuminate\Mail\MailManager;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Symfony\Component\Mailer\Exception\TransportException;
use Symfony\Component\Mailer\SentMessage;
use Symfony\Component\Mailer\Transport\AbstractTransport;

beforeEach(function () {
    Mail::fake();
    config()->set('email.automations.enabled', true);
    config()->set('email.send_window.categories', []);
    config()->set('opnform.admin_emails', ['runtime-admin@example.test']);
});

it('does not hand off mail until the producer transaction commits', function () {
    $user = User::factory()->create();
    $template = EmailTemplate::factory()->active()->transactional()->create();
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)
        ->create(['position' => 1]);

    expect(function () use ($automation, $user) {
        DB::transaction(function () use ($automation, $user) {
            app(EmailEventBus::class)->enrol($automation, $user);
            Mail::assertNothingSent();
            throw new RuntimeException('Producer transaction failed');
        });
    })->toThrow(RuntimeException::class, 'Producer transaction failed');

    Mail::assertNothingSent();
    expect(EmailAutomationRun::where('email_automation_id', $automation->id)->count())->toBe(0);

    DB::transaction(function () use ($automation, $user) {
        app(EmailEventBus::class)->enrol($automation, $user);
        Mail::assertNothingSent();
    });
    Mail::assertSent(RenderedTemplateMail::class, 1);
    expect(EmailAutomationRun::where('email_automation_id', $automation->id)->sole()->status)
        ->toBe(EmailAutomationRun::STATUS_COMPLETED);
});

it('retains the step when the mailer rejects after the breaker closes', function () {
    config()->set('email.deliverability.enabled', true);
    config()->set('email.deliverability.cache_seconds', 0);
    $guard = app(EmailDeliverabilityGuard::class);
    $calls = 0;
    $this->mock(TemplateMailer::class)->shouldReceive('send')->twice()
        ->andReturnUsing(function () use ($guard, &$calls) {
            if (++$calls === 1) {
                $guard->pause(EmailDeliverabilityGuard::REASON_MANUAL);

                return false;
            }

            return true;
        });
    $user = User::factory()->create();
    $template = EmailTemplate::factory()->active()->create();
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)
        ->create(['position' => 1]);

    $run = app(EmailEventBus::class)->enrol($automation, $user);
    expect($run->fresh()->status)->toBe(EmailAutomationRun::STATUS_ACTIVE)
        ->and($run->fresh()->current_position)->toBe(1)
        ->and($run->fresh()->next_run_at->greaterThan(now()))->toBeTrue();

    $guard->resume();
    $this->travel(5)->minutes();
    app(EmailAutomationEngine::class)->tick();
    expect($calls)->toBe(2)
        ->and($run->fresh()->status)->toBe(EmailAutomationRun::STATUS_COMPLETED);
});

it('retains valid UTF-8 failure messages in the run API', function () {
    $this->actingAs(User::factory()->create(['email' => 'runtime-admin@example.test']));
    $message = str_repeat("\u{05E9}", 220);
    $this->mock(TemplateMailer::class)->shouldReceive('send')->once()
        ->andThrow(new RuntimeException($message));
    $user = User::factory()->create();
    $template = EmailTemplate::factory()->active()->transactional()->create();
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)
        ->create(['position' => 1]);

    app(EmailEventBus::class)->enrol($automation, $user);

    $this->getJson('/admin/email-automations/'.$automation->uuid.'/runs')
        ->assertOk()->assertJsonPath('data.0.status', EmailAutomationRun::STATUS_FAILED)
        ->assertJsonPath('data.0.exit_reason', mb_substr($message, 0, 191));
});

it('reports immediate dunning coverage only when an active automation matches its stage', function () {
    $bus = app(EmailEventBus::class);
    EmailAutomation::factory()->create([
        'trigger_event' => 'subscription.past_due',
        'trigger_filters' => ['stage' => 'day_3'],
    ]);

    expect($bus->hasActiveAutomationFor('subscription.past_due', ['stage' => 'payment_failed']))->toBeFalse()
        ->and($bus->hasActiveAutomationFor('subscription.past_due', ['stage' => 'day_3']))->toBeTrue();

    $immediate = EmailAutomation::factory()->shadow()->create([
        'trigger_event' => 'subscription.past_due',
        'trigger_filters' => ['stage' => 'payment_failed'],
    ]);
    expect($bus->hasActiveAutomationFor('subscription.past_due', ['stage' => 'payment_failed']))->toBeFalse();

    $immediate->update(['status' => EmailAutomation::STATUS_ACTIVE]);
    expect($bus->hasActiveAutomationFor('subscription.past_due', ['stage' => 'payment_failed']))->toBeTrue();

    $immediate->update(['trigger_filters' => null]);
    expect($bus->hasActiveAutomationFor('subscription.past_due'))->toBeTrue();
});

it('binds delivery-time verification links to the unchanged run recipient ignoring case', function (
    string $currentEmail,
    bool $canSend,
) {
    $originalEmail = 'original@example.test';
    $user = User::factory()->create([
        'email' => $originalEmail,
        'email_verified_at' => null,
    ]);
    $template = EmailTemplate::factory()->active()->transactional()->create([
        'body_format' => EmailTemplate::FORMAT_HTML,
        'content' => ['he' => [
            'subject' => 'Verify your email',
            'html' => '<a href="{{ verification_url }}">Verify</a>',
        ]],
    ]);
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.email_unverified']);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)
        ->create(['position' => 2]);
    $run = app(EmailEventBus::class)->enrol($automation, $user);
    $context = $run->context;
    $stale = $run->fresh(['automation', 'user', 'subject']);

    DB::table('users')->where('id', $user->id)->update(['email' => $currentEmail]);
    $this->travel(61)->minutes();
    app(EmailAutomationEngine::class)->advance($stale);
    $run->refresh();

    expect($run->email)->toBe($originalEmail)
        ->and($user->fresh()->email)->toBe($currentEmail)
        ->and($run->context)->toBe($context)
        ->and(json_encode($run->context))->not->toContain('signature=')
        ->and($automation->runs()->count())->toBe(1);

    if ($canSend) {
        Mail::assertSentCount(1);
        Mail::assertSent(RenderedTemplateMail::class, fn (RenderedTemplateMail $mail) => $mail->hasTo($originalEmail)
            && str_contains($mail->bodyHtml, 'signature='));
        expect($run->status)->toBe(EmailAutomationRun::STATUS_COMPLETED);
    } else {
        Mail::assertNothingSent();
        expect($run->status)->toBe(EmailAutomationRun::STATUS_FAILED)
            ->and($run->current_position)->toBe(2)
            ->and($run->exit_reason)->toBe(EmailContextBuilder::REASON_VERIFICATION_RECIPIENT_INELIGIBLE);
    }
})->with([
    'changed address' => ['new-address@example.test', false],
    'case-only change' => ['Original@Example.Test', true],
]);

it('retains the actual failed send and retries only that step after transport recovery', function (bool $delayed) {
    $this->actingAs(User::factory()->create(['email' => 'runtime-admin@example.test']));
    $user = User::factory()->create();
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    $position = 1;

    if ($delayed) {
        EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)
            ->create(['position' => $position++]);
    }

    foreach (['first', 'failing', 'last'] as $name) {
        $template = EmailTemplate::factory()->active()->transactional()->create([
            'key' => 'transactional.retry-'.$name,
            'body_format' => EmailTemplate::FORMAT_HTML,
            'content' => ['he' => ['subject' => $name, 'html' => '<p>Retry regression</p>']],
        ]);
        EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)
            ->create(['position' => $position++]);
    }

    $transport = new class () extends AbstractTransport {
        public bool $failing = true;
        public array $sentSubjects = [];

        public function __toString(): string
        {
            return 'automation-regression';
        }

        protected function doSend(SentMessage $message): void
        {
            $subject = $message->getOriginalMessage()->getSubject();

            if ($this->failing && $subject === 'failing') {
                throw new TransportException('Automation transport unavailable');
            }

            $this->sentSubjects[] = $subject;
        }
    };
    $manager = new MailManager(app());
    $manager->mailer()->setSymfonyTransport($transport);
    Mail::swap($manager);

    $opened = app(EmailEventBus::class)->dispatch('user.registered', $user);

    if ($delayed) {
        $this->travel(61)->minutes();
        expect(app(EmailAutomationEngine::class)->tick())->toBe(['processed' => 0, 'failed' => 1]);
    }

    $run = $automation->runs()->firstOrFail();
    $failedPosition = $delayed ? 3 : 2;

    expect($run->status)->toBe(EmailAutomationRun::STATUS_FAILED)
        ->and($run->exit_reason)->toContain('Automation transport unavailable')
        ->and($run->current_position)->toBe($failedPosition)
        ->and($transport->sentSubjects)->toBe(['first'])
        ->and($opened)->toBe(1);

    $transport->failing = false;
    $retry = route('admin.backoffice.email-automations.runs.retry', [$automation->uuid, $run->id]);
    $this->postJson($retry)->assertOk()->assertJsonPath('current_position', $failedPosition);
    $this->postJson($retry)->assertStatus(422);

    app(EmailAutomationEngine::class)->tick();
    app(EmailAutomationEngine::class)->tick();
    app(EmailAutomationEngine::class)->advance($run);

    expect($run->fresh()->status)->toBe(EmailAutomationRun::STATUS_COMPLETED)
        ->and($transport->sentSubjects)->toBe(['first', 'failing', 'last']);
})->with(['immediate' => false, 'scheduled' => true]);

it('retains an unavailable template step for an actual retry after restoration', function () {
    $this->actingAs(User::factory()->create(['email' => 'runtime-admin@example.test']));
    $user = User::factory()->create();
    $template = EmailTemplate::factory()->create(['status' => EmailTemplate::STATUS_ARCHIVED]);
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)
        ->create(['position' => 1]);

    app(EmailEventBus::class)->dispatch('user.registered', $user);
    $run = $automation->runs()->firstOrFail();

    expect($run->status)->toBe(EmailAutomationRun::STATUS_FAILED)
        ->and($run->current_position)->toBe(1);

    $template->update(['status' => EmailTemplate::STATUS_ACTIVE]);
    $this->postJson(route('admin.backoffice.email-automations.runs.retry', [$automation->uuid, $run->id]))
        ->assertOk();
    app(EmailAutomationEngine::class)->tick();
    app(EmailAutomationEngine::class)->tick();

    Mail::assertSentCount(1);
    expect($run->fresh()->status)->toBe(EmailAutomationRun::STATUS_COMPLETED);
});

it('does not let a stale worker complete or skip another workers waiting run', function () {
    $user = User::factory()->create();
    $template = EmailTemplate::factory()->active()->create();
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)
        ->create(['position' => 2]);
    $run = EmailAutomationRun::factory()->for($automation, 'automation')->create([
        'user_id' => $user->id,
        'context' => ['user' => ['first_name' => 'Test']],
    ]);
    $first = $run->fresh(['automation.steps']);
    $second = $run->fresh(['automation.steps']);

    $engine = app(EmailAutomationEngine::class);
    $engine->advance($first);
    $waitingUntil = $run->fresh()->next_run_at;
    $engine->advance($second);

    expect($run->fresh()->status)->toBe(EmailAutomationRun::STATUS_ACTIVE)
        ->and($run->fresh()->current_position)->toBe(2)
        ->and($run->fresh()->next_run_at->equalTo($waitingUntil))->toBeTrue();
    Mail::assertNothingSent();

    $this->travel(61)->minutes();
    $engine->tick();
    $engine->advance($second);

    Mail::assertSentCount(1);
    expect($run->fresh()->status)->toBe(EmailAutomationRun::STATUS_COMPLETED);
});

it('excludes non-runnable journeys before applying the tick limit', function (string $status) {
    $user = User::factory()->create();
    $template = EmailTemplate::factory()->active()->create();
    $bus = app(EmailEventBus::class);
    $automations = [];

    foreach (['older', 'later'] as $index => $name) {
        $automation = EmailAutomation::factory()->create([
            'key' => 'runtime.'.$name,
            'trigger_event' => 'user.registered',
        ]);
        EmailAutomationStep::factory()->for($automation, 'automation')->wait(60 + $index)
            ->create(['position' => 1]);
        EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)
            ->create(['position' => 2]);
        $bus->enrol($automation, $user);
        $automations[] = $automation;
    }

    $automations[0]->update(['status' => $status]);
    $this->travel(62)->minutes();

    expect(app(EmailAutomationEngine::class)->tick(1))->toBe(['processed' => 1, 'failed' => 0])
        ->and($automations[1]->runs()->firstOrFail()->status)->toBe(EmailAutomationRun::STATUS_COMPLETED)
        ->and($automations[0]->runs()->firstOrFail()->status)->toBe(EmailAutomationRun::STATUS_ACTIVE);
    Mail::assertSentCount(1);
})->with([EmailAutomation::STATUS_PAUSED, EmailAutomation::STATUS_DRAFT]);

it('honours an exit while paused and never resumes the cancelled send', function () {
    $user = User::factory()->create();
    $template = EmailTemplate::factory()->active()->create();
    $automation = EmailAutomation::factory()->create([
        'trigger_event' => 'user.registered',
        'exit_events' => ['user.activated'],
    ]);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)
        ->create(['position' => 2]);
    $bus = app(EmailEventBus::class);
    $bus->dispatch('user.registered', $user);
    $stale = $automation->runs()->with('automation.steps')->firstOrFail();
    $automation->update(['status' => EmailAutomation::STATUS_PAUSED]);
    $bus->dispatch('user.activated', $user);
    $automation->update(['status' => EmailAutomation::STATUS_ACTIVE]);
    $this->travel(61)->minutes();
    app(EmailAutomationEngine::class)->advance($stale);
    app(EmailAutomationEngine::class)->tick();

    expect($stale->fresh()->status)->toBe(EmailAutomationRun::STATUS_EXITED)
        ->and($stale->fresh()->exit_reason)->toBe('event:user.activated');
    Mail::assertNothingSent();
});

it('rolls back a failing step to a savepoint without poisoning the enclosing transaction', function () {
    $user = User::factory()->create();
    $template = EmailTemplate::factory()->active()->create();
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)
        ->create(['position' => 1]);

    $this->mock(\App\Service\Email\TemplateMailer::class)
        ->shouldReceive('send')->once()->andReturnUsing(function () use ($user) {
            DB::table('users')->insert([
                'email' => $user->email,
                'name' => 'Duplicate',
                'password' => 'not-a-secret',
            ]);
        });

    DB::transaction(function () use ($automation, $user) {
        app(EmailEventBus::class)->dispatch('user.registered', $user);
        app(EmailAutomationEngine::class)->advance($automation->runs()->firstOrFail());
        $user->update(['name' => 'Transaction survived']);

        expect($automation->runs()->firstOrFail()->status)->toBe(EmailAutomationRun::STATUS_FAILED)
            ->and($automation->runs()->firstOrFail()->current_position)->toBe(1);
    });

    expect($user->fresh()->name)->toBe('Transaction survived');
});
