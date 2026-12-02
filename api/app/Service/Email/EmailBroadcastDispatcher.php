<?php

namespace App\Service\Email;

use App\Models\Email\EmailBroadcast;
use App\Models\Email\EmailBroadcastRecipient;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailMessageEvent;
use App\Models\Email\EmailSuppression;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Throwable;

/**
 * Runs broadcasts.
 *
 * Two phases, deliberately separated.
 *
 * **Materialise** resolves the audience once and writes a row per recipient.
 * Everything after that reads the rows, never the filter. A send that resolved
 * its audience live on every tick would mail an announcement to people who
 * signed up after it was written, and would change size underneath its own
 * progress bar.
 *
 * **Drain** then walks those rows at the configured rate. It is restartable at
 * any point, because progress is the rows' own status and not a cursor held
 * somewhere else.
 */
class EmailBroadcastDispatcher
{
    public function __construct(
        private readonly EmailAudienceResolver $audience,
        private readonly TemplateMailer $mailer,
        private readonly EmailSendWindow $window,
        private readonly EmailDeliverabilityGuard $deliverability,
        private readonly EmailBroadcastReview $reviewer,
        private readonly EmailBroadcastContext $contexts,
    ) {
    }

    /**
     * One scheduler tick: release what is due, then push every live broadcast
     * forward by one minute's worth of sending.
     *
     * @return array{released: int, sent: int, failed: int}
     */
    public function tick(): array
    {
        $released = $this->releaseScheduled();
        $sent = $released['sent'];
        $failed = $released['failed'];

        EmailBroadcast::query()
            ->where('status', EmailBroadcast::STATUS_SENDING)
            // Anything released a moment ago has already had its allowance for
            // this tick. Draining it again here would send at twice the
            // configured rate in a campaign's first minute — exactly when a
            // throttle matters most.
            ->whereNotIn('id', $released['ids'])
            ->orderBy('started_at')
            ->get()
            ->each(function (EmailBroadcast $broadcast) use (&$sent, &$failed) {
                $result = $this->drain($broadcast);
                $sent += $result['sent'];
                $failed += $result['failed'];
            });

        return ['released' => $released['count'], 'sent' => $sent, 'failed' => $failed];
    }

    /**
     * Start a broadcast now, whatever its schedule said.
     *
     * Sends the first batch immediately rather than waiting for the next
     * scheduler minute: an operator who presses "send now" and sees nothing
     * happen concludes the feature is broken, and presses it again.
     */
    public function start(
        EmailBroadcast $broadcast,
        ?string $reviewFingerprint = null,
        ?User $actor = null,
        bool $scheduledRelease = false,
    ): EmailBroadcast {
        $started = DB::transaction(function () use ($broadcast, $reviewFingerprint, $actor, $scheduledRelease) {
            $current = EmailBroadcast::query()->whereKey($broadcast->id)->lockForUpdate()->firstOrFail();
            if ($scheduledRelease && ($current->status !== EmailBroadcast::STATUS_SCHEDULED
                || $current->scheduled_at === null || $current->scheduled_at->isFuture())) {
                throw ValidationException::withMessages(['status' => __('This broadcast is no longer due for release.')]);
            }
            $review = $reviewFingerprint === null ? null
                : $this->reviewer->assertMatches($current, 'send', $reviewFingerprint);

            if (! config('email.broadcasts.enabled', true)) {
                throw ValidationException::withMessages(['broadcasts_enabled' => __('Email broadcasts are disabled.')]);
            }

            if ($current->status === EmailBroadcast::STATUS_SENDING) {
                return false;
            }

            if (! in_array($current->status, [
                EmailBroadcast::STATUS_DRAFT,
                EmailBroadcast::STATUS_SCHEDULED,
                EmailBroadcast::STATUS_PAUSED,
            ], true)) {
                throw ValidationException::withMessages(['status' => __('This broadcast cannot be started.')]);
            }

            $wasLocked = $current->audience_locked_at !== null;
            if ($review !== null) {
                $this->reviewer->approve($current, $review, $actor);
            }
            $this->materialize($current);
            if ($review !== null && ! $wasLocked) {
                $this->reviewer->assertMaterialized($current, $review);
            }

            $current->forceFill([
                'status' => EmailBroadcast::STATUS_SENDING,
                'started_at' => $current->started_at ?? now(),
                'paused_at' => null,
                'stopped_reason' => null,
            ])->save();

            return true;
        });

        // Do not hold a campaign lock across transport calls: pause and stop
        // must be able to take effect between individual deliveries.
        if ($started) {
            $this->drain($broadcast->refresh());
        }

        return $broadcast->refresh();
    }

