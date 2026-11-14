<?php

namespace App\Console\Commands\Email;

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailTemplate;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;

/**
 * The watchdog for journeys that stopped moving.
 *
 * The engine is careful about not sending twice, which means a run whose
 * `next_run_at` never arrives simply sits there. Nothing errors, nothing
 * retries, and the only symptom is an email that a customer never received —
 * the least detectable kind of failure there is.
 *
 * This looks for the two shapes that produce it: a run that is due but has not
 * moved, and a step pointing at a template that cannot be sent. Both are
 * reported rather than repaired; a watchdog that quietly fixes things is a
 * watchdog nobody ever reads.
 */
class CheckEmailAutomationHealth extends Command
{
    protected $signature = 'formy:email:check-automations
        {--json : Emit the report as JSON}
        {--overdue-minutes=30 : How far past its due time a run must be to count as stuck}';

    protected $description = 'Report stuck automation runs and steps whose templates cannot be sent';

    public function handle(): int
    {
        $overdueMinutes = max(1, (int) $this->option('overdue-minutes'));
        $threshold = now()->subMinutes($overdueMinutes);

        $stuck = EmailAutomationRun::query()
            ->where('status', EmailAutomationRun::STATUS_ACTIVE)
            ->whereNotNull('next_run_at')
            ->where('next_run_at', '<=', $threshold)
            ->with('automation:id,key,name')
            ->orderBy('next_run_at')
            ->limit(50)
            ->get()
            ->map(fn (EmailAutomationRun $run) => [
                'run_id' => $run->id,
                'automation' => $run->automation?->key,
                'position' => $run->current_position,
                'due_at' => $run->next_run_at?->toIso8601String(),
                'overdue_minutes' => $run->next_run_at
                    ? (int) $run->next_run_at->diffInMinutes(now())
                    : null,
            ])
            ->all();

        $broken = $this->brokenSteps();

        $failedRecently = EmailAutomationRun::query()
            ->where('status', EmailAutomationRun::STATUS_FAILED)
            ->where('completed_at', '>=', now()->subDay())
            ->count();

        $report = [
            'checked_at' => now()->toIso8601String(),
            'overdue_minutes' => $overdueMinutes,
            'stuck_runs' => $stuck,
            'broken_steps' => $broken,
            'failed_runs_last_24h' => $failedRecently,
            'healthy' => $stuck === [] && $broken === [],
        ];

        if ($stuck !== [] || $broken !== []) {
            Log::warning('Email automation health check found problems', [
                'stuck_runs' => count($stuck),
                'broken_steps' => count($broken),
            ]);
        }

        if ($this->option('json')) {
            $this->line((string) json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));

            return $report['healthy'] ? self::SUCCESS : self::FAILURE;
        }

        $this->render($report);

        return $report['healthy'] ? self::SUCCESS : self::FAILURE;
    }

    /**
     * Send steps on live journeys whose template cannot actually be sent.
     *
     * Restricted to journeys that are not archived: a step in an archived
     * automation is broken in the same way and matters not at all.
     *
     * @return array<int, array<string, mixed>>
     */
    private function brokenSteps(): array
    {
        $steps = EmailAutomationStep::query()
            ->where('type', EmailAutomationStep::TYPE_SEND)
            ->whereHas('automation', fn ($q) => $q->whereIn('status', [
                EmailAutomation::STATUS_ACTIVE,
                EmailAutomation::STATUS_SHADOW,
                EmailAutomation::STATUS_PAUSED,
            ]))
            ->with('automation:id,key,name,status')
            ->get();

        if ($steps->isEmpty()) {
            return [];
        }

        $statuses = EmailTemplate::query()
            ->whereIn('key', $steps->pluck('template_key')->filter()->unique())
            ->pluck('status', 'key');

        return $steps
            ->map(function (EmailAutomationStep $step) use ($statuses) {
                $status = $statuses[$step->template_key] ?? 'missing';

                if ($status === EmailTemplate::STATUS_ACTIVE) {
                    return null;
                }

                return [
                    'automation' => $step->automation?->key,
                    'automation_status' => $step->automation?->status,
                    'position' => $step->position,
                    'template_key' => $step->template_key,
                    'template_status' => $status,
                ];
            })
            ->filter()
            ->values()
            ->all();
    }

    /**
     * @param  array<string, mixed>  $report
     */
    private function render(array $report): void
    {
        if ($report['healthy']) {
            $this->info('No stuck runs and no broken send steps.');
        }

        if ($report['broken_steps'] !== []) {
            $this->newLine();
            $this->error('Send steps whose template cannot be sent:');
            $this->table(
                ['Automation', 'Journey status', 'Step', 'Template', 'Template status'],
                array_map(fn (array $row) => [
                    $row['automation'],
                    $row['automation_status'],
                    $row['position'],
                    $row['template_key'],
                    $row['template_status'],
                ], $report['broken_steps'])
            );
        }

        if ($report['stuck_runs'] !== []) {
            $this->newLine();
            $this->error('Runs past due (showing at most 50):');
            $this->table(
                ['Run', 'Automation', 'Position', 'Due at', 'Overdue (min)'],
                array_map(fn (array $row) => [
                    $row['run_id'],
                    $row['automation'],
                    $row['position'],
                    $row['due_at'],
                    $row['overdue_minutes'],
                ], $report['stuck_runs'])
            );
        }

        if ($report['failed_runs_last_24h'] > 0) {
            $this->newLine();
            $this->warn(sprintf('%d run(s) failed in the last 24 hours.', $report['failed_runs_last_24h']));
        }
    }
}
