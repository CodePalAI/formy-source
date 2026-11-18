<?php

namespace App\Console\Commands;

use App\Models\Forms\Form;
use App\Service\Email\EmailEventBus;
use App\Service\Email\Recovery\RecoveryPolicy;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;

/**
 * Fires `form.never_shared` for a public form nobody has opened a day after it
 * first went live.
 *
 * A published form with zero views is not a form problem; the link simply has
 * not left the owner's screen. One email with the link and a WhatsApp button
 * is the whole intervention — the journey sends at most once per form, and the
 * engine applies the contact ceiling, consent and suppressions as for any
 * other proactive lifecycle message.
 */
class SendFormNeverSharedNudges extends Command
{
    protected $signature = 'formy:send-form-never-shared-nudges';

    protected $description = 'Fire an email trigger for public forms with no views a day after first publication';

    private const DELAY_HOURS = 24;

    // A form that has been live this long with nobody looking at it is past
    // the point a "share it" nudge is timely, and the window keeps a first
    // deploy from writing to every old form at once.
    private const LOOKBACK_DAYS = 3;

    public function __construct(
        private readonly EmailEventBus $events,
        private readonly RecoveryPolicy $recovery,
    ) {
        parent::__construct();
    }

    public function handle(): int
    {
        $now = Carbon::now();
        $queued = 0;
        // Only a journey that really sends takes over the two-day "no
        // responses yet" reminder; a shadow one must leave it to go out.
        $nudgeSends = $this->events->hasActiveAutomationFor('form.never_shared');

        Form::query()
            ->whereNull('never_shared_nudge_checked_at')
            ->where('visibility', 'public')
            ->where('publication_observed_at', '<=', $now->copy()->subHours(self::DELAY_HOURS))
            ->where('publication_observed_at', '>=', $now->copy()->subDays(self::LOOKBACK_DAYS))
            ->where(fn ($query) => $query->whereNull('closes_at')->orWhere('closes_at', '>', $now))
            ->whereHas('workspace')
            ->whereHas('creator', fn ($query) => $query->whereNull('blocked_at'))
            ->doesntHave('views')
            ->doesntHave('statistics')
            ->doesntHave('submissions')
            ->with('creator')
            ->chunkById(200, function ($forms) use (&$queued, $nudgeSends) {
                foreach ($forms as $form) {
                    // Claimed before dispatch so overlapping runs cannot queue
                    // a second reminder. Through the base query so updated_at,
                    // which keys respondents' saved drafts, stays untouched.
                    $claimed = Form::query()
                        ->whereKey($form->id)
                        ->whereNull('never_shared_nudge_checked_at')
                        ->toBase()
                        ->update(['never_shared_nudge_checked_at' => Carbon::now()]);

                    if (! $claimed) {
                        continue;
                    }

                    // First-activation customers belong to recovery, whose
                    // published-with-no-responses message already says "share
                    // it". Claiming and skipping keeps them from hearing it twice.
                    if ($this->recovery->owns($form->creator?->created_at)) {
                        continue;
                    }

                    // One "share it" reminder per form: this one says it
                    // sooner and better, so the no-responses sweep stands down.
                    // The two-day "no responses yet" reminder already went
                    // out (a form published late): one "share it" mail is enough.
                    if ($nudgeSends && $form->no_responses_2d_checked_at !== null) {
                        continue;
                    }
                    if ($nudgeSends) {
                        Form::query()
                            ->whereKey($form->id)
                            ->whereNull('no_responses_2d_checked_at')
                            ->toBase()
                            ->update(['no_responses_2d_checked_at' => Carbon::now()]);
                    }

                    $this->events->dispatch('form.never_shared', $form);
                    $queued++;
                }
            });

        $this->line("Never-shared forms: {$queued} trigger(s) fired");

        return Command::SUCCESS;
    }
}
