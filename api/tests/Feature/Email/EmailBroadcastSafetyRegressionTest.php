<?php

use App\Models\Email\EmailBroadcast;
use App\Models\Email\EmailBroadcastRecipient;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\EmailBroadcastDispatcher;
use App\Service\Email\EmailDeliverabilityGuard;
use App\Service\Email\EmailSendWindow;
use App\Service\Email\TemplateMailer;
use App\Service\Email\TemplateSendOutcome;
use Illuminate\Mail\Events\MessageSent;
use Illuminate\Mail\MailManager;
use Illuminate\Mail\Transport\ArrayTransport;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Mail;
use Symfony\Component\Mailer\Envelope;
use Symfony\Component\Mailer\SentMessage;
use Symfony\Component\Mime\RawMessage;
use Tests\TestHelpers\EmailBroadcastTestHelpers;

uses(EmailBroadcastTestHelpers::class);

beforeEach(function () {
    $this->useBroadcastTransport();
    config()->set('email.send_window.categories', []);
    $this->template = EmailTemplate::factory()->create(['status' => EmailTemplate::STATUS_ACTIVE]);
    $this->broadcast = EmailBroadcast::factory()->create([
        'template_key' => $this->template->key,
        'audience_filter' => ['all' => []],
    ]);
});

function broadcastSafetyTransport(?Closure $beforeHandoff = null): ArrayTransport
{
    config()->set([
        'mail.default' => 'array',
        'mail.mailers.array' => ['transport' => 'array'],
        'email.ledger.enabled' => true,
    ]);
    $manager = new MailManager(app());
    if ($beforeHandoff !== null) {
        $manager->mailer()->setSymfonyTransport(new class ($beforeHandoff) extends ArrayTransport {
            public function __construct(private readonly Closure $beforeHandoff)
            {
                parent::__construct();
            }

            public function send(RawMessage $message, ?Envelope $envelope = null): ?SentMessage
            {
                ($this->beforeHandoff)();

                return parent::send($message, $envelope);
            }
        });
    }
    Mail::swap($manager);

    return $manager->mailer()->getSymfonyTransport();
}

it('honors a pause between claimed deliveries and resumes only the unsent recipients', function () {
    User::factory()->count(3)->create();
    $calls = 0;
    $dispatcher = null;
    $mailer = $this->mock(TemplateMailer::class);
    $mailer->shouldReceive('mailerName')->andReturn('array');
    $mailer->shouldReceive('dispatch')
        ->andReturnUsing(function () use (&$calls, &$dispatcher) {
            if (++$calls === 1) {
                $dispatcher->pause($this->broadcast->fresh());
            }

            return TemplateSendOutcome::accepted();
        });
    $dispatcher = app(EmailBroadcastDispatcher::class);
    $dispatcher->start($this->broadcast);

    expect($calls)->toBe(1)
        ->and($this->broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_PAUSED)
        ->and($this->broadcast->recipients()->where('status', 'pending')->count())->toBe(2)
        ->and($this->broadcast->recipients()->where('status', 'claimed')->count())->toBe(0);

    $dispatcher->start($this->broadcast->fresh());
    expect($calls)->toBe(3)
        ->and($this->broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_SENT)
        ->and($this->broadcast->fresh()->sent_count)->toBe(3);
});

