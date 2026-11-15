<?php

namespace App\Console\Commands\Email;

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\EmailConditionRegistry;
use App\Service\Email\EmailConsentService;
use App\Service\Email\EmailSendWindow;
use App\Service\Email\EmailTriggerRegistry;
use Illuminate\Console\Command;

/**
 * Walk an automation against a real account and report what it would do.
 *
 * The failure this exists to catch is the journey that looks correct and sends
 * nothing: a condition that never holds by the time the wait elapses, a step
 * pointing at a template that was renamed, a category the recipient opted out
 * of. All three produce the same symptom in production — silence — and none of
 * them are visible in the automation's definition.
 *
 * Nothing is written and nothing is sent. The run built here is a transient
 * model used only to give the condition registry something to evaluate
 * against.
 */
class DryRunEmailAutomation extends Command
{
    protected $signature = 'email:automations:dry-run
        {key : Automation key}
        {--user= : Evaluate against this user id or email}
        {--json : Emit a JSON document}';

    protected $description = 'Report which steps of an automation would fire for a user, without sending';

    public function handle(
        EmailConditionRegistry $conditions,
        EmailConsentService $consent,
        EmailSendWindow $window,
    ): int {
        $automation = EmailAutomation::query()
            ->with(['steps' => fn ($q) => $q->orderBy('position')])
            ->where('key', $this->argument('key'))
            ->first();

        if ($automation === null) {
            $this->error("No automation with key '{$this->argument('key')}'.");
            $this->line('Known keys: '.EmailAutomation::query()->orderBy('key')->pluck('key')->implode(', '));

            return self::FAILURE;
        }

        $user = $this->resolveUser();

        if ($user === false) {
            return self::FAILURE;
        }

        $run = $this->transientRun($automation, $user);
        $elapsed = 0;
        $rows = [];

        foreach ($automation->steps as $step) {
            $rows[] = $this->describeStep($step, $run, $elapsed, $conditions, $consent, $window, $user);

            if ($step->type === EmailAutomationStep::TYPE_WAIT) {
                $elapsed += (int) $step->wait_minutes;
            }
        }

        $summary = [
            'key' => $automation->key,
            'name' => $automation->name,
            'status' => $automation->status,
            'trigger_event' => $automation->trigger_event,
            'trigger_known' => EmailTriggerRegistry::exists($automation->trigger_event),
            'reentry_policy' => $automation->reentry_policy,
            'goal_event' => $automation->goal_event,
            'user' => $user?->email,
            'steps' => $rows,
        ];

        if ($this->option('json')) {
            $this->line(json_encode($summary, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));

            return self::SUCCESS;
        }

        $this->render($summary, $automation, $user);

        return self::SUCCESS;
    }

    private function describeStep(
        EmailAutomationStep $step,
        EmailAutomationRun $run,
        int $elapsed,
        EmailConditionRegistry $conditions,
        EmailConsentService $consent,
        EmailSendWindow $window,
        ?User $user,
    ): array {
        $row = [
            'position' => $step->position,
            'type' => $step->type,
            'due_after_minutes' => $elapsed,
            'conditions' => [],
            'outcome' => 'would run',
            'reason' => null,
        ];

        foreach ((array) $step->conditions as $condition) {
            $known = EmailConditionRegistry::exists((string) $condition);

            $row['conditions'][] = [
                'key' => $condition,
                'known' => $known,
                // An unknown condition always fails closed, so evaluating it
                // is honest — it is what the engine will do too.
                'passes' => $user !== null ? $conditions->evaluate((string) $condition, $run) : null,
            ];
        }

        if ($step->type === EmailAutomationStep::TYPE_WAIT) {
            $row['outcome'] = 'waits '.$step->wait_minutes.'m';

            return $row;
        }

        $failed = array_values(array_filter(
            $row['conditions'],
            fn (array $c) => $c['passes'] === false,
        ));

        if ($failed !== []) {
            $row['outcome'] = 'would skip';
            $row['reason'] = 'condition failed: '.implode(', ', array_column($failed, 'key'));

            return $row;
        }

        $template = $step->template_key !== null
            ? EmailTemplate::query()->where('key', $step->template_key)->first()
            : null;

        $row['template_key'] = $step->template_key;
        $row['template_status'] = $template?->status;

        if ($step->type === EmailAutomationStep::TYPE_SEND) {
            if ($template === null) {
                $row['outcome'] = 'would fail';
                $row['reason'] = "template '{$step->template_key}' does not exist";

                return $row;
            }

            if (! $template->isActive()) {
                $row['outcome'] = 'would skip';
                $row['reason'] = "template '{$template->key}' is {$template->status}, not active";

                return $row;
            }

            $row['category'] = $template->category;

            if ($user !== null && $blocked = $consent->blockReason($user->email, $template->category, $user)) {
                $row['outcome'] = 'would skip';
                $row['reason'] = $blocked;

                return $row;
            }

            // The automation's own quiet hours, exactly as the engine applies
            // them. Reporting against the global window would make the dry run
            // disagree with the thing it exists to predict.
            $quietHours = $run->automation->quiet_hours ?? [];

            if ($deferred = $window->blockReason($template->category, null, $quietHours)) {
                // Deferral is not a skip: the engine holds the step and picks
                // it up in the next open window, so reporting it as a failure
                // would send somebody hunting a bug that does not exist.
                $row['outcome'] = 'would send (deferred now)';
                $row['reason'] = $deferred;

                return $row;
            }

            $row['outcome'] = 'would send';
        }

        return $row;
    }

