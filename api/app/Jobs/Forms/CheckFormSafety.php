<?php

namespace App\Jobs\Forms;

use App\Models\Forms\Form;
use App\Service\Forms\FormSpamService;
use App\Service\Mcp\Observability\McpNativeSafetyPrivacy;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Observability\McpQueuePayloadGuard;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\App;
use InvalidArgumentException;

final class CheckFormSafety implements ShouldQueue
{
    use Queueable;

    public const TIMEOUT_SECONDS = 300;

    public int $tries = 1;

    public int $timeout = self::TIMEOUT_SECONDS;

    public bool $failOnTimeout = true;

    public function __construct(public readonly int $formId)
    {
        if ($formId < 1 || $formId > 9007199254740991) {
            throw new InvalidArgumentException('The form safety target is invalid.');
        }
    }

    public function handle(McpPrivateExecution $privacy): void
    {
        $privacy->run(function (): void {
            app(McpQueuePayloadGuard::class)->assertExecution($this);
            if (App::environment(['testing', 'e2e'])) {
                return;
            }
            // Preserve the native queued-event policy: review the current model,
            // independently of a caller's MCP connection or approval deadline.
            $form = Form::withTrashed()->findOrFail($this->formId);
            app(FormSpamService::class)->checkForm($form);
        });
    }

    public function middleware(): array
    {
        return [McpNativeSafetyPrivacy::class];
    }
}
