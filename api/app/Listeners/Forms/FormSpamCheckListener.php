<?php

namespace App\Listeners\Forms;

use App\Events\Forms\FormSaved;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Observability\McpPrivateQueueDispatch;

class FormSpamCheckListener
{
    public function handle(FormSaved $event): void
    {
        app(McpPrivateExecution::class)->run(function () use ($event): void {
            app(McpPrivateQueueDispatch::class)->afterCommitFormSafety(
                $event->form->getConnection(),
                (int) $event->form->id,
            );
        });
    }
}