    /**
     * Write the recipient list.
     *
     * Idempotent: the unique index on (broadcast, email) means a retry after a
     * partial failure fills in the gap rather than sending anybody twice. That
     * matters because this is the one operation here that can be interrupted
     * halfway through a large audience.
     */
    public function materialize(EmailBroadcast $broadcast): int
    {
        $written = DB::transaction(function () use ($broadcast) {
            $current = EmailBroadcast::query()->whereKey($broadcast->id)->lockForUpdate()->firstOrFail();

            if ($current->audience_locked_at !== null) {
                return $current->total_recipients;
            }

            $filter = $current->audience();
            $this->audience->validate($filter, 'audience_filter');
            $seen = [];
            $written = 0;

            $this->audience->resolve($filter)
                ->orderBy('users.id')
                ->select(['users.id', 'users.name', 'users.email'])
                ->chunk(500, function ($users) use ($current, &$seen, &$written) {
                    $rows = [];

                    foreach ($users as $user) {
                        $email = EmailSuppression::normalize($user->email);

                        // Two accounts can share an address through a rename
                        // or a team invite. One person, one copy.
                        if ($email === '' || isset($seen[$email])) {
                            continue;
                        }

                        $seen[$email] = true;

                        $rows[] = [
                            'email_broadcast_id' => $current->id,
                            'user_id' => $user->id,
                            'email' => $email,
                            'name' => $user->name,
                            'status' => EmailBroadcastRecipient::STATUS_PENDING,
                            'created_at' => now(),
                            'updated_at' => now(),
                        ];
                    }

                    if ($rows !== []) {
                        EmailBroadcastRecipient::query()->insertOrIgnore($rows);
                        $written += count($rows);
                    }
                });

            $current->forceFill([
                'audience_locked_at' => now(),
                'total_recipients' => $current->recipients()->count(),
            ])->save();

            return $written;
        });

        $broadcast->refresh();

        return $written;
    }

    /**
     * Send up to one tick's worth.
     *
     * @return array{sent: int, failed: int, skipped: int, uncertain: int}
     */
    public function drain(EmailBroadcast $broadcast, ?int $limit = null): array
    {
        $result = ['sent' => 0, 'failed' => 0, 'skipped' => 0, 'uncertain' => 0];
        $broadcast = $broadcast->fresh();

        if ($broadcast === null || $broadcast->status !== EmailBroadcast::STATUS_SENDING
            || ! config('email.broadcasts.enabled', true)) {
            return $result;
        }

        $template = $broadcast->template();

        if ($template === null || $template->status !== EmailTemplate::STATUS_ACTIVE) {
            // Archiving the template out from under a live send stops it
            // rather than substituting something else.
            $this->stop($broadcast, 'template_unavailable');

            return $result;
        }
        $template = $broadcast->renderTemplate($template);

        // A marketing broadcast that comes due on a Saturday waits for the
        // window to open. Unlike an automation step it is not rescheduled to a
        // precise time — the next tick inside the window picks it up.
        if ($this->window->blockReason($template->category)) {
            return $result;
        }

        // The reputation breaker, checked here and not only inside the mailer.
        // Per-recipient refusal would be wrong twice over: it would claim rows
        // and hand them back as failures, and it would work through the entire
        // audience doing so. Returning early leaves the campaign exactly where
        // it was, and the tick after the breaker is resumed carries on.
        if ($this->deliverability->blockReason($template->category)) {
            return $result;
        }

        $limit ??= max(1, $broadcast->throttle_per_minute);

        if ($this->reclaimStale($broadcast)) {
            return $result;
        }

        foreach ($this->claim($broadcast, $limit) as $recipient) {
            $outcome = $this->deliver($broadcast, $recipient);
            if ($outcome !== null) {
                $result[$outcome]++;
            }
        }

        DB::transaction(function () use ($broadcast) {
            $current = EmailBroadcast::query()->whereKey($broadcast->id)->lockForUpdate()->first();

            if ($current === null) {
                return;
            }

            $current->refreshCounters();

            // A reviewed resume acknowledges old uncertainty, but a newly
            // uncertain pause must remain visible even with no pending work.
            if (in_array($current->status, [EmailBroadcast::STATUS_SENDING, EmailBroadcast::STATUS_PAUSED], true)
                && $current->pendingCount() === 0
                && ! ($current->status === EmailBroadcast::STATUS_PAUSED && $current->stopped_reason === 'acceptance_unknown')) {
                $current->forceFill([
                    'status' => EmailBroadcast::STATUS_SENT,
                    'completed_at' => now(),
                ])->save();
            }
        });

        return $result;
    }

