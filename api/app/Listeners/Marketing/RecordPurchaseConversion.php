<?php

namespace App\Listeners\Marketing;

use App\Models\User;
use App\Service\Marketing\MetaConversions;
use Laravel\Paddle\Events\TransactionCompleted;

class RecordPurchaseConversion
{
    public function __construct(private MetaConversions $metaConversions)
    {
    }

    public function handle(TransactionCompleted $event): void
    {
        if (!$event->billable instanceof User) {
            return;
        }

        $this->metaConversions->recordPurchase($event->billable, $event->transaction, $event->payload);
    }
}
