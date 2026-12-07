<?php

namespace App\Console\Commands;

use App\Models\Forms\FormSubmissionParticipant;
use App\Services\Signing\SigningMaintenance;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;

/**
 * Chase the people a document is waiting on, and retire the ones it will
 * never hear from.
 *
 * Both halves matter. Without reminders a chain quietly dies in somebody's
 * inbox; without expiry a signing link stays live indefinitely, and a
 * forwarded email from a year ago can still sign a contract.
 */
class ProcessSigningReminders extends Command
{
    protected $signature = 'formy:process-signing-reminders';

    protected $description = 'Send signing reminders and expire signing links that have run out of time';

    public function handle(): int
    {
        $expired = $this->expireOverdueParticipants();
        $reminded = $this->remindWaitingParticipants();

        $this->info("signing reminders: {$reminded} sent, {$expired} expired");

        return self::SUCCESS;
    }

    /**
     * Retire links that have run out of time.
     *
     * Expiring the participant is not enough on its own: a chain whose only
     * outstanding step has expired would otherwise sit in "in progress"
     * forever, which on the dashboard is indistinguishable from a manager who
     * is merely slow. The flow is closed so the owner can see it needs them.
     */
    private function expireOverdueParticipants(): int
    {
        $count = 0;
        $reference = now()->toImmutable();
        $maintenance = app(SigningMaintenance::class);

        FormSubmissionParticipant::query()
            ->whereIn('status', [
                FormSubmissionParticipant::STATUS_PENDING,
                FormSubmissionParticipant::STATUS_NOTIFIED,
                FormSubmissionParticipant::STATUS_VIEWED,
            ])
            ->whereNotNull('token_expires_at')
            ->where('token_expires_at', '<', $reference)
            ->chunkById(200, function ($participants) use (&$count, $reference, $maintenance) {
                foreach ($participants as $participant) {
                    if ($maintenance->expireParticipant($participant->id, $reference)) {
                        $count++;
                    }
                }
            });

        return $count;
    }

    /**
     * Nudge whoever a running chain is currently waiting on.
     *
     * Capped per participant. Chasing somebody indefinitely reads as
     * harassment and trains them to filter us, which breaks the next document
     * as well as this one.
     */
    private function remindWaitingParticipants(): int
    {
        $afterHours = max(1, (int) config('signing.reminders.after_hours', 72));
        $maxReminders = max(0, (int) config('signing.reminders.max_per_participant', 3));

        if ($maxReminders === 0) {
            return 0;
        }

        $threshold = now()->subHours($afterHours);
        $count = 0;
        $maintenance = app(SigningMaintenance::class);

        FormSubmissionParticipant::query()
            ->whereIn('status', [
                FormSubmissionParticipant::STATUS_NOTIFIED,
                FormSubmissionParticipant::STATUS_VIEWED,
            ])
            ->whereNotNull('invited_at')
            ->where('reminder_count', '<', $maxReminders)
            ->where(function ($query) use ($threshold) {
                $query->where(function ($q) use ($threshold) {
                    $q->whereNull('last_reminded_at')->where('invited_at', '<=', $threshold);
                })->orWhere('last_reminded_at', '<=', $threshold);
            })
            ->chunkById(100, function ($participants) use (&$count, $threshold, $maxReminders, $maintenance) {
                foreach ($participants as $participant) {
                    if ($maintenance->remindParticipant($participant->id, $threshold, $maxReminders)) {
                        $count++;
                    }
                }
            });

        if ($count > 0) {
            Log::info('signing.reminders.sent', ['count' => $count]);
        }

        return $count;
    }

}
