<?php

namespace App\Console\Commands\Formy;

use App\Service\AI\Usage\AiUsageReport;
use App\Service\Forms\ActivationReportWindow;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use InvalidArgumentException;

/**
 * What the AI cost, per operation (or step, model, plan, day, document size or
 * outcome), from the usage log. Read-only.
 */
class AiUsageReportCommand extends Command
{
    protected $signature = 'formy:ai-usage-report
        {--from= : Start, inclusive. An RFC3339 timestamp, or a date (YYYY-MM-DD) meaning its midnight in the report timezone. Default: seven days ago}
        {--to= : End, exclusive, in the same forms. Default: now}
        {--by=operation : Group by operation, step, model, tier, day, units or outcome}
        {--guest=all : all, only (guest conversions only) or exclude}
        {--format=json : json, or table for reading in a terminal}';

    protected $description = 'Print AI token usage and cost per operation from the usage log; never shows prompts or answers';

    public function handle(AiUsageReport $report): int
    {
        try {
            $to = $this->bound($this->option('to')) ?? CarbonImmutable::now();
            $from = $this->bound($this->option('from')) ?? $to->subDays(7);
            $result = $report->report($from, $to, (string) $this->option('by'), (string) $this->option('guest'));
        } catch (InvalidArgumentException $exception) {
            $this->error($exception->getMessage());

            return self::INVALID;
        }

        if ($this->option('format') === 'table') {
            $this->printTable($result);

            return self::SUCCESS;
        }

        $this->line(json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));

        return self::SUCCESS;
    }

    private function bound(mixed $value): ?CarbonImmutable
    {
        if ($value === null || $value === '') {
            return null;
        }

        if (is_string($value) && preg_match('/^\d{4}-\d{2}-\d{2}$/D', $value)) {
            $date = CarbonImmutable::createFromFormat('!Y-m-d', $value, (string) config('ai_usage.report_timezone', 'Asia/Jerusalem'));

            if ($date === false || $date->format('Y-m-d') !== $value) {
                throw new InvalidArgumentException("Not a calendar date: {$value}.");
            }

            return $date;
        }

        return ActivationReportWindow::timestamp($value);
    }

    private function printTable(array $result): void
    {
        $this->info(sprintf(
            '%s → %s, by %s (guest: %s). Prices: OpenAI, read %s.',
            $result['window']['from'],
            $result['window']['to'],
            $result['window']['group_by'],
            $result['window']['guest'],
            $result['pricing']['read_at'] ?? 'unknown',
        ));

        $rows = array_map(fn (array $group) => $this->row($group), [...$result['groups'], $result['totals']]);

        $this->table(
            ['group', 'calls', 'completions', 'cost $', 'per completion p50 $', 'p95 $', 'prompt tok', 'cached tok', 'output tok', 'reasoning tok', 'call p50 ms', 'call p95 ms', 'unpriced', 'no usage'],
            $rows,
        );
    }

    private function row(array $group): array
    {
        return [
            $group['key'],
            $group['calls'],
            $group['completions'],
            number_format((float) $group['cost_usd'], 4),
            $group['cost_per_completion_usd'] === null ? '-' : number_format((float) $group['cost_per_completion_usd']['p50'], 4),
            $group['cost_per_completion_usd'] === null ? '-' : number_format((float) $group['cost_per_completion_usd']['p95'], 4),
            $group['tokens']['prompt'],
            $group['tokens']['cached'],
            $group['tokens']['output'],
            $group['tokens']['reasoning'],
            $group['call_latency_ms']['p50'] ?? '-',
            $group['call_latency_ms']['p95'] ?? '-',
            $group['unpriced_calls'],
            $group['calls_without_usage'],
        ];
    }
}