    public function pause(EmailBroadcast $broadcast): EmailBroadcast
    {
        DB::transaction(function () use ($broadcast) {
            $current = EmailBroadcast::query()->whereKey($broadcast->id)->lockForUpdate()->firstOrFail();

            if ($current->status === EmailBroadcast::STATUS_PAUSED) {
                return;
            }

            if ($current->status !== EmailBroadcast::STATUS_SENDING) {
                throw ValidationException::withMessages(['status' => __('Only a sending broadcast can be paused.')]);
            }

            $current->forceFill([
                'status' => EmailBroadcast::STATUS_PAUSED,
                'paused_at' => now(),
            ])->save();
        });

        return $broadcast->refresh();
    }

    public function resume(
        EmailBroadcast $broadcast,
        ?string $reviewFingerprint = null,
        ?User $actor = null,
    ): EmailBroadcast {
        DB::transaction(function () use ($broadcast, $reviewFingerprint, $actor) {
            $current = EmailBroadcast::query()->whereKey($broadcast->id)->lockForUpdate()->firstOrFail();
            $review = $reviewFingerprint === null ? null
                : $this->reviewer->assertMatches($current, 'resume', $reviewFingerprint);

            if ($current->status !== EmailBroadcast::STATUS_PAUSED) {
                throw ValidationException::withMessages(['status' => __('Only a paused broadcast can be resumed.')]);
            }
            if (! config('email.broadcasts.enabled', true)) {
                throw ValidationException::withMessages(['broadcasts_enabled' => __('Email broadcasts are disabled.')]);
            }
            if ($review !== null) {
                $this->reviewer->approve($current, $review, $actor);
            }

            $current->forceFill([
                'status' => EmailBroadcast::STATUS_SENDING,
                'paused_at' => null,
                'stopped_reason' => null,
            ])->save();
        });

        return $broadcast->refresh();
    }

    /**
     * Stop a broadcast for good.
     *
     * The remaining pending rows become `skipped`, so the final numbers add up
     * to the audience size and nothing is left looking like it is still on its
     * way.
     */
    public function stop(EmailBroadcast $broadcast, string $reason = 'cancelled'): EmailBroadcast
    {
        DB::transaction(function () use ($broadcast, $reason) {
            $current = EmailBroadcast::query()->whereKey($broadcast->id)->lockForUpdate()->firstOrFail();

            if ($current->status === EmailBroadcast::STATUS_CANCELLED) {
                return;
            }

            if ($current->status === EmailBroadcast::STATUS_SENT) {
                throw ValidationException::withMessages(['status' => __('A completed broadcast cannot be stopped.')]);
            }

            $current->forceFill([
                'status' => EmailBroadcast::STATUS_CANCELLED,
                'completed_at' => now(),
                'stopped_reason' => $reason,
            ])->save();

            $current->recipients()
                ->whereIn('status', [
                    EmailBroadcastRecipient::STATUS_PENDING,
                    EmailBroadcastRecipient::STATUS_CLAIMED,
                ])
                ->update([
                    'status' => EmailBroadcastRecipient::STATUS_SKIPPED,
                    // Retain a claimed row's lease until its worker settles:
                    // an in-flight transport may still accept that exact send.
                    'skip_reason' => EmailBroadcastRecipient::SKIP_CANCELLED,
                    'updated_at' => now(),
                ]);

            $current->refreshCounters();
        });

        return $broadcast->refresh();
    }

    /**
     * A seed send: the real template, the real data, one chosen address.
     *
     * Deliberately bypasses the recipient list so it can be run on a draft, as
     * many times as it takes to get the copy right.
     */
    public function sendTest(EmailBroadcast $broadcast, string $email, ?User $as = null): bool
    {
        return $this->testOutcome($broadcast, $email, $as)->isAccepted();
    }

