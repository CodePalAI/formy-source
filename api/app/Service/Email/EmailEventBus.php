<?php

namespace App\Service\Email;

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Email\Recovery\RecoveryDecision;
use App\Service\Email\Recovery\RecoveryJourneyRecorder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * The one place the product tells the email system that something happened.
 *
 * Replaces six Make.com webhook URLs with one call. The sweeps that decide
 * *who* qualifies keep their logic untouched — that logic is real, tested, and
 * has nothing to do with email — and only their last line changes, from "POST
 * this to Make.com" to "announce this here".
 *
 * The bus does not send anything. It opens runs. What arrives in an inbox is
 * decided later, by the engine, against conditions re-checked at that moment.
 * That separation is the entire point: it is why a nudge scheduled today can
 * be cancelled tomorrow by the thing it was nudging about.
 */
class EmailEventBus
{
    public function __construct(
        private readonly EmailContextBuilder $contexts,
        private readonly EmailAutomationEngine $engine,
        private readonly EmailConversionTracker $conversions,
        private readonly EmailHoldout $holdout,
        private readonly RecoveryJourneyRecorder $journal,
    ) {
    }

    /**
     * Is there an automation that will actually send for this trigger/payload?
     *
     * Exists so a caller with its own fallback channel can tell "the engine has
     * this covered" from "nothing is listening". A draft or shadow automation
     * deliberately reads as *not* covered: shadow enrols and logs but never
     * hands anything to the mailer, so treating it as covered would silence the
     * fallback and send the customer nothing at all.
     */
    public function hasActiveAutomationFor(string $event, array $payload = []): bool
    {
        if (! config('email.automations.enabled', true)) {
            return false;
        }

        return EmailAutomation::query()
            ->where('trigger_event', $event)
            ->where('status', EmailAutomation::STATUS_ACTIVE)
            ->get(['trigger_filters'])
            ->contains(fn (EmailAutomation $automation) => $automation->matches($payload));
    }

    /**
     * Announce a trigger.
     *
     * @param  string  $event  A key from EmailTriggerRegistry.
     * @param  mixed  $subject  The entity the journey is about.
     * @param  array  $payload  Extra context, and the values filters match on.
     * @return int  How many runs were opened.
     */
    public function dispatch(string $event, mixed $subject, array $payload = []): int
    {
        if (! config('email.automations.enabled', true)) {
            return 0;
        }

        try {
            // Conversions first, and deliberately not filtered by run status:
            // the same event is usually both the goal and the exit, and the
            // question "did this journey work?" is most clearly answered by the
            // runs that finished.
            $this->conversions->record($event, $subject);

            return $this->enrolAll($event, $subject, $payload)
                + $this->applyExits($event, $subject);
        } catch (Throwable $e) {
            // Never let the email system break the thing that caused it. The
            // callers are a registration flow, a Paddle webhook and three
            // scheduled sweeps; none of them should fail because a journey
            // could not be opened.
            Log::error('Email event dispatch failed', [
                'event' => $event,
                'message' => $e->getMessage(),
            ]);

            return 0;
        }
    }

    private function enrolAll(string $event, mixed $subject, array $payload): int
    {
        $automations = EmailAutomation::query()
            ->enrolling()
            ->where('trigger_event', $event)
            ->with('steps')
            ->get()
            ->filter(fn (EmailAutomation $automation) => $automation->matches($payload));

        $opened = 0;

        foreach ($automations as $automation) {
            if ($this->enrol($automation, $subject, $payload) !== null) {
                $opened++;
            }
        }

        return $opened;
    }

