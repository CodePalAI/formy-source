<?php

namespace App\Console\Commands;

use App\Models\Forms\Form;
use App\Service\Email\EmailEventBus;
use App\Service\Email\Recovery\RecoveryPolicy;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;

class SendFormNoResponsesWebhooks extends Command
{
    protected $signature = 'formy:send-form-no-responses-webhooks';

    protected $description = 'Fire an email trigger for forms with no responses two days after creation';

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

        Form::query()
            ->whereNull('no_responses_2d_checked_at')
            ->where('created_at', '<=', $now->copy()->subDays(2))
            ->where('created_at', '>=', $now->copy()->subDays(self::LOOKBACK_DAYS))
            ->doesntHave('submissions')
            ->with('creator')
            ->chunkById(200, function ($forms) use (&$queued) {
                foreach ($forms as $form) {
                    // Claim the form before dispatching so overlapping scheduler
                    // runs cannot queue a duplicate reminder. The base query
                    // leaves updated_at alone: it is part of every respondent's
                    // saved-draft key, and this bookkeeping is not a form edit.
                    $claimed = Form::query()
                        ->whereKey($form->id)
                        ->whereNull('no_responses_2d_checked_at')
                        ->toBase()
                        ->update(['no_responses_2d_checked_at' => Carbon::now()]);

                    if (! $claimed) {
                        continue;
                    }

                    // A first-activation customer is recovery's, and recovery
                    // already has two messages for exactly this situation —
                    // chosen by whether the form is a draft or published, which
                    // this sweep does not look at. Claiming and skipping keeps
                    // the two systems from both writing about one silent form.
                    if ($this->recovery->owns($form->creator?->created_at)) {
                        continue;
                    }

                    $this->events->dispatch('form.no_responses', $form);
                    $queued++;
                }
            });

        $this->line("No-response forms: {$queued} trigger(s) fired");

        return Command::SUCCESS;
    }
}