    public function testOutcome(EmailBroadcast $broadcast, string $email, ?User $as = null): TemplateSendOutcome
    {
        $template = $broadcast->renderTemplate();
        if ($template === null) {
            return TemplateSendOutcome::refused('template_unavailable');
        }
        $email = EmailSuppression::normalize($email);
        $recipient = User::query()->whereRaw('LOWER(TRIM(email)) = ?', [$email])->orderBy('id')->first();
        $ledger = $this->contexts->configured($broadcast, fn () => $this->openMessage($template, $email, $recipient));

        return $this->dispatchMessage($broadcast, $template, $email, $recipient, $ledger, true);
    }

    /**
     * @return array{count: int, ids: array<int, int>, sent: int, failed: int}
     */
    private function releaseScheduled(): array
    {
        $due = EmailBroadcast::query()->dueForRelease()->get();
        $ids = [];
        $sent = 0;
        $failed = 0;

        foreach ($due as $broadcast) {
            try {
                $before = $broadcast->sent_count;
                $started = $this->start($broadcast, scheduledRelease: true);
                $ids[] = $broadcast->id;
                $sent += max(0, $started->sent_count - $before);
                $failed += max(0, $started->failed_count - $broadcast->failed_count);
            } catch (Throwable $e) {
                Log::error('Could not release a scheduled broadcast', [
                    'broadcast_id' => $broadcast->id,
                    'message' => $e->getMessage(),
                ]);
            }
        }

        return ['count' => count($ids), 'ids' => $ids, 'sent' => $sent, 'failed' => $failed];
    }

    /**
     * Take ownership of the next batch.
     *
     * The conditional update is what makes two overlapping ticks safe: a row
     * moves out of `pending` in the same statement that selects it, so the
     * second worker sees an empty set rather than a duplicate send.
     *
     * @return \Illuminate\Support\Collection<int, EmailBroadcastRecipient>
     */
    private function claim(EmailBroadcast $broadcast, int $limit)
    {
        return DB::transaction(function () use ($broadcast, $limit) {
            if (EmailBroadcast::query()->whereKey($broadcast->id)->lockForUpdate()->value('status')
                !== EmailBroadcast::STATUS_SENDING) {
                return collect();
            }

            $ids = $broadcast->recipients()
                ->where('status', EmailBroadcastRecipient::STATUS_PENDING)
                ->orderBy('id')
                ->limit($limit)
                ->lockForUpdate()
                ->pluck('id');

            if ($ids->isEmpty()) {
                return collect();
            }

            EmailBroadcastRecipient::query()
                ->whereIn('id', $ids)
                ->update([
                    'status' => EmailBroadcastRecipient::STATUS_CLAIMED,
                    'claimed_at' => now(),
                    'updated_at' => now(),
                ]);

            return EmailBroadcastRecipient::query()->whereIn('id', $ids)->orderBy('id')->get();
        });
    }

