<?php

namespace App\Console\Commands\Formy;

use App\Service\Partners\PartnerStatement;
use Illuminate\Console\Command;
use InvalidArgumentException;

class PartnerStatementCommand extends Command
{
    protected $signature = 'formy:partner-statement
        {--month= : Calendar month in Israel time, YYYY-MM (default: last month)}
        {--csv : Print the statement as CSV, with a row per referred account}';

    protected $description = 'Print the monthly partner commission statement per partner_<code> (read-only; refunds are read from Paddle)';

    public function handle(PartnerStatement $statement): int
    {
        try {
            $report = $statement->report(PartnerStatement::month($this->option('month') ?? PartnerStatement::lastMonth()));
        } catch (InvalidArgumentException $exception) {
            $this->error($exception->getMessage());

            return self::INVALID;
        }

        if ($this->option('csv')) {
            $this->output->write($statement->csv($report));

            return self::SUCCESS;
        }

        $this->line("Partner statement {$report['month']} ({$report['timezone']}), amounts in ILS excluding VAT.");
        if (!$report['month_complete']) {
            $this->warn('The month is not over: figures run to '.$report['observed_until'].'.');
        }
        if ($report['refunds']['status'] !== 'checked') {
            $this->warn("Refunds could not be read from Paddle ({$report['refunds']['reason']}): commission is before refunds. Check Paddle before paying.");
        }
        $money = fn (int $minor) => PartnerStatement::money($minor);
        $this->table(
            ['Partner code', 'Signups (month / to date)', 'Paying (month / to date)', 'Payments month', 'Payments to date', 'Refunds month', 'Commission', 'Brought forward', 'Due', 'Payable', 'Carried forward'],
            array_map(fn (array $partner) => [
                $partner['partner_code'],
                "{$partner['signups_in_month']} / {$partner['signups_to_date']}".($partner['excluded_accounts'] > 0 ? " (+{$partner['excluded_accounts']} excluded)" : ''),
                "{$partner['paying_accounts_in_month']} / {$partner['paying_accounts_to_date']}",
                $money($partner['payments_in_month']),
                $money($partner['payments_to_date']),
                $money($partner['refunds_in_month']),
                $money($partner['commission_in_month']),
                $money($partner['balance_brought_forward']),
                $money($partner['balance_due']),
                $money($partner['payable']),
                $money($partner['carried_forward']),
            ], $report['partners']),
        );
        $totals = $report['totals'];
        $this->line(sprintf(
            'Total: %d partner codes, commission %s, payable %s, carried forward %s.',
            count($report['partners']),
            $money($totals['commission_in_month']),
            $money($totals['payable']),
            $money($totals['carried_forward']),
        ));
        $this->line('Per-account rows: --csv, or Admin → שותפים (/admin/partners).');

        return self::SUCCESS;
    }
}
