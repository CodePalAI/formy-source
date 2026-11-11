<?php

declare(strict_types=1);

namespace App\Listeners\Evidence;

use App\Events\Evidence\EvidenceRequestNeedsAttention;
use App\Services\Evidence\Alerts\EvidenceAlerts;
use Illuminate\Contracts\Queue\ShouldQueue;

final class SendRequestAttentionAlert implements ShouldQueue
{
    public function handle(EvidenceRequestNeedsAttention $event): void
    {
        app(EvidenceAlerts::class)->send('request_attention', ['request_id' => $event->requestId, 'reason' => $event->reason, 'scope_key' => $event->requestId]);
    }
}