it('never sends the remaining claims or overwrites cancellation after a stop during delivery', function (string $outcome) {
    User::factory()->count(3)->create();
    $calls = 0;
    $dispatcher = null;
    $mailer = $this->mock(TemplateMailer::class);
    $mailer->shouldReceive('mailerName')->andReturn('array');
    $mailer->shouldReceive('dispatch')
        ->andReturnUsing(function () use (&$calls, &$dispatcher, $outcome) {
            if (++$calls === 1) {
                $dispatcher->stop($this->broadcast->fresh(), 'stopped_by_admin');
            }

            if ($outcome === 'failed') {
                throw new RuntimeException('Transport interrupted');
            }

            return $outcome === 'sent' ? TemplateSendOutcome::accepted() : TemplateSendOutcome::refused('cancelled');
        });
    $dispatcher = app(EmailBroadcastDispatcher::class);
    $dispatcher->start($this->broadcast);

    expect($calls)->toBe(1)
        ->and($this->broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_CANCELLED)
        ->and($this->broadcast->fresh()->stopped_reason)->toBe('stopped_by_admin')
        ->and($this->broadcast->fresh()->sent_count)->toBe($outcome === 'sent' ? 1 : 0)
        ->and($this->broadcast->fresh()->skipped_count)->toBe($outcome === 'sent' ? 2 : 3)
        ->and($this->broadcast->fresh()->failed_count)->toBe(0)
        ->and($this->broadcast->recipients()->where('skip_reason', 'cancelled')->count())->toBe($outcome === 'sent' ? 2 : 3)
        ->and($this->broadcast->recipients()->whereNotNull('error')->count())->toBe(0)
        ->and($this->broadcast->recipients()->whereNotNull('claimed_at')->count())->toBe(0);
})->with(['sent', 'skipped', 'failed']);

it('records an actual in-flight handoff accepted after cancellation without sending the remaining claims', function () {
    $users = User::factory()->count(3)->create();
    $dispatcher = app(EmailBroadcastDispatcher::class);
    $transport = broadcastSafetyTransport(function () use ($dispatcher) {
        $dispatcher->stop($this->broadcast->fresh(), 'stopped_by_admin');
    });

    $dispatcher->start($this->broadcast);

    $recipient = $this->broadcast->recipients()->where('user_id', $users[0]->id)->firstOrFail();
    expect($transport->messages())->toHaveCount(1)
        ->and($recipient->status)->toBe(EmailBroadcastRecipient::STATUS_SENT)
        ->and($recipient->skip_reason)->toBeNull()
        ->and($recipient->claimed_at)->toBeNull()
        ->and($recipient->sent_at)->not->toBeNull()
        ->and($recipient->message->sent_at)->not->toBeNull()
        ->and($this->broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_CANCELLED)
        ->and($this->broadcast->fresh()->sent_count)->toBe(1)
        ->and($this->broadcast->fresh()->skipped_count)->toBe(2)
        ->and(EmailMessage::where('source_id', $this->broadcast->id)->count())->toBe(1);
});

it('does not let an accepted handoff overwrite a later unrelated recipient state', function (string $laterState) {
    User::factory()->count(2)->create();
    $dispatcher = app(EmailBroadcastDispatcher::class);
    $changed = null;
    $laterClaimedAt = null;
    $transport = broadcastSafetyTransport(function () use ($dispatcher, $laterState, &$changed, &$laterClaimedAt) {
        $changed = $this->broadcast->recipients()->orderBy('id')->firstOrFail();
        $laterClaimedAt = $laterState === 'claimed' ? now()->addMinute()->startOfSecond() : $changed->claimed_at;
        $dispatcher->stop($this->broadcast->fresh(), 'stopped_by_admin');
        $changed->refresh()->update([
            'status' => $laterState,
            'claimed_at' => $laterClaimedAt,
            'skip_reason' => $laterState === 'skipped' ? 'user_blocked' : null,
        ]);
    });

    $dispatcher->start($this->broadcast);

    expect($transport->messages())->toHaveCount(1)
        ->and($changed->fresh()->status)->toBe($laterState)
        ->and($changed->fresh()->claimed_at->equalTo($laterClaimedAt))->toBeTrue()
        ->and($changed->fresh()->skip_reason)->toBe($laterState === 'skipped' ? 'user_blocked' : null)
        ->and($changed->fresh()->email_message_id)->toBeNull()
        ->and($this->broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_CANCELLED);
})->with(['claimed', 'skipped']);

