<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Projections\MetadataProjector;
use App\Service\Mcp\Runtime\Adapters\AccountReadAdapter;
use App\Service\Mcp\Runtime\Adapters\ContextReadAdapter;
use App\Service\Mcp\Runtime\Adapters\FieldsReadAdapter;
use App\Service\Mcp\Runtime\Adapters\FoldersReadAdapter;
use App\Service\Mcp\Runtime\Adapters\FormReadAdapter;
use App\Service\Mcp\Runtime\Adapters\FormsListAdapter;
use App\Service\Mcp\Runtime\Adapters\HistoryReadAdapter;
use App\Service\Mcp\Runtime\Adapters\IntegrationsReadAdapter;
use App\Service\Mcp\Runtime\Adapters\WorkspacesReadAdapter;
use App\Service\Mcp\Schemas\CursorCodec;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Schemas\ResultEnvelope;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Mcp\Transport\McpToolCallHandler;
use App\Service\Plans\NativeEntitlementCapabilities;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Contracts\Container\Container;
use LogicException;

final class McpRuntimeRegistration
{
    /** @param list<McpReadAdapter> $additionalAdapters */
    public static function register(Container $container, array $additionalAdapters = []): void
    {
        if (!array_is_list($additionalAdapters)) {
            throw new LogicException('Additional MCP read adapters must be a list.');
        }
        if ($container->bound(McpReadRegistry::class) || $container->bound(McpToolCallHandler::class)) {
            throw new LogicException('MCP runtime must be explicitly registered once.');
        }
        if (!$container->bound(McpOperationPolicies::class)) {
            throw new LogicException('The dedicated MCP authorizer must be installed before the runtime.');
        }
        foreach ([
            OperationRegistry::class => static fn () => OperationRegistry::application(),
            OperationSchemaRegistry::class => static fn () => OperationSchemaRegistry::application(),
            McpRuntimeLimits::class => static fn () => new McpRuntimeLimits(),
        ] as $class => $factory) {
            if (!$container->bound($class)) {
                $container->singleton($class, $factory);
            }
        }

        $schemas = $container->make(OperationSchemaRegistry::class);
        $contracts = new SafeContractValidator($schemas);
        $projector = new MetadataProjector($schemas);
        $limits = $container->make(McpRuntimeLimits::class);
        $sources = new McpStoredReadSource($limits, $schemas, $projector);
        $access = new McpReadAccess($container->make(OperationRegistry::class));
        $forms = new McpFormReadAccess($access, new McpLiveEntitlements());
        $fields = new McpReadFields($access, $sources);
        $snapshots = new McpReadSnapshots($projector);
        $cursorCodec = $container->bound(CursorCodec::class) ? $container->make(CursorCodec::class) : null;
        $pager = new McpReadPager($schemas, $limits, $cursorCodec);
        $adapters = [
            new ContextReadAdapter($access, $projector),
            new AccountReadAdapter($access, $sources, $snapshots, $projector),
            new WorkspacesReadAdapter($access, $pager, $projector, $sources),
            new FoldersReadAdapter($access, $pager, $projector, $sources, $container->make(NativeEntitlementRoots::class), $container->make(NativeEntitlementCapabilities::class)),
            new FormsListAdapter($access, $forms, $pager, $snapshots, $projector, $sources),
            new FormReadAdapter($access, $forms, $fields, $snapshots, $projector, $contracts, $sources),
            new FieldsReadAdapter($access, $forms, $fields, $snapshots, $projector, $contracts, $sources),
            new HistoryReadAdapter($access, $forms, $pager, $snapshots, $projector),
            new IntegrationsReadAdapter($access, $forms, $pager, $snapshots, $projector),
        ];
        $registry = new McpReadRegistry($container->make(OperationRegistry::class), $schemas, $contracts, [...$adapters, ...$additionalAdapters], $cursorCodec);
        $policies = $container->make(McpOperationPolicies::class);
        foreach ($registry->all() as $binding) {
            if ($policies->has($binding->operation->id)) {
                throw new LogicException('MCP read policy is already registered.');
            }
        }
        foreach ($registry->all() as $binding) {
            $policies->register($binding->operation->id, $binding->policy);
        }
        $container->instance(SafeContractValidator::class, $contracts);
        $container->instance(ResultEnvelope::class, new ResultEnvelope($schemas, $contracts));
        $container->instance(McpReadRegistry::class, $registry);
        $container->bind(McpRuntimeCatalog::class, static fn (Container $current): McpRuntimeCatalog => new McpRuntimeCatalog(
            $current->make(McpReadRegistry::class),
            $current->make(McpOperationPolicies::class),
            $current->make(McpRuntimeLimits::class),
            $current->bound(McpOperationInstallation::class) ? $current->make(McpOperationInstallation::class) : null,
        ));
        $container->bind(McpToolCallHandler::class, McpRuntimeDispatcher::class);
    }
}
