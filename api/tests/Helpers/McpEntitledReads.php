<?php

namespace Tests\Helpers;

use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Runtime\McpReadRegistry;
use App\Service\Mcp\Schemas\CursorCodec;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Schemas\ResultEnvelope;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Mcp\Submissions\SubmissionReadModule;
use App\Service\Plans\NativeEntitlementManifest;
use Closure;
use Illuminate\Support\Facades\DB;
use stdClass;

final class McpEntitledReads
{
    public static function configure(bool $adoptConfiguration = true): void
    {
        McpReadRuntime::configure();
        NativeEntitlementPostgresTestCase::nativeEvents();
        config([
            'formy.pricing_enabled' => true,
            'opnform.extra_pro_users_emails' => [],
            'native-entitlements.authority_generation' => 1,
            'pricing.test.pro.product_id' => 'prod_test_pro',
            'pricing.test.basic.product_id' => 'prod_test_basic',
        ]);
        $registry = new McpReadRegistry(
            app(OperationRegistry::class),
            app(OperationSchemaRegistry::class),
            app(SafeContractValidator::class),
            [
                ...array_map(static fn ($binding) => $binding->adapter, array_values(app(McpReadRegistry::class)->all())),
                ...SubmissionReadModule::adapters(app()),
            ],
            app(CursorCodec::class),
        );
        $policies = new McpOperationPolicies();
        foreach ($registry->all() as $binding) {
            $policies->register($binding->operation->id, $binding->policy);
        }
        app()->instance(McpOperationPolicies::class, $policies);
        app()->instance(McpReadRegistry::class, $registry);
        if ($adoptConfiguration) {
            self::adoptConfiguration();
        }
    }

    public static function adoptConfiguration(): void
    {
        DB::table('native_entitlement_policy_state')->where('id', 1)->update([
            'config_fingerprint' => app(NativeEntitlementManifest::class)->fingerprint(),
        ]);
    }

    /** Internal mechanics, not HTTP exposure: no capability override or manufactured scope. */
    public static function read(McpCredentialContext $context, string $operation, stdClass $arguments, ?Closure $projected = null): stdClass
    {
        $binding = app(McpReadRegistry::class)->all()[$operation];
        $contracts = app(SafeContractValidator::class);
        $input = $contracts->inputShape($operation, $arguments);

        return app(McpGrantAuthorizer::class)->executeDirect(
            $context,
            $operation,
            get_object_vars($input),
            function ($actor, McpCredentialContext $fresh, McpOperationAuthorization $authorization) use ($binding, $input, $contracts, $projected): stdClass {
                $read = $binding->adapter->read($fresh, $input, $authorization);
                $input = $contracts->input($binding->operation->id, $input, $read->fields);
                $result = app(ResultEnvelope::class)->make($binding->operation->id, 'read', $read->data, $read->fields, $input);
                $projected?->__invoke();

                return $result;
            },
        );
    }
}