it('defers unsent claims when a temporary gate closes mid-batch and resumes them later', function (string $gate) {
    User::factory()->count(3)->create();
    $this->travelTo(Carbon::parse('2026-09-06 20:59:59', 'UTC'));
    config()->set([
        'email.send_window.categories' => ['lifecycle'],
        'email.send_window.timezone' => 'UTC',
        'email.send_window.shabbat' => false,
        'email.send_window.holidays' => false,
        'email.send_window.quiet_start' => 21,
        'email.send_window.quiet_end' => 8,
        'email.deliverability.enabled' => true,
        'email.deliverability.cache_seconds' => 0,
    ]);
    $transport = broadcastSafetyTransport();
    $guard = app(EmailDeliverabilityGuard::class);
    $delivered = 0;
    Event::listen(MessageSent::class, function () use ($gate, $guard, &$delivered) {
        if (++$delivered === 1) {
            if ($gate === 'quiet_hours') {
                $this->travelTo(Carbon::parse('2026-09-06 21:00:00', 'UTC'));
            } else {
                $guard->pause(EmailDeliverabilityGuard::REASON_MANUAL);
            }
        }
    });
    $dispatcher = app(EmailBroadcastDispatcher::class);

    $dispatcher->start($this->broadcast);
    $dispatcher->drain($this->broadcast->fresh());

    expect($transport->messages())->toHaveCount(1)
        ->and($this->broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_SENDING)
        ->and($this->broadcast->fresh()->sent_count)->toBe(1)
        ->and($this->broadcast->fresh()->skipped_count)->toBe(0)
        ->and($this->broadcast->recipients()->where('status', 'pending')->count())->toBe(2)
        ->and($this->broadcast->recipients()->whereNotNull('claimed_at')->count())->toBe(0)
        ->and($this->broadcast->recipients()->whereNotNull('skip_reason')->count())->toBe(0);

    if ($gate === 'quiet_hours') {
        expect(app(EmailSendWindow::class)->blockReason('lifecycle'))->toBe('quiet_hours');
        $this->travelTo(Carbon::parse('2026-09-07 09:00:00', 'UTC'));
    } else {
        expect($guard->isPaused())->toBeTrue();
        $guard->resume();
    }
    $dispatcher->drain($this->broadcast->fresh());

    expect($transport->messages())->toHaveCount(3)
        ->and($this->broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_SENT)
        ->and($this->broadcast->fresh()->sent_count)->toBe(3)
        ->and($this->broadcast->fresh()->skipped_count)->toBe(0);
})->with(['quiet_hours', 'reputation']);

it('defers a real mailer refusal when the reputation gate trips after the dispatchers last check', function () {
    User::factory()->count(3)->create();
    $transport = broadcastSafetyTransport();
    $blocked = false;
    $tripOnNextSend = true;
    $guard = $this->mock(EmailDeliverabilityGuard::class);
    $guard->shouldReceive('blockReason')->andReturnUsing(function () use (&$blocked) {
        return $blocked ? 'manual' : null;
    });
    $guard->shouldReceive('allows')->andReturnUsing(function () use (&$blocked, &$tripOnNextSend) {
        if ($tripOnNextSend) {
            $blocked = true;
            $tripOnNextSend = false;
        }

        return ! $blocked;
    });
    $dispatcher = app(EmailBroadcastDispatcher::class);

    $dispatcher->start($this->broadcast);
    expect($transport->messages())->toHaveCount(0)
        ->and($this->broadcast->recipients()->where('status', 'pending')->count())->toBe(3)
        ->and($this->broadcast->fresh()->skipped_count)->toBe(0)
        ->and($this->broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_SENDING);

    $blocked = false;
    $dispatcher->drain($this->broadcast->fresh());
    expect($transport->messages())->toHaveCount(3)
        ->and($this->broadcast->fresh()->sent_count)->toBe(3)
        ->and($this->broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_SENT);
});

