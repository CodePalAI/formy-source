<?php

namespace App\Listeners\Marketing;

use App\Events\Models\FormCreated;
use App\Service\Marketing\MetaConversions;
use Illuminate\Contracts\Events\ShouldHandleEventsAfterCommit;

class RecordFirstFormConversion implements ShouldHandleEventsAfterCommit
{
    public function __construct(private MetaConversions $metaConversions)
    {
    }

    public function handle(FormCreated $event): void
    {
        if ($event->suppressesOptionalCreationEffects()) {
            return;
        }
        $this->metaConversions->recordFirstForm($event->form, request());
    }
}
