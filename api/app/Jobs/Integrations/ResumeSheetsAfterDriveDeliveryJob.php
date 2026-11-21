<?php

namespace App\Jobs\Integrations;

use App\Service\Integrations\Sheets\SheetsDeliveryResumer;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

class ResumeSheetsAfterDriveDeliveryJob implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public int $tries = 1;

    public function __construct(public readonly int $driveDeliveryId)
    {
    }

    public function handle(SheetsDeliveryResumer $resumer): void
    {
        $resumer->resumeForDriveDelivery($this->driveDeliveryId);
    }
}
