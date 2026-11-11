<?php

namespace App\Console\Commands\Email;

use App\Service\Email\EmailHoldoutReport;
use Illuminate\Console\Command;

/**
 * Reads the holdout out loud, and refuses to be quiet about a breached
 * guardrail.
 *
 * The non-zero exit is the point. A guardrail that only tints a dashboard is
 * one somebody has to remember to look at, on the day they are busiest; a
 * command that fails is one a pipeline notices. Run it on a schedule and wire
 * the failure to whatever already wakes somebody up.
 */
class ReportEmailHoldout extends Command
{
    protected $signature = 'formy:email:holdout-report
        {--key= : Experiment key, defaulting to the configured one}
        {--activation-days=7 : Days after assignment a first publish still counts}
        {--paid-days=30 : Days after assignment a subscription still counts}
        {--json : Emit the report as JSON}
        {--ignore-guardrails : Report a breach without failing}';

    protected $description = 'Compare the holdout and treatment arms, and fail if a guardrail is breached';

    public function handle(EmailHoldoutReport $report): int
    {
        $data = $report->build(
            $this->option('key') ?: null,
            max(1, (int) $this->option('activation-days')),
            max(1, (int) $this->option('paid-days')),
        );

        if ($this->option('json')) {
            $this->line((string) json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));

            return $this->verdict($data);
        }

        $this->components->twoColumnDetail('Experiment', $data['experiment_key']);
        $this->components->twoColumnDetail('Running', $data['enabled'] ? 'yes' : 'no');
        $this->newLine();

        foreach ($data['arms'] as $arm) {
            $this->components->twoColumnDetail(
                '<fg=cyan>'.$arm['cohort'].'</>',
                $arm['accounts'].' accounts in '.$arm['workspaces'].' workspaces',
            );
            $this->components->twoColumnDetail(
                '  activated in '.$data['activation_days'].'d',
                $this->percent($arm['activation_rate']).' ('.$arm['activated'].')',
            );
            $this->components->twoColumnDetail(
                '  paid in '.$data['paid_days'].'d',
                $this->percent($arm['paid_rate']).' ('.$arm['paid'].')',
            );
        }

        $this->newLine();

        foreach (['activation', 'paid'] as $metric) {
            $lift = $data['lift'][$metric];

            $this->components->twoColumnDetail(
                '<fg=cyan>'.$metric.' lift</>',
                $lift['absolute_points'] === null
                    ? 'not measurable'
                    : sprintf('%+.2f points (%s)', $lift['absolute_points'], $this->relative($lift['relative_percent'])),
            );

            if (! $lift['conclusive']) {
                $this->components->info(
                    '  Below '.$lift['minimum_per_arm'].' accounts per arm. Reported, but not a result.',
                );
            } elseif ($lift['significant'] === false) {
                $this->components->warn('  Not significant at 95%. This difference is consistent with chance.');
            } elseif ($lift['significant'] === true) {
                $this->components->info('  Significant at 95%.');
            }
        }

        $this->newLine();

        foreach ($data['guardrails'] as $rail) {
            $this->components->twoColumnDetail(
                'Guardrail: '.$rail['name'],
                $this->percent($rail['rate']).' of '.$rail['sent'].' sent (limit '.$rail['threshold'].'%)',
            );
        }

        // Said plainly rather than left as a missing column.
        $this->components->info($data['revenue_per_account']['reason']);

        return $this->verdict($data);
    }

    private function verdict(array $data): int
    {
        $unchecked = collect($data['guardrails'])
            ->filter(fn (array $rail) => $rail['breached'] === null);

        if ($unchecked->isNotEmpty() && ! $this->option('json')) {
            // An unmeasured guardrail is not a passing one, and the difference
            // matters most in exactly the case it arises: a brand new
            // experiment, where nobody has looked yet.
            $this->components->warn(
                'Not yet measurable: '.$unchecked->pluck('name')->implode(', ').'. No optional mail has been sent.',
            );
        }

        if (! $data['guardrails_breached']) {
            return self::SUCCESS;
        }

        $breached = collect($data['guardrails'])
            ->filter(fn (array $rail) => $rail['breached'] === true)
            ->pluck('name')
            ->implode(', ');

        if ($this->option('ignore-guardrails')) {
            $this->components->warn('Guardrail breached ('.$breached.'), ignored as asked.');

            return self::SUCCESS;
        }

        $this->components->error(
            'Guardrail breached: '.$breached.'. Stop the journey before reading the lift — '
            .'activation bought at this price is not a win.',
        );

        return self::FAILURE;
    }

    private function percent(?float $rate): string
    {
        // Never "0%", which reads as a measured zero.
        return $rate === null ? 'n/a' : $rate.'%';
    }

    private function relative(?float $relative): string
    {
        return $relative === null ? 'baseline zero' : sprintf('%+.1f%% relative', $relative);
    }
}
