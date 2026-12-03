<?php

namespace App\Jobs\Integrations;

use App\Service\Integrations\Drive\DriveDeliveryProcessor;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

class DeliverDriveSubmissionJob implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public int $tries = 1;
    public int $timeout = 240;
    public bool $failOnTimeout = true;

    public function __construct(public readonly int $deliveryId)
    {
    }

    public function handle(DriveDeliveryProcessor $processor): void
    {
        $delay = $processor->advance($this->deliveryId);
        if ($delay !== null) {
            self::dispatch($this->deliveryId)->delay($delay)->afterCommit();
        }
    }

    // Worker death is recovered only after the durable lease expires. A queue
    // failed() callback can belong to a redelivery while the real worker lives.
}