    private function render(array $summary, EmailAutomation $automation, ?User $user): void
    {
        $this->components->twoColumnDetail('<fg=cyan>automation</>', $automation->key);
        $this->components->twoColumnDetail('status', $this->colourStatus($automation->status));
        $this->components->twoColumnDetail(
            'trigger',
            $summary['trigger_known']
                ? (string) $automation->trigger_event
                : "<fg=red>{$automation->trigger_event} (unknown)</>",
        );
        $this->components->twoColumnDetail('re-entry', (string) $automation->reentry_policy);
        $this->components->twoColumnDetail(
            'goal',
            $automation->goal_event !== null
                ? $automation->goal_event.' within '.($automation->goal_window_hours ?: 168).'h'
                : '<fg=yellow>none declared — this journey reports no conversion rate</>',
        );
        $this->components->twoColumnDetail(
            'evaluated against',
            $user !== null ? "{$user->email} (#{$user->id})" : '<fg=yellow>nobody — pass --user to evaluate conditions</>',
        );

        $this->newLine();

        $this->table(
            ['#', 'type', 'due', 'template', 'outcome', 'why'],
            array_map(fn (array $row) => [
                $row['position'],
                $row['type'],
                $row['due_after_minutes'] > 0 ? '+'.$this->humanMinutes($row['due_after_minutes']) : 'immediately',
                $row['template_key'] ?? '—',
                $this->colourOutcome($row['outcome']),
                $row['reason'] ?? $this->conditionSummary($row['conditions']),
            ], $summary['steps']),
        );

        if ($automation->status === EmailAutomation::STATUS_SHADOW) {
            $this->components->warn(
                'This automation is in shadow: it enrols and records, but sends nothing. '
                ."Promote it at /admin/emails/automations when the dry run looks right."
            );
        }

        if ($user === null) {
            $this->components->info('Conditions were listed but not evaluated. Re-run with --user to check them.');
        }
    }

    /**
     * @return array<int, string>|string
     */
    private function conditionSummary(array $conditions): string
    {
        if ($conditions === []) {
            return 'no conditions';
        }

        return implode(', ', array_map(
            fn (array $c) => match ($c['passes']) {
                true => "<fg=green>{$c['key']} ✓</>",
                false => "<fg=red>{$c['key']} ✗</>",
                default => $c['known'] ? $c['key'] : "<fg=red>{$c['key']} (unknown)</>",
            },
            $conditions,
        ));
    }

    private function colourOutcome(string $outcome): string
    {
        return match (true) {
            str_starts_with($outcome, 'would send') => "<fg=green>{$outcome}</>",
            str_starts_with($outcome, 'would fail') => "<fg=red>{$outcome}</>",
            str_starts_with($outcome, 'would skip') => "<fg=yellow>{$outcome}</>",
            default => $outcome,
        };
    }

    private function colourStatus(?string $status): string
    {
        return match ($status) {
            EmailAutomation::STATUS_ACTIVE => '<fg=green>active</>',
            EmailAutomation::STATUS_SHADOW => '<fg=yellow>shadow</>',
            default => (string) $status,
        };
    }

    private function humanMinutes(int $minutes): string
    {
        if ($minutes % 1440 === 0) {
            return ($minutes / 1440).'d';
        }

        if ($minutes % 60 === 0) {
            return ($minutes / 60).'h';
        }

        return $minutes.'m';
    }

    /**
     * A run that exists only in memory.
     *
     * Conditions read `$run->user` and `$run->subject`, so both relations are
     * set directly rather than loaded. The subject is the user's most recent
     * form when the automation's trigger is about forms, which is the closest
     * thing to what a real enrolment would carry.
     */
    private function transientRun(EmailAutomation $automation, ?User $user): EmailAutomationRun
    {
        $run = new EmailAutomationRun([
            'email_automation_id' => $automation->id,
            'user_id' => $user?->id,
            'email' => $user?->email,
            'status' => EmailAutomationRun::STATUS_ACTIVE,
        ]);

        $run->setRelation('automation', $automation);
        $run->setRelation('user', $user);

        $subject = $user !== null && str_starts_with((string) $automation->trigger_event, 'form.')
            ? $user->forms()->latest()->first()
            : $user;

        $run->setRelation('subject', $subject);

        return $run;
    }

    /**
     * @return User|null|false  False signals a lookup that failed.
     */
    private function resolveUser(): User|null|false
    {
        $needle = $this->option('user');

        if (! $needle) {
            return null;
        }

        $user = is_numeric($needle)
            ? User::find((int) $needle)
            : User::where('email', $needle)->first();

        if ($user === null) {
            $this->error("No user matching '{$needle}'.");

            return false;
        }

        return $user;
    }
}
