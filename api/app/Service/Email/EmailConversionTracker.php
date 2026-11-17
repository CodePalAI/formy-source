<?php

namespace App\Service\Email;

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailMessage;
use App\Models\Forms\Form;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Decides whether an email caused the thing that happened next.
 *
 * Attribution is a claim, so the rules are deliberately narrow and stated
 * rather than inferred:
 *
 * 1. The automation has to have declared the goal **in advance**. Choosing the
 *    goal after seeing the numbers is how any journey can be made to look
 *    successful.
 * 2. The run has to have actually sent something. A run that was skipped by a
 *    condition cannot take credit for a user who converted anyway — that is the
 *    control group, and counting it would make every journey look effective.
 * 3. The goal has to happen inside a window measured from the last email sent.
 *    Outside it, the credit belongs to something else.
 * 4. A run converts once.
 *
 * Rule 2 is the one that matters most. Without it, "conversion rate" measures
 * how often the goal happens at all, which the email has nothing to do with.
 */
class EmailConversionTracker
{
    /** Used when an automation names a goal but no window. Seven days. */
    public const DEFAULT_WINDOW_HOURS = 168;

    public function __construct(private readonly EmailContextBuilder $contexts)
    {
    }

    /**
     * Record conversions this event closes.
     *
     * @return int  How many runs converted.
     */
    public function record(string $event, mixed $subject, ?Carbon $at = null): int
    {
        if ($at === null && $subject instanceof Form
            && in_array($event, ['form.created', 'form.first_submission'], true)) {
            $occurredAt = DB::table('form_email_events')
                ->where('form_id', $subject->id)
                ->where('event_key', $event)
                ->value('created_at');

            $at = $occurredAt ? Carbon::parse($occurredAt) : null;
        }
        $at ??= now();

        $automations = EmailAutomation::query()
            ->where('goal_event', $event)
            ->get();

        if ($automations->isEmpty()) {
            return 0;
        }

        // Without something to scope to, "runs of this automation" means every
        // run of it, and one anonymous event would convert the entire journey
        // at once. Better to record nothing than to record a number that is
        // wrong in the flattering direction.
        if (! $subject instanceof Model || ! $this->contexts->recipientFor($subject) instanceof User) {
            return 0;
        }

        $converted = 0;

        foreach ($automations as $automation) {
            $converted += $this->recordFor($automation, $event, $subject, $at);
        }

        return $converted;
    }

    private function recordFor(EmailAutomation $automation, string $event, mixed $subject, Carbon $at): int
    {
        $window = $automation->goal_window_hours ?: self::DEFAULT_WINDOW_HOURS;
        $earliest = $at->copy()->subHours($window);
        $recipient = $this->contexts->recipientFor($subject);

        $runs = EmailAutomationRun::query()
            ->where('email_automation_id', $automation->id)
            ->where('user_id', $recipient->id)
            ->whereNull('converted_at')
            // Completed and exited runs count. The point of measuring is to
            // learn whether the journey worked, and a journey that finished is
            // the clearest case of all.
            ->where(function ($query) use ($subject, $recipient) {
                $query->where(fn ($query) => $query
                    ->where('subject_type', $subject->getMorphClass())
                    ->where('subject_id', $subject->getKey()));

                // A user's onboarding goal is their form being created or
                // receiving a response. Other form-scoped journeys must still
                // match the exact form, not merely share its owner.
                if ($subject instanceof Form) {
                    $query->orWhere(fn ($query) => $query
                        ->where('subject_type', $recipient->getMorphClass())
                        ->where('subject_id', $recipient->getKey()));
                }
            })
            ->get();

        $converted = 0;

        foreach ($runs as $run) {
            // Rule 2 and rule 3 in one query: the most recent email this run
            // actually sent, and only if it is recent enough to have plausibly
            // caused anything.
            $message = EmailMessage::query()
                ->where('email_automation_run_id', $run->id)
                ->whereNotNull('sent_at')
                ->where('sent_at', '>=', $earliest)
                ->where('sent_at', '<=', $at)
                ->orderByDesc('sent_at')
                ->first();

            if ($message === null) {
                continue;
            }

            $converted += DB::transaction(function () use ($run, $message, $event, $at) {
                $claimed = EmailAutomationRun::query()->whereKey($run->id)
                    ->whereNull('converted_at')
                    ->update(['converted_at' => $at, 'conversion_event' => $event]);

                if (! $claimed) {
                    return 0;
                }

                $message->forceFill(['converted_at' => $at])->save();

                return 1;
            });
        }

        return $converted;
    }
}