    /**
     * Resolve abandoned claims.
     *
     * A worker killed mid-send leaves rows in `claimed`. Without this they are
     * never retried and never counted, so a broadcast finishes reporting fewer
     * sends than recipients with nothing to explain the gap.
     *
     * The crash can land on either side of the send, though, and re-queueing
     * blindly mails whoever it had already reached a second time. So the ledger
     * decides: positive acceptance settles `sent`, definite refusal settles
     * its actual outcome, and an unconfirmed attempt becomes `uncertain`.
     * Only claims with no recorded attempt return to the queue.
     *
     * Waiting out the window first means a slow-but-alive send is not disturbed.
     *
     * @return bool Whether newly recovered uncertainty paused the campaign.
     */
    private function reclaimStale(EmailBroadcast $broadcast): bool
    {
        return DB::transaction(function () use ($broadcast): bool {
            $current = EmailBroadcast::query()->whereKey($broadcast->id)->lockForUpdate()->first();
            if ($current === null || $current->status !== EmailBroadcast::STATUS_SENDING) {
                return false;
            }

            $cutoff = now()->subMinutes((int) config('email.broadcasts.reclaim_after_minutes', 15));
            $stale = $current->recipients()
                ->where('status', EmailBroadcastRecipient::STATUS_CLAIMED)
                ->where('claimed_at', '<', $cutoff)
                ->orderBy('id')
                ->lockForUpdate()
                ->get(['id', 'email']);

            if ($stale->isEmpty()) {
                return false;
            }

            // Ascending, so the map holds the newest attempt for each address.
            $messages = EmailMessage::query()
                ->where('source_type', EmailBroadcast::class)
                ->where('source_id', $current->id)
                ->whereIn('to_email', $stale->pluck('email')->all())
                ->orderBy('id')
                ->get()->keyBy('to_email');

            [$recorded, $retry] = $stale->partition(fn ($r) => $messages->has($r->email));
            $newlyUncertain = false;

            foreach ($recorded as $recipient) {
                $message = $messages->get($recipient->email);
                $outcome = $this->ledgerOutcome($message);
                $status = $outcome->isAccepted() ? EmailBroadcastRecipient::STATUS_SENT
                    : ($outcome->isUncertain() ? EmailBroadcastRecipient::STATUS_UNCERTAIN
                        : ($message->status === EmailMessage::STATUS_FAILED
                            ? EmailBroadcastRecipient::STATUS_FAILED : EmailBroadcastRecipient::STATUS_SKIPPED));
                $updated = EmailBroadcastRecipient::whereKey($recipient->id)
                    ->where('status', EmailBroadcastRecipient::STATUS_CLAIMED)
                    ->where('claimed_at', '<', $cutoff)
                    ->update([
                        'status' => $status,
                        'claimed_at' => null,
                        'sent_at' => $outcome->isAccepted() ? ($message->sent_at ?? now()) : null,
                        'email_message_id' => $message->id,
                        'skip_reason' => $status === EmailBroadcastRecipient::STATUS_SKIPPED ? $outcome->reason : null,
                        'error' => in_array($status, ['failed', 'uncertain'], true)
                            ? ($message->error ?? $outcome->reason) : null,
                        'updated_at' => now(),
                    ]);
                $newlyUncertain = $newlyUncertain || ($updated === 1 && $status === EmailBroadcastRecipient::STATUS_UNCERTAIN);
            }

            if ($retry->isNotEmpty()) {
                EmailBroadcastRecipient::whereIn('id', $retry->pluck('id')->all())
                    ->where('status', EmailBroadcastRecipient::STATUS_CLAIMED)
                    ->where('claimed_at', '<', $cutoff)
                    ->update([
                        'status' => EmailBroadcastRecipient::STATUS_PENDING,
                        'claimed_at' => null,
                        'updated_at' => now(),
                    ]);
            }
            if ($newlyUncertain) {
                $current->forceFill([
                    'status' => EmailBroadcast::STATUS_PAUSED,
                    'paused_at' => now(),
                    'stopped_reason' => 'acceptance_unknown',
                ]);
                $current->refreshCounters();
            }

            return $newlyUncertain;
        });
    }

