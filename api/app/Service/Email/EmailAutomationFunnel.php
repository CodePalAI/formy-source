<?php

namespace App\Service\Email;

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailMessage;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;

/**
 * Where a journey leaks.
 *
 * An automation reports one number by default — how many people it enrolled —
 * and that number cannot tell you anything useful. A five-step dunning ladder
 * that enrols 400 people and recovers 12 payments has a problem, but the
 * problem could be at any of five places, and the fix is different at each:
 * people exiting early, a condition that stops being true during the wait,
 * mail nobody opens, or a final step that opens well and converts nothing.
 *
 * So this reports each step separately, and reports *reached* alongside *sent*.
 * The gap between those two is the most valuable number here: it is every
 * person the journey decided not to email, which is invisible in any
 * open/click report and is usually where a broken journey is broken.
 */
class EmailAutomationFunnel
{
    /**
     * @return array{
     *     enrolled: int,
     *     active: int,
     *     completed: int,
     *     exited: int,
     *     converted: int,
     *     conversion_rate: float|null,
     *     goal_event: string|null,
     *     steps: array<int, array>
     * }
     */
    public function forAutomation(EmailAutomation $automation, ?Carbon $since = null, ?Carbon $until = null): array
    {
        $runs = EmailAutomationRun::query()
            ->where('email_automation_id', $automation->id)
            ->when($since, fn ($q) => $q->where('created_at', '>=', $since))
            ->when($until, fn ($q) => $q->where('created_at', '<=', $until));

        $enrolled = (clone $runs)->count();
        $converted = (clone $runs)->whereNotNull('converted_at')->count();

        // Where journeys ended badly, keyed by the step they were sitting on.
        // A cluster on one position is the single most diagnostic thing in this
        // whole report.
        $stopped = (clone $runs)
            ->whereIn('status', [EmailAutomationRun::STATUS_EXITED, EmailAutomationRun::STATUS_FAILED])
            ->groupBy('current_position')
            ->selectRaw('current_position, count(*) as aggregate')
            ->pluck('aggregate', 'current_position')
            ->all();

        return [
            'enrolled' => $enrolled,
            'active' => (clone $runs)->where('status', EmailAutomationRun::STATUS_ACTIVE)->count(),
            'completed' => (clone $runs)->where('status', EmailAutomationRun::STATUS_COMPLETED)->count(),
            'exited' => (clone $runs)->where('status', EmailAutomationRun::STATUS_EXITED)->count(),
            'converted' => $converted,
            // Null rather than zero when nothing was enrolled. A journey that
            // has not run yet has no conversion rate, and showing it as 0%
            // invites somebody to "fix" a journey that is merely new.
            'conversion_rate' => $enrolled > 0 ? round($converted / $enrolled * 100, 1) : null,
            'goal_event' => $automation->goal_event,
            // Echoed so a reader knows how long the goal had to happen in.
            // A rate is meaningless without the window it was measured over.
            'goal_window_hours' => $automation->goal_window_hours
                ?? EmailConversionTracker::DEFAULT_WINDOW_HOURS,
            'steps' => $automation->steps
                ->sortBy('position')
                ->map(fn (EmailAutomationStep $step) => $this->step($automation, $step, $since, $until, $stopped))
                ->values()
                ->all(),
        ];
    }

    private function step(
        EmailAutomation $automation,
        EmailAutomationStep $step,
        ?Carbon $since,
        ?Carbon $until,
        array $stopped,
    ): array {
        $runs = EmailAutomationRun::query()
            ->where('email_automation_id', $automation->id)
            ->when($since, fn ($q) => $q->where('created_at', '>=', $since))
            ->when($until, fn ($q) => $q->where('created_at', '<=', $until));

        // The engine sets current_position to step.position + 1 once a step is
        // done, so a run sitting at or past this position has reached it.
        $reached = (clone $runs)->where('current_position', '>=', $step->position)->count();

        $row = [
            'position' => $step->position,
            'type' => $step->type,
            'summary' => $step->summary(),
            'template_key' => $step->template_key,
            'wait_minutes' => $step->wait_minutes,
            'conditions' => $step->conditions ?: [],
            'reached' => $reached,
            'stopped_here' => (int) ($stopped[$step->position] ?? 0),
        ];

        if ($step->type !== EmailAutomationStep::TYPE_SEND) {
            // Keyed the same as a send step so the UI can render one table.
            return $row + ['sent' => null];
        }

        // One pass over the ledger instead of twelve. `email_messages` is the
        // fastest-growing table in the product, and this runs once per send
        // step every time the automation screen is opened — the old shape was
        // a count query per metric, four of which then ran a second time to
        // build the denominators of the rates.
        $counts = $this->counts($runs, $step);

        $sent = $counts['sent'];

        return $row + [
            'sent' => $sent,
            // Everyone the journey reached and chose not to email: a failed
            // condition, a suppression, or an unsubscribe. The number nothing
            // else surfaces.
            'not_sent' => max(0, $reached - $sent),
            'delivered' => $counts['delivered'],
            'opened' => $counts['opened'],
            'clicked' => $counts['clicked'],
            'bounced' => $counts['bounced'],
            'complained' => $counts['complained'],
            'converted' => $counts['converted'],
            // Rates are of what was sent, not of what was reached, because a
            // step cannot be blamed for an open on an email it never sent.
            'open_rate' => $this->rate($counts['opened'], $sent),
            'click_rate' => $this->rate($counts['clicked'], $sent),
            'bounce_rate' => $this->rate($counts['bounced'], $sent),
            'complaint_rate' => $this->rate($counts['complained'], $sent),
        ];
    }

    /**
     * Every per-step ledger metric in a single aggregate.
     *
     * `SUM(CASE WHEN …)` rather than `COUNT(*) FILTER (…)` because the same
     * query has to run on SQLite under test and Postgres in production.
     *
     * @return array<string, int>
     */
    private function counts(Builder $runs, EmailAutomationStep $step): array
    {
        $columns = [
            'sent' => 'sent_at',
            'delivered' => 'delivered_at',
            'opened' => 'first_opened_at',
            'clicked' => 'first_clicked_at',
            'bounced' => 'bounced_at',
            'complained' => 'complained_at',
            'converted' => 'converted_at',
        ];

        $selects = [];
        foreach ($columns as $alias => $column) {
            // Column names are from the fixed map above, never from input.
            $selects[] = "sum(case when {$column} is not null then 1 else 0 end) as {$alias}";
        }

        $row = EmailMessage::query()
            ->whereIn('email_automation_run_id', (clone $runs)->select('id'))
            ->where('template_key', $step->template_key)
            ->selectRaw(implode(', ', $selects))
            ->first();

        return array_map(
            static fn (string $alias): int => (int) ($row?->{$alias} ?? 0),
            array_combine(array_keys($columns), array_keys($columns)),
        );
    }

    /**
     * Null when there is no denominator.
     *
     * A step that has sent nothing has no open rate. Reporting 0% would read as
     * "nobody opens this" rather than "this has not sent yet", and those call
     * for opposite responses.
     */
    private function rate(int $part, int $whole): ?float
    {
        return $whole > 0 ? round($part / $whole * 100, 1) : null;
    }
}