it('stops unsent claims if the template becomes unavailable between actual deliveries', function (string $change) {
    User::factory()->count(3)->create();
    $transport = broadcastSafetyTransport();
    $delivered = 0;
    Event::listen(MessageSent::class, function () use (&$delivered, $change) {
        if (++$delivered === 1) {
            $change === 'deleted'
                ? $this->template->delete()
                : $this->template->update(['status' => EmailTemplate::STATUS_ARCHIVED]);
        }
    });

    app(EmailBroadcastDispatcher::class)->start($this->broadcast);

    expect($transport->messages())->toHaveCount(1)
        ->and($this->broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_CANCELLED)
        ->and($this->broadcast->fresh()->stopped_reason)->toBe('template_unavailable')
        ->and($this->broadcast->fresh()->sent_count)->toBe(1)
        ->and($this->broadcast->fresh()->skipped_count)->toBe(2)
        ->and($this->broadcast->recipients()->where('status', 'claimed')->count())->toBe(0);
})->with(['archived', 'deleted']);

it('does not drain a stale sending model after an authoritative pause', function () {
    User::factory()->count(2)->create();
    $dispatcher = app(EmailBroadcastDispatcher::class);
    $dispatcher->materialize($this->broadcast);
    $this->broadcast->update(['status' => EmailBroadcast::STATUS_SENDING]);
    $stale = $this->broadcast->fresh();
    $dispatcher->pause($this->broadcast->fresh());

    $dispatcher->drain($stale);

    $this->assertBroadcastSentCount(0);
    expect($this->broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_PAUSED);
});

it('rechecks recipient state rather than delivering an already skipped claim', function () {
    User::factory()->count(3)->create();
    $calls = 0;
    $mailer = $this->mock(TemplateMailer::class);
    $mailer->shouldReceive('mailerName')->andReturn('array');
    $mailer->shouldReceive('dispatch')
        ->andReturnUsing(function () use (&$calls) {
            if (++$calls === 1) {
                $next = $this->broadcast->recipients()->orderBy('id')->skip(1)->firstOrFail();
                $next->update([
                    'status' => EmailBroadcastRecipient::STATUS_SKIPPED,
                    'skip_reason' => 'cancelled',
                    'claimed_at' => null,
                ]);
            }

            return TemplateSendOutcome::accepted();
        });

    app(EmailBroadcastDispatcher::class)->start($this->broadcast);

    expect($calls)->toBe(2)
        ->and($this->broadcast->fresh()->sent_count)->toBe(2)
        ->and($this->broadcast->fresh()->skipped_count)->toBe(1);
});

it('rechecks live account eligibility after materialization', function (string $change, string $reason) {
    $unavailable = User::factory()->create();
    $eligible = User::factory()->create();
    $dispatcher = app(EmailBroadcastDispatcher::class);
    $dispatcher->materialize($this->broadcast);
    $this->broadcast->update(['status' => EmailBroadcast::STATUS_SENDING]);

    if ($change === 'blocked') {
        $unavailable->update(['blocked_at' => now()]);
    } else {
        $unavailable->delete();
        if ($change === 'null_fk') {
            $this->broadcast->recipients()->where('user_id', $unavailable->id)->update(['user_id' => null]);
        }
    }

    $dispatcher->drain($this->broadcast);

    $recipient = $this->broadcast->recipients()->where('email', $unavailable->email)->firstOrFail();
    expect($recipient->status)->toBe(EmailBroadcastRecipient::STATUS_SKIPPED)
        ->and($recipient->skip_reason)->toBe($reason)
        ->and($this->broadcast->recipients()->where('email', $eligible->email)->value('status'))->toBe('sent')
        ->and($this->broadcast->fresh()->sent_count)->toBe(1)
        ->and($this->broadcast->fresh()->skipped_count)->toBe(1);
    $this->assertBroadcastSentCount(1);
})->with([
    'deleted account' => ['deleted', 'user_unavailable'],
    'deleted account with nulled FK' => ['null_fk', 'user_unavailable'],
    'blocked account' => ['blocked', 'user_blocked'],
]);

