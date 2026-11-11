<?php

namespace App\Console\Commands\Email;

use App\Service\Email\EmailDeliverabilityGuard;
use Illuminate\Console\Command;

/**
 * Measures the sending reputation and trips the breaker when it has to.
 *
 * This is the only place the expensive aggregate runs. The send path reads the
 * verdict this writes, so the cost of protecting the account is one grouped
 * count every few minutes rather than one per email.
 */
class CheckEmailDeliverability extends Command
{
    protected $signature = 'formy:email:check-deliverability
        {--json : Emit the snapshot as JSON}
        {--dry-run : Report the rates without tripping the breaker}';

    protected $description = 'Measure bounce and complaint rates, pausing bulk email if they breach the thresholds';

    public function handle(EmailDeliverabilityGuard $guard): int
    {
        $dryRun = (bool) $this->option('dry-run');

        $result = $dryRun
            ? ['snapshot' => $guard->snapshot(), 'tripped' => false, 'state' => $guard->pauseState()]
            : $guard->evaluate();

        if ($this->option('json')) {
            $this->line((string) json_encode([
                'enabled' => $guard->enabled(),
                'dry_run' => $dryRun,
                'paused' => $result['state'] !== null,
                'tripped_now' => $result['tripped'],
                'state' => $result['state'],
                'snapshot' => $result['snapshot'],
            ], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));

            return self::SUCCESS;
        }

        $snapshot = $result['snapshot'];

        $this->components->twoColumnDetail('Window', $snapshot['window_days'].' day(s)');
        $this->components->twoColumnDetail('Attempted', (string) $snapshot['attempted']);
        $this->components->twoColumnDetail(
            'Bounce rate',
            $snapshot['bounce_rate'].'% (limit '.$snapshot['bounce_threshold'].'%)',
        );
        $this->components->twoColumnDetail(
            'Complaint rate',
            $snapshot['complaint_rate'].'% (limit '.$snapshot['complaint_threshold'].'%)',
        );

        if (! $snapshot['conclusive']) {
            $this->components->info(
                'Below the '.$snapshot['minimum_volume'].'-send floor; rates are reported but cannot trip the breaker.',
            );
        }

        if ($result['tripped']) {
            $this->components->error('Bulk sending paused: '.$result['state']['reason']);

            return self::FAILURE;
        }

        if ($result['state'] !== null) {
            $this->components->warn(
                'Already paused since '.$result['state']['paused_at'].' ('.$result['state']['reason'].').',
            );

            return self::SUCCESS;
        }

        $this->components->info('Sending reputation is within limits.');

        return self::SUCCESS;
    }
}
