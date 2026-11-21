<?php

namespace App\Console\Commands\Drive;

use App\Jobs\Integrations\DeliverDriveSubmissionJob;
use App\Models\Integration\DriveSubmissionDelivery;
use App\Service\Integrations\Drive\DriveDeliveryRecovery;
use Illuminate\Console\Command;

class RecoverDriveDeliveriesCommand extends Command
{
    protected $signature = 'drive:recover-deliveries
        {--limit=100 : Maximum deliveries per recovery pass}
        {--dry-run : Report without changing state or dispatching jobs}
        {--retry= : Explicitly retry one unavailable delivery after repairing its cause}';

    protected $description = 'Recover registered Drive deliveries without repeating verified uploads';

    public function handle(DriveDeliveryRecovery $recovery): int
    {
        if ($this->option('retry') !== null) {
            if ($this->option('dry-run')) {
                $this->error('Use --dry-run for the sweep, without --retry.');

                return self::FAILURE;
            }
            $delivery = DriveSubmissionDelivery::find((int) $this->option('retry'));
            if (!$delivery || !$recovery->retry($delivery)) {
                $this->error('This delivery cannot be retried with its original binding and snapshot.');

                return self::FAILURE;
            }
            DeliverDriveSubmissionJob::dispatch((int) $delivery->id)->afterCommit();
            $this->info('Drive delivery queued with its existing upload IDs.');

            return self::SUCCESS;
        }

        $counts = $recovery->recover((int) $this->option('limit'), (bool) $this->option('dry-run'));
        $this->info('Drive recovery: ' . collect($counts)->map(fn ($count, $key) => $key . '=' . $count)->implode(', '));

        return self::SUCCESS;
    }
}
