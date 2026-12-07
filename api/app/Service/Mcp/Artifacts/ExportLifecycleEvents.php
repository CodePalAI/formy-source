<?php

namespace App\Service\Mcp\Artifacts;

use App\Events\Mcp\McpConnectionRevoked;
use App\Events\Mcp\McpOperationPayloadPruned;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Mcp\McpArtifact;
use App\Models\Mcp\McpExportSource;
use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Exports\ExportSources;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Observability\McpPrivateExecutionFailure;
use Closure;
use Illuminate\Contracts\Container\Container;
use Illuminate\Support\Facades\DB;

final readonly class ExportLifecycleEvents
{
    public function __construct(private Container $container)
    {
    }

    public function operationCreated(McpOperation $operation): void
    {
        if ($operation->operation_type !== 'submissions.export') {
            return;
        }
        $this->container->make(McpPrivateExecution::class)->run(function () use ($operation): void {
            $this->container->make(ExportSources::class)->created($operation);
        });
    }

    public function submissionDeleted(FormSubmission $submission): void
    {
        $formId = (int) $submission->form_id;
        $id = (int) $submission->id;
        $this->afterCommit(function () use ($formId, $id): void {
            if (McpExportSource::query()->where('form_id', $formId)->whereJsonContains('row_ids', $id)->exists()) {
                $this->container->make(ArtifactMaintenance::class)->erasedSubmission($formId, $id);
            }
        });
    }

    public function formDeleted(Form $form): void
    {
        $id = (int) $form->id;
        $this->afterCommit(function () use ($id): void {
            if (McpExportSource::query()->where('form_id', $id)->exists()) {
                $this->container->make(ArtifactMaintenance::class)->erasedForm($id);
            }
        });
    }

    public function connectionRevoked(McpConnectionRevoked $event): void
    {
        $id = $event->connectionId;
        $consentChanged = $event->reason === 'consent_changed';
        $this->afterCommit(function () use ($id, $consentChanged): void {
            if (McpOperation::query()->where('connection_id', $id)->where('operation_type', 'submissions.export')
                ->whereNull('payload_pruned_at')->exists()) {
                $maintenance = $this->container->make(ArtifactMaintenance::class);
                if ($consentChanged) {
                    $maintenance->supersededConsent($id);
                } else {
                    $maintenance->revokedConnection($id);
                }
            }
        });
    }

    public function payloadPruned(McpOperationPayloadPruned $event): void
    {
        $id = $event->operationId;
        $this->afterCommit(function () use ($id): void {
            if (McpExportSource::query()->whereKey($id)->exists()
                || McpArtifact::query()->where('operation_id', $id)->exists()) {
                $this->container->make(ArtifactMaintenance::class)->prunedOperation($id);
            }
        });
    }

    private function afterCommit(Closure $work): void
    {
        DB::afterCommit(function () use ($work): void {
            try {
                $this->container->make(McpPrivateExecution::class)->run($work);
            } catch (McpPrivateExecutionFailure $failure) {
                // The lifecycle change already committed; retained indexes/tombstones make cleanup retryable.
                report($failure);
            }
        });
    }
}