    /**
     * @return 'sent'|'failed'|'skipped'|'uncertain'|null
     */
    private function deliver(
        EmailBroadcast $broadcast,
        EmailBroadcastRecipient $recipient,
    ): ?string {
        $recipient = DB::transaction(function () use ($broadcast, $recipient) {
            $status = EmailBroadcast::query()->whereKey($broadcast->id)->lockForUpdate()->value('status');
            $current = $this->ownedClaim($recipient, $status === EmailBroadcast::STATUS_CANCELLED)
                ->lockForUpdate()->first();

            if ($current === null) {
                return null;
            }

            if ($status !== EmailBroadcast::STATUS_SENDING) {
                if ($status === EmailBroadcast::STATUS_PAUSED) {
                    $this->deferDelivery($current);
                } elseif ($status === EmailBroadcast::STATUS_CANCELLED) {
                    $this->ownedClaim($current, true)->update([
                        'status' => EmailBroadcastRecipient::STATUS_SKIPPED,
                        'claimed_at' => null,
                        'skip_reason' => EmailBroadcastRecipient::SKIP_CANCELLED,
                    ]);
                }

                return null;
            }

            return $current;
        });

        if ($recipient === null) {
            return null;
        }

        $template = $broadcast->template();

        if ($template === null || $template->status !== EmailTemplate::STATUS_ACTIVE) {
            $this->stop($broadcast, 'template_unavailable');

            return $this->finishDelivery($recipient, 'skipped', [
                'skip_reason' => EmailBroadcastRecipient::SKIP_CANCELLED,
            ]);
        }
        $template = $broadcast->renderTemplate($template);

        $user = $recipient->user()->first();

        if ($user === null || trim((string) $user->email) === '') {
            return $this->finishDelivery($recipient, 'skipped', ['skip_reason' => 'user_unavailable']);
        }

        if ($user->blocked_at !== null) {
            return $this->finishDelivery($recipient, 'skipped', ['skip_reason' => 'user_blocked']);
        }

        if (Str::lower(trim($user->email)) !== Str::lower(trim($recipient->email))) {
            return $this->finishDelivery($recipient, 'skipped', ['skip_reason' => 'user_email_changed']);
        }
        if (filter_var($recipient->email, FILTER_VALIDATE_EMAIL) === false) {
            return $this->finishDelivery($recipient, 'skipped', ['skip_reason' => 'invalid_email']);
        }

        if ($this->temporarilyBlocked($template)) {
            $this->deferDelivery($recipient);

            return null;
        }

        $message = $this->contexts->configured(
            $broadcast,
            fn () => $this->openMessage($template, $recipient->email, $user, $broadcast),
        );
        $outcome = $this->dispatchMessage($broadcast, $template, $recipient->email, $user, $message);
        if ($outcome->isRefused() && $outcome->reason === 'deliverability_paused') {
            $message->advanceStatus(EmailMessage::STATUS_CANCELLED);
            $message->save();
            $this->deferDelivery($recipient);

            return null;
        }
        $status = $outcome->isAccepted() ? 'sent' : ($outcome->isUncertain() ? 'uncertain'
            : ($message->fresh()->status === EmailMessage::STATUS_FAILED ? 'failed' : 'skipped'));

        return $this->finishDelivery($recipient, $status, [
            'sent_at' => $status === 'sent' ? now() : null,
            'email_message_id' => $message->id,
            'skip_reason' => $status === 'skipped' ? $outcome->reason : null,
            'error' => in_array($status, ['failed', 'uncertain'], true) ? ($message->fresh()->error ?? $outcome->reason) : null,
        ]);
    }

    private function temporarilyBlocked(EmailTemplate $template): bool
    {
        return ! config('email.broadcasts.enabled', true)
            || $this->window->blockReason($template->category) !== null
            || $this->deliverability->blockReason($template->category) !== null;
    }

    private function deferDelivery(EmailBroadcastRecipient $recipient): void
    {
        $this->ownedClaim($recipient)->update([
            'status' => EmailBroadcastRecipient::STATUS_PENDING,
            'claimed_at' => null,
        ]);
    }

    private function ownedClaim(EmailBroadcastRecipient $recipient, bool $includingCancelled = false): Builder
    {
        return EmailBroadcastRecipient::query()
            ->whereKey($recipient->id)
            ->where('email_broadcast_id', $recipient->email_broadcast_id)
            ->where('claimed_at', $recipient->claimed_at)
            ->where(function (Builder $query) use ($includingCancelled) {
                $query->where('status', EmailBroadcastRecipient::STATUS_CLAIMED);

                if ($includingCancelled) {
                    $query->orWhere(fn (Builder $cancelled) => $cancelled
                        ->where('status', EmailBroadcastRecipient::STATUS_SKIPPED)
                        ->where('skip_reason', EmailBroadcastRecipient::SKIP_CANCELLED));
                }
            });
    }

    /**
     * A positive handoff may outlive a stop, but only the original lease can
     * settle that cancelled row. A different claim or skip reason wins.
     *
     * @param  'sent'|'failed'|'skipped'|'uncertain'  $outcome
     * @return 'sent'|'failed'|'skipped'|'uncertain'|null
     */
    private function finishDelivery(EmailBroadcastRecipient $recipient, string $outcome, array $attributes): ?string
    {
        return DB::transaction(function () use ($recipient, $outcome, $attributes) {
            $status = EmailBroadcast::query()->whereKey($recipient->email_broadcast_id)
                ->lockForUpdate()->value('status');

            if ($status === null) {
                return null;
            }

            if ($outcome === 'sent') {
                $attributes['skip_reason'] = null;
                $attributes['error'] = null;
            }

            $updated = $this->ownedClaim(
                $recipient,
                in_array($outcome, ['sent', 'uncertain'], true) && $status === EmailBroadcast::STATUS_CANCELLED,
            )->update($attributes + [
                'status' => $outcome,
                'claimed_at' => null,
            ]);

            if ($updated === 0 && $status === EmailBroadcast::STATUS_CANCELLED && $outcome !== 'sent') {
                $this->ownedClaim($recipient, true)
                    ->where('status', EmailBroadcastRecipient::STATUS_SKIPPED)
                    ->update(['claimed_at' => null]);
            }
            if ($updated === 1 && $outcome === 'uncertain' && $status === EmailBroadcast::STATUS_SENDING) {
                EmailBroadcast::query()->whereKey($recipient->email_broadcast_id)->update([
                    'status' => EmailBroadcast::STATUS_PAUSED,
                    'paused_at' => now(),
                    'stopped_reason' => 'acceptance_unknown',
                ]);
            }

            return $updated === 1 ? $outcome : null;
        });
    }

