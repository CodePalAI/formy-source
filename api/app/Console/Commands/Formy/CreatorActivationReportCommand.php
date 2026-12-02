<?php

namespace App\Console\Commands\Formy;

use App\Service\Forms\ActivationReportWindow;
use App\Service\Forms\CreatorActivationReport;
use App\Service\Forms\SignupRefFunnelReport;
use Illuminate\Console\Command;
use InvalidArgumentException;

class CreatorActivationReportCommand extends Command
{
    protected $signature = 'formy:creator-activation
        {--from= : Inclusive signup timestamp, RFC3339 with seconds and timezone}
        {--to= : Exclusive signup timestamp, RFC3339 with seconds and timezone}
        {--as-of= : Observation cutoff, RFC3339 with seconds and timezone}
        {--by-signup-ref : Print the signup → activated → signed document → paid funnel by signup CTA ref}
        {--ref-prefix= : With --by-signup-ref, keep only refs starting with this prefix (e.g. home_)}
        {--compare-at= : With --by-signup-ref, compare equal windows before and after this RFC3339 split instead of --from/--to}
        {--window-days= : With --compare-at, days in each window (1-93)}';

    protected $description = 'Print bounded aggregate completed-response creator activation from local evidence';

    public function handle(CreatorActivationReport $report, SignupRefFunnelReport $funnel): int
    {
        try {
            $result = $this->option('by-signup-ref')
                ? $this->funnel($funnel)
                : $this->activation($report);
        } catch (InvalidArgumentException $exception) {
            $this->error($exception->getMessage());

            return self::INVALID;
        }

        $this->line(json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));

        return self::SUCCESS;
    }

    private function activation(CreatorActivationReport $report): array
    {
        foreach (['ref-prefix', 'compare-at', 'window-days'] as $option) {
            if ($this->option($option) !== null) {
                throw new InvalidArgumentException("--{$option} requires --by-signup-ref.");
            }
        }

        return $report->report(...$this->timestamps(['from', 'to', 'as-of']));
    }

    private function funnel(SignupRefFunnelReport $funnel): array
    {
        $prefix = $this->option('ref-prefix');
        if ($this->option('compare-at') === null) {
            if ($this->option('window-days') !== null) {
                throw new InvalidArgumentException('--window-days requires --compare-at.');
            }

            return $funnel->range(...[...$this->timestamps(['from', 'to', 'as-of']), $prefix]);
        }
        if ($this->option('from') !== null || $this->option('to') !== null) {
            throw new InvalidArgumentException('--compare-at derives both windows; omit --from and --to.');
        }
        $days = filter_var($this->option('window-days'), FILTER_VALIDATE_INT);
        if ($days === false) {
            throw new InvalidArgumentException('--compare-at requires --window-days as a whole number.');
        }
        [$split, $asOf] = $this->timestamps(['compare-at', 'as-of']);

        return $funnel->compare($split, $days, $asOf, $prefix);
    }

    private function timestamps(array $options): array
    {
        return array_map(fn ($option) => ActivationReportWindow::timestamp($this->option($option)), $options);
    }
}
