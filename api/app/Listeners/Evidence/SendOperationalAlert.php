<?php

declare(strict_types=1);

namespace App\Listeners\Evidence;

use App\Events\Evidence\EvidenceOperationalAlert;
use App\Services\Evidence\Alerts\EvidenceAlerts;
use Illuminate\Contracts\Queue\ShouldQueue;

final class SendOperationalAlert implements ShouldQueue
{
    public function handle(EvidenceOperationalAlert $event): void
    {
        app(EvidenceAlerts::class)->send($event->code, $event->context);
    }
}