    /**
     * Open one run, unless this subject is already in this journey.
     *
     * The unique index does the deciding, not a preceding lookup: the sweeps
     * run on a schedule that can overlap itself, and two workers reaching the
     * same user at the same moment would both pass an existence check.
     */
    public function enrol(EmailAutomation $automation, mixed $subject, array $payload = []): ?EmailAutomationRun
    {
        $user = $this->contexts->recipientFor($subject);

        if (! $user instanceof User || $user->email === null) {
            // Nobody to write to. A form whose creator was deleted, say.
            return null;
        }

        $context = $this->contexts->build($subject, $payload);

        // Decided here, before a single message exists, because an arm chosen
        // any later can be influenced by the outcome it is meant to measure.
        // A holdout run is a shadow run: it advances through the journey and
        // records what it would have sent, so the comparison has both halves.
        $holdout = $this->holdout->withholds($user, $automation->trigger_event);
        $cohort = $this->holdout->enabled()
            ? $this->holdout->assign($user)?->cohort
            : null;

        $run = DB::transaction(function () use ($automation, $subject, $payload, $user, $context, $holdout, $cohort) {
            // The same lock guards definition replacement. Re-read eligibility
            // here: a status/filter edit may have overtaken context building.
            $automation = EmailAutomation::query()
                ->enrolling()
                ->whereKey($automation->id)
                ->where('trigger_event', $automation->trigger_event)
                ->lockForUpdate()
                ->first();

            if ($automation === null || ! $automation->matches($payload)) {
                return null;
            }

            return EmailAutomationRun::query()->createOrFirst(
                ['dedupe_key' => $this->dedupeKey($automation, $subject, $payload)],
                [
                    'email_automation_id' => $automation->id,
                    'subject_type' => is_object($subject) ? $subject->getMorphClass() : null,
                    'subject_id' => is_object($subject) ? $subject->getKey() : null,
                    'user_id' => $user->id,
                    'email' => $user->email,
                    'status' => EmailAutomationRun::STATUS_ACTIVE,
                    'is_shadow' => $automation->status === EmailAutomation::STATUS_SHADOW || $holdout,
                    'holdout_cohort' => $cohort,
                    'current_position' => 0,
                    'next_run_at' => null,
                    'context' => $context,
                ],
            );
        });

        if ($run === null || ! $run->wasRecentlyCreated) {
            return null;
        }

        // Persist the run and the producer's event claim before any transport
        // handoff. Outside a transaction this still advances immediately; if a
        // worker exits after commit, the scheduler can recover the durable run.
        DB::afterCommit(fn () => $this->engine->advance($run));

        return $run->fresh();
    }

    /**
     * Close runs this event ends.
     *
     * The capability Make.com structurally cannot have. A `payment_recovered`
     * event reaches into the dunning journeys already in flight and stops them,
     * so the day-7 "your payment failed" email never lands on somebody who paid
     * on day 4.
     */
    private function applyExits(string $event, mixed $subject): int
    {
        $automations = EmailAutomation::query()
            ->get()
            ->filter(fn (EmailAutomation $automation) => $automation->exitsOn($event));

        if ($automations->isEmpty()) {
            return 0;
        }

        $query = EmailAutomationRun::query()
            ->where('status', EmailAutomationRun::STATUS_ACTIVE)
            ->whereIn('email_automation_id', $automations->pluck('id'));

        // Scoped to the subject when there is one. A recovered subscription
        // must not close another customer's dunning run.
        if (is_object($subject)) {
            $recipient = $subject instanceof Form ? $this->contexts->recipientFor($subject) : null;

            $query->where(function ($query) use ($subject, $recipient, $automations) {
                $query->where(fn ($query) => $query
                    ->where('subject_type', $subject->getMorphClass())
                    ->where('subject_id', $subject->getKey()));

                // The reason a stuck-user journey ever ends.
                //
                // A form event carries a Form, but the journeys it is supposed
                // to close — "you have not built a form yet" — are scoped to a
                // User, so an exact subject match silently never fires and the
                // reminders keep arriving after the person has already done the
                // thing. Widened only to the form's owner, and only for
                // journeys that enrol users in the first place: a form-scoped
                // journey still has to match that exact form, because closing
                // every form's run because one of them got a response would be
                // a different and worse bug.
                if ($recipient === null) {
                    return;
                }

                $userScoped = $automations
                    ->filter(fn (EmailAutomation $automation) => EmailTriggerRegistry::subjectFor($automation->trigger_event) === 'user')
                    ->pluck('id');

                if ($userScoped->isEmpty()) {
                    return;
                }

                $query->orWhere(fn ($query) => $query
                    ->whereIn('email_automation_id', $userScoped)
                    ->where('subject_type', $recipient->getMorphClass())
                    ->where('subject_id', $recipient->getKey()));
            });
        }

        $runs = (clone $query)
            ->with(['user', 'automation:id,trigger_event'])
            ->get(['id', 'user_id', 'email_automation_id']);

        if ($runs->isEmpty()) {
            return 0;
        }

        $exited = EmailAutomationRun::query()
            ->whereKey($runs->modelKeys())
            ->where('status', EmailAutomationRun::STATUS_ACTIVE)
            ->update([
                'status' => EmailAutomationRun::STATUS_EXITED,
                'exit_reason' => 'event:'.$event,
                'next_run_at' => null,
                'completed_at' => now(),
            ]);

        // Written down for the same reason a failed condition is: the person
        // did the thing the journey was about, and the admin view of their
        // history should say that instead of simply going quiet.
        foreach ($runs as $run) {
            if ($run->user !== null) {
                $this->journal->record(
                    $run->user,
                    RecoveryDecision::exit(
                        RecoveryDecision::REASON_STAGE_ADVANCED,
                        context: array_filter([
                            'event' => $event,
                            'trigger' => $run->automation?->trigger_event,
                        ]),
                    ),
                    $run,
                );
            }
        }

        return $exited;
    }

