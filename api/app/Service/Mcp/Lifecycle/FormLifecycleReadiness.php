<?php

namespace App\Service\Mcp\Lifecycle;

use App\Events\Forms\FormSaved;
use App\Events\Models\FormCreated;
use App\Listeners\Email\AnnounceFormLifecycle;
use App\Listeners\Forms\FormSpamCheckListener;
use App\Listeners\Marketing\RecordFirstFormConversion;
use App\Service\Admin\AdminAlertNotification;
use App\Service\Admin\NativeAlertConfigurationException;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Observability\McpQueuePayloadGuard;
use App\Service\Mcp\Observability\McpQueuePayloadRejected;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Schemas\FormsLifecycle\TrashPreviewContract;
use App\Service\Mcp\Schemas\FormsLifecycle\TrashSchemas;
use App\Service\Mcp\Schemas\FormsLifecycle\UnpublishPreviewContract;
use App\Service\Mcp\Schemas\FormsLifecycle\UnpublishSchemas;
use App\Service\Mcp\Schemas\FormsLifecycle\CreatePreviewContract;
use App\Service\Mcp\Schemas\FormsLifecycle\CreateSchemas;
use App\Service\Mcp\Schemas\OperationSchema;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementCapabilities;
use Illuminate\Contracts\Container\Container;
use Illuminate\Events\Dispatcher;
use Illuminate\Queue\Events\JobFailed;
use Illuminate\Queue\Events\JobQueueing;

final readonly class FormLifecycleReadiness
{
    /** @var array<string, OperationSchema> */
    private array $profiles;

    public function __construct(
        private Container $container,
        private OperationRegistry $operations,
        private OperationSchemaRegistry $schemas,
        private OperationAdapters $adapters,
        private McpOperationPolicies $policies,
        private ApprovalPreviewContracts $previews,
    ) {
        $this->profiles = [
            TrashSchemas::OPERATION => $schemas->get(TrashSchemas::OPERATION),
            UnpublishSchemas::OPERATION => $schemas->get(UnpublishSchemas::OPERATION),
            CreateSchemas::OPERATION => $schemas->get(CreateSchemas::OPERATION),
        ];
    }

    public function ready(
        FormTrashTool|FormUnpublishTool|FormCreateTool $tool,
        TrashPreviewContract|UnpublishPreviewContract|CreatePreviewContract $preview,
    ): bool {
        foreach ([
            OperationRegistry::class => $this->operations,
            OperationSchemaRegistry::class => $this->schemas,
            OperationAdapters::class => $this->adapters,
            McpOperationPolicies::class => $this->policies,
            ApprovalPreviewContracts::class => $this->previews,
        ] as $class => $registry) {
            if (! $this->container->bound($class) || $this->container->make($class) !== $registry) {
                return false;
            }
        }
        $adapter = $tool->adapter();
        $policy = $tool->policy();
        $id = $adapter->operationId();
        $version = $adapter->version();
        foreach ([$tool, $adapter, $policy, $preview] as $instance) {
            if (! $this->container->bound($instance::class)
                || $this->container->make($instance::class) !== $instance) {
                return false;
            }
        }
        if ($version !== 1 || $preview->operationId() !== $id || $preview->operationVersion() !== $version
            || $preview->kind() !== ($tool instanceof FormCreateTool ? 'form_initialization' : 'form_lifecycle')
            || $preview->version() !== 1
            || ($this->schemas->all()[$id] ?? null) !== $this->profiles[$id]
            || ! $this->adapters->has($id, $version) || $this->adapters->get($id, $version) !== $adapter
            || ! $this->policies->has($id) || $this->policies->forOperation($id) !== $policy
            || ! $this->previews->has($id, $version) || $this->previews->forOperation($id, $version) !== $preview
            || ! $this->container->bound(NativeEntitlementCapabilities::class)
            || ! $this->container->bound(McpPrivateExecution::class)) {
            return false;
        }
        // The ordinary provider replaces its unavailable register-time capability at boot.
        $capability = $this->container->make(NativeEntitlementCapabilities::class);
        if (! $capability instanceof NativeEntitlementCapabilities
            || ! $capability->supports(EntitlementProfile::FormDefinition)
            || ! $this->container->make(McpPrivateExecution::class) instanceof McpPrivateExecution) {
            return false;
        }
        if ($tool instanceof FormTrashTool) {
            return true;
        }
        if ($tool instanceof FormCreateTool) {
            foreach ($adapter->services() as $class => $instance) {
                if (! $this->container->bound($class) || $this->container->make($class) !== $instance) {
                    return false;
                }
            }
            if (! $this->container->make(FormCreationClaims::class)->available()) {
                return false;
            }
        }
        if (! $this->nativeSaveHooks($tool instanceof FormCreateTool)) {
            return false;
        }
        try {
            $this->container->make(McpQueuePayloadGuard::class)->assertFormSafetyConnection(config('queue.default'));
            $this->container->make(AdminAlertNotification::class)->assertConfigured();
        } catch (McpQueuePayloadRejected|NativeAlertConfigurationException) {
            return false;
        }

        return true;
    }

    private function nativeSaveHooks(bool $creation = false): bool
    {
        if (! $this->container->bound('events')) {
            return false;
        }
        $events = $this->container->make('events');
        if (! $events instanceof Dispatcher) {
            return false;
        }
        $listeners = $events->getRawListeners();
        foreach ([
            [FormSaved::class, FormSpamCheckListener::class, 'handle'],
            [JobQueueing::class, McpQueuePayloadGuard::class, 'handle'],
            [JobFailed::class, McpQueuePayloadGuard::class, 'failed'],
            ...($creation ? [
                [FormCreated::class, AnnounceFormLifecycle::class, 'created'],
                [FormCreated::class, RecordFirstFormConversion::class, 'handle'],
            ] : []),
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