it('never mails the old snapshot or silently retargets after an account changes email', function () {
    $user = User::factory()->create(['email' => 'original@example.test']);
    $dispatcher = app(EmailBroadcastDispatcher::class);
    $dispatcher->materialize($this->broadcast);
    $this->broadcast->update(['status' => EmailBroadcast::STATUS_SENDING]);
    $user->update(['email' => 'replacement@example.test']);
    $transport = broadcastSafetyTransport();

    $dispatcher->drain($this->broadcast);

    $recipient = $this->broadcast->recipients()->firstOrFail();
    expect($transport->messages())->toHaveCount(0)
        ->and($recipient->email)->toBe('original@example.test')
        ->and($recipient->status)->toBe(EmailBroadcastRecipient::STATUS_SKIPPED)
        ->and($recipient->skip_reason)->toBe('user_email_changed')
        ->and($this->broadcast->fresh()->skipped_count)->toBe(1);
});

it('keeps a snapshotted recipient eligible when only email normalization differs', function (string $email) {
    $user = User::factory()->create(['email' => 'recipient@example.test']);
    $dispatcher = app(EmailBroadcastDispatcher::class);
    $dispatcher->materialize($this->broadcast);
    $this->broadcast->update(['status' => EmailBroadcast::STATUS_SENDING]);
    $user->update(['email' => $email]);
    $transport = broadcastSafetyTransport();

    $dispatcher->drain($this->broadcast);

    expect($transport->messages())->toHaveCount(1)
        ->and($transport->messages()->first()->getOriginalMessage()->getTo()[0]->getAddress())
        ->toBe('recipient@example.test')
        ->and($this->broadcast->fresh()->sent_count)->toBe(1)
        ->and($this->broadcast->fresh()->skipped_count)->toBe(0);
})->with(['RECIPIENT@EXAMPLE.TEST', ' recipient@example.test ']);

it('rechecks account changes made during the first delivery before sending the next claim', function (string $change) {
    $users = User::factory()->count(2)->create();
    $calls = 0;
    $mailer = $this->mock(TemplateMailer::class);
    $mailer->shouldReceive('mailerName')->andReturn('array');
    $mailer->shouldReceive('dispatch')
        ->andReturnUsing(function () use (&$calls, $users, $change) {
            if (++$calls === 1) {
                $change === 'blocked'
                    ? $users[1]->update(['blocked_at' => now()])
                    : $users[1]->delete();
            }

            return TemplateSendOutcome::accepted();
        });

    app(EmailBroadcastDispatcher::class)->start($this->broadcast);

    expect($calls)->toBe(1)
        ->and($this->broadcast->fresh()->sent_count)->toBe(1)
        ->and($this->broadcast->fresh()->skipped_count)->toBe(1);
})->with(['blocked', 'deleted']);

it('does not resurrect a cancelled campaign through another admin transition', function (string $action) {
    $admin = User::factory()->create(['email' => 'broadcast-admin@example.test']);
    config()->set('opnform.admin_emails', [$admin->email]);
    $this->actingAs($admin);
    $this->broadcast->update([
        'status' => EmailBroadcast::STATUS_CANCELLED,
        'completed_at' => now(),
    ]);

    $payload = [
        'action' => $action,
    ] + ($action === 'schedule' ? ['scheduled_at' => now()->addHour()->toIso8601String()] : []);
    if (in_array($action, ['send', 'resume', 'schedule'], true)) {
        $review = $this->postJson('/admin/email-broadcasts/'.$this->broadcast->uuid.'/review', $payload)->assertOk();
        $payload['review_fingerprint'] = $review->json('fingerprint');
    }
    $this->postJson(route('admin.backoffice.email-broadcasts.transition', $this->broadcast->uuid), $payload)
        ->assertUnprocessable()->assertJsonValidationErrors('status');

    expect($this->broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_CANCELLED);
    $this->assertBroadcastSentCount(0);
})->with(['send', 'pause', 'resume', 'schedule', 'unschedule']);