    private function openMessage(
        EmailTemplate $template,
        string $email,
        ?User $user,
        ?EmailBroadcast $broadcast = null,
    ): EmailMessage {
        return EmailMessage::create([
            'template_key' => $template->key,
            'mailable_class' => \App\Mail\Email\RenderedTemplateMail::class,
            'category' => $template->category,
            'status' => EmailMessage::STATUS_QUEUED,
            'subject' => '',
            'to_email' => $email,
            'to_name' => $user?->name,
            'user_id' => $user?->id,
            'source_type' => $broadcast === null ? null : EmailBroadcast::class,
            'source_id' => $broadcast?->id,
            'initiation' => EmailMessage::INITIATION_PROACTIVE,
            'mailer' => $this->mailer->mailerName($template),
            'provider' => $this->mailer->mailerName($template),
            'metadata' => ['template_version' => $template->version],
        ]);
    }

    private function dispatchMessage(
        EmailBroadcast $broadcast,
        EmailTemplate $template,
        string $email,
        ?User $user,
        EmailMessage $message,
        bool $test = false,
    ): TemplateSendOutcome {
        try {
            $outcome = $this->contexts->configured($broadcast, fn () => $this->mailer->dispatch(
                template: $template,
                email: $email,
                data: $this->contexts->build($broadcast, $user, $email),
                user: $user,
                subjectPrefix: $test ? '[TEST] ' : null,
                broadcastId: $test ? null : $broadcast->id,
                bypassDeliverabilityGuard: $test,
                ledgerMessage: $message,
                captureTransportErrors: true,
                approvedSender: $broadcast->dispatch_snapshot['sender'] ?? null,
            ));
        } catch (Throwable $exception) {
            $message->forceFill(['error' => Str::limit($exception->getMessage(), 500)])->save();
            app(EmailMessageRecorder::class)->record($message, EmailMessageEvent::SEND_FAILED);

            return TemplateSendOutcome::refused('template_unrenderable', $message);
        }

        if ($outcome->isRefused() && $outcome->reason === 'consent_blocked') {
            $reason = $message->fresh()->suppression_reason
                ?? app(EmailConsentService::class)->blockReason($email, $template->category, $user)
                ?? 'suppressed';
            $message->forceFill(['suppression_reason' => $reason])->save();
            app(EmailMessageRecorder::class)->record(
                $message,
                EmailMessageEvent::SUPPRESSED,
                'consent:'.$message->uuid,
                metadata: ['reason' => $reason],
            );

            return TemplateSendOutcome::refused($reason, $message);
        }
        if ($outcome->isUncertain()) {
            $message->forceFill(['error' => $outcome->reason])->save();
        }

        return new TemplateSendOutcome($outcome->outcome, $outcome->reason, $message);
    }

    private function ledgerOutcome(EmailMessage $message): TemplateSendOutcome
    {
        if ($message->sent_at !== null || in_array($message->status, [
            EmailMessage::STATUS_SENT, EmailMessage::STATUS_DELIVERED,
            EmailMessage::STATUS_BOUNCED, EmailMessage::STATUS_COMPLAINED,
        ], true)) {
            return TemplateSendOutcome::accepted($message);
        }

        return match ($message->status) {
            EmailMessage::STATUS_SUPPRESSED => TemplateSendOutcome::refused($message->suppression_reason ?? 'suppressed', $message),
            EmailMessage::STATUS_FAILED => TemplateSendOutcome::refused('delivery_failed', $message),
            EmailMessage::STATUS_CANCELLED, EmailMessage::STATUS_SHADOW => TemplateSendOutcome::refused('cancelled', $message),
            default => TemplateSendOutcome::uncertain('acceptance_unknown', $message),
        };
    }
}
