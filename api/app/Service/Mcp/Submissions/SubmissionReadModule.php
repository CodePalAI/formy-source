<?php

namespace App\Service\Mcp\Submissions;

use App\Service\Forms\Submissions\ScopedSubmissionReader;
use App\Service\Forms\Submissions\SubmissionReadBudget;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Projections\SubmissionProjector;
use App\Service\Mcp\Runtime\McpLiveEntitlements;
use App\Service\Mcp\Runtime\McpReadAccess;
use App\Service\Mcp\Runtime\McpReadAdapter;
use App\Service\Mcp\Runtime\McpRuntimeLimits;
use App\Service\Mcp\Schemas\CursorCodec;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Schemas\SafeContractValidator;
use Illuminate\Contracts\Container\Container;
use Illuminate\Database\DatabaseManager;
use LogicException;

final class SubmissionReadModule
{
    /** @return list<McpReadAdapter> Explicit inputs to the one runtime registration. */
    public static function adapters(Container $container): array
    {
        if (! $container->bound(OperationRegistry::class) || ! $container->bound(OperationSchemaRegistry::class)) {
            throw new LogicException('Bind canonical operation and schema registries before composing submission readers.');
        }
        $schemas = $container->make(OperationSchemaRegistry::class);
        $contracts = new SafeContractValidator($schemas);
        $budget = $container->bound(SubmissionReadBudget::class) ? $container->make(SubmissionReadBudget::class) : new SubmissionReadBudget();
        $reader = new ScopedSubmissionReader($container->make(DatabaseManager::class), $contracts, new SubmissionProjector($schemas), $budget);
        $fields = new SubmissionReadFields($contracts);
        $access = $container->make(McpReadAccess::class);
        $entitlements = $container->make(McpLiveEntitlements::class);
        $cursors = $container->bound(CursorCodec::class) ? $container->make(CursorCodec::class) : null;

        return [
            new SubmissionQueryAdapter(
                $reader,
                $fields,
                $access,
                $schemas,
                $contracts,
                $entitlements,
                $container->make(McpCredentialValidator::class),
                $container->make(McpRuntimeLimits::class),
                $cursors
            ),
            new SubmissionDetailAdapter($reader, $fields, $access, $schemas, $contracts, $entitlements),
            new SubmissionAnalyticsAdapter($reader, $fields, $access, $schemas, $contracts, $entitlements),
        ];
    }
}
