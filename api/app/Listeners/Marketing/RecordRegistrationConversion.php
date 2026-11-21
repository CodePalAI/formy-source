<?php

namespace App\Listeners\Marketing;

use App\Events\Models\UserCreated;
use App\Service\Marketing\MetaConversions;
use Illuminate\Contracts\Events\ShouldHandleEventsAfterCommit;

class RecordRegistrationConversion implements ShouldHandleEventsAfterCommit
{
    public function __construct(private MetaConversions $metaConversions)
    {
    }

    public function handle(UserCreated $event): void
    {
        $this->metaConversions->recordRegistration($event->user);
    }
}