    /**
     * What "the same enrolment" means.
     *
     * Includes the filtered payload values, so the 1-hour sweep's
     * `didnt_verify` and `didnt_create_form` are separate enrolments in
     * separate journeys rather than one blocking the other. Runs without a
     * subject fall back to the run's own identity, since there is nothing
     * stable to key on.
     */
    private function dedupeKey(EmailAutomation $automation, mixed $subject, array $payload): string
    {
        $parts = [
            $automation->key,
            is_object($subject) ? $subject->getMorphClass().':'.$subject->getKey() : 'none',
        ];

        if ($automation->reentry_policy === EmailAutomation::REENTRY_ALWAYS) {
            // An occurrence, not a state: every dispatch is its own journey.
            $parts[] = (string) now()->getTimestampMs();
            $parts[] = (string) random_int(1000, 9999);
        }

        if ($automation->reentry_policy === EmailAutomation::REENTRY_AFTER_COMPLETION) {
            // Without this the key is identical to `once` and the policy is a
            // no-op: dunning would chase the first failed payment and then go
            // silent for every later one, because the exited run's key still
            // occupies the unique index. Counting finished runs keeps the key
            // stable while one is in flight (so a repeat trigger still
            // de-duplicates) and moves it on once the run ends.
            $parts[] = 'attempt='.$this->finishedRunCount($automation, $subject);
        }

        foreach (array_keys($automation->trigger_filters ?? []) as $path) {
            $parts[] = $path.'='.json_encode(data_get($payload, $path));
        }

        // Hashed rather than truncated. `substr(..., 191)` silently turned two
        // different enrolments into one whenever a long automation key and a
        // few long filter paths pushed the difference past the cut.
        // 100 (the validated key ceiling) + 1 + 64 fits the column with room to
        // spare; the substr keeps that true if the ceiling ever moves.
        return substr($automation->key, 0, 100).'|'.hash('sha256', implode('|', $parts));
    }

    /**
     * How many times this subject has already been all the way through this
     * journey. Used only to discriminate `after_completion` re-entries.
     */
    private function finishedRunCount(EmailAutomation $automation, mixed $subject): int
    {
        return EmailAutomationRun::query()
            ->where('email_automation_id', $automation->id)
            ->when(
                is_object($subject),
                fn ($q) => $q
                    ->where('subject_type', $subject->getMorphClass())
                    ->where('subject_id', $subject->getKey()),
                fn ($q) => $q->whereNull('subject_id'),
            )
            ->whereIn('status', EmailAutomationRun::FINISHED_STATUSES)
            ->count();
    }

}
