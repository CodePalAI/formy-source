<?php

namespace App\Service\Mcp\Authoring;

use App\Events\Forms\FormSaved;
use App\Listeners\Forms\FormSpamCheckListener;
use App\Models\User;
use App\Service\Admin\AdminAlertNotification;
use App\Service\Admin\NativeAlertConfigurationException;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpExecutionPolicy;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Auth\McpOperationPolicy;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Observability\McpQueuePayloadGuard;
use App\Service\Mcp\Observability\McpQueuePayloadRejected;
use App\Service\Mcp\Operations\OperationAdapter;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Runtime\McpOperationTool;
use App\Service\Mcp\Schemas\Authoring\AuthoringPreviewContract;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Schemas\ValueSchema;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementCapabilities;
use Illuminate\Events\Dispatcher;
use Illuminate\Queue\Events\JobFailed;
use Illuminate\Queue\Events\JobQueueing;

final readonly class DraftAuthoringTool implements McpOperationTool
{
    public function __construct(
        private DraftAuthoringAdapter $domain,
        private DraftAuthoringPolicy $authorization,
        private AuthoringPreviewContract $preview,
        private OperationAdapters $adapters,
        private McpOperationPolicies $policies,
        private ApprovalPreviewContracts $previews,
        private OperationSchemaRegistry $schemas,
        private McpQueuePayloadGuard $queues,
    ) {
    }

    public function adapter(): OperationAdapter
    {
        return $this->domain;
    }

    public function policy(): McpOperationPolicy
    {
        return $this->authorization;
    }

    public function ready(): bool
    {
        $id = $this->domain->operationId();
        $version = $this->domain->version();
        if (! $this->policies->has($id) || $this->policies->forOperation($id) !== $this->authorization
            || ! $this->previews->has($id, $version) || $this->previews->forOperation($id, $version) !== $this->preview
            || $this->preview->operationId() !== $id || $this->preview->operationVersion() !== $version
            || $this->preview->kind() !== 'form_authoring' || $this->preview->version() !== 1
            || $this->schemas->get($id)->version !== $version
            || ! app()->bound(NativeEntitlementCapabilities::class)
            || ! app(NativeEntitlementCapabilities::class)->supports(EntitlementProfile::FormDefinition)
            || ! app()->bound(McpPrivateExecution::class) || ! $this->nativeHooks()) {
            return false;
        }
        try {
            if ($this->adapters->get($id, $version) !== $this->domain) {
                return false;
            }
        } catch (OperationException $exception) {
            if ($exception->failure !== OperationFailure::NotConfigured) {
                throw $exception;
            }

            return false;
        }
        try {
            $this->queues->assertFormSafetyConnection(config('queue.default'));
            app(AdminAlertNotification::class)->assertConfigured();
        } catch (McpQueuePayloadRejected|NativeAlertConfigurationException) {
            return false;
        }

        return $this->authorization instanceof McpExecutionPolicy;
    }

    public function discoverable(McpCredentialContext $credential): bool
    {
        $required = [Grant::FormsDraftsWrite->value, Grant::FormsRead->value, Grant::JobsRead->value];
        if (array_diff($required, $credential->scopeCeiling()) !== []) {
            return false;
        }
        $snapshot = $credential->grants()->snapshot();
        foreach ($snapshot['selection']['workspaces'] as $index => $workspace) {
            $membership = $snapshot['memberships'][$index] ?? null;
            if (($membership['workspace_id'] ?? null) !== $workspace['workspace_id']
                || ! in_array($membership['role'] ?? null, [User::ROLE_ADMIN, User::ROLE_USER], true)
                || array_diff($required, $workspace['grants']) !== []) {
                continue;
            }
            if ($workspace['forms'] === null) {
                return true;
            }
            foreach ($workspace['forms'] as $form) {
                if ($form['field_ids'] === null
                    || ($this->domain->operationId() !== 'forms.settings.draft' && $form['field_ids'] !== [])) {
                    return true;
                }
            }
        }

        return false;
    }

    public function description(): string
    {
        $slice = match ($this->domain->operationId()) {
            'forms.fields.draft' => 'Add eight reviewed root field kinds; update common attributes or replace select option lists; remove or move draft fields.',
            'forms.settings.draft' => 'Edit the nineteen reviewed scalar draft settings, including explicit nullable clears.',
            'forms.calculations.draft' => 'Update numeric computed formulas on existing draft fields with full dependency authorization.',
            'forms.logic.draft' => 'Assign bounded typed conditions and native actions to existing draft fields, or clear logic by omitting logic. Never evaluates respondent data.',
        };

        return $slice.' Requires exact revision, idempotency, disclosure and operations.read grants. Consequential changes require fresh Formy confirmation. Standard automated safety processing, including operator notifications, remains active. Unsupported variants fail closed.';
    }

    public function resultSchema(): ValueSchema
    {
        return $this->schemas->get($this->domain->operationId())->output;
    }

    private function nativeHooks(): bool
    {
        $events = app('events');
        if (! $events instanceof Dispatcher) {
            return false;
        }
        $listeners = $events->getRawListeners();
        foreach ([
            [FormSaved::class, FormSpamCheckListener::class, 'handle'],
            [JobQueueing::class, McpQueuePayloadGuard::class, 'handle'],
            [JobFailed::class, McpQueuePayloadGuard::class, 'failed'],
        ] as [$event, $listener, $method]) {
            $registered = $listeners[$event] ?? [];
            if (! in_array([$listener, $method], $registered, true)
                && ! in_array($listener.'@'.$method, $registered, true)
                && ($method !== 'handle' || ! in_array($listener, $registered, true))) {
                return false;
            }
        }

        return true;
    }
}
