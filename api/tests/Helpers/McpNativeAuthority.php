<?php

namespace Tests\Helpers;

use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationRecordPolicy;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementManifest;
use Illuminate\Support\Facades\DB;

final class McpNativeAuthority
{
    public array $calls = [];
    public array $tiers = [];
    public array $requirements = [];

    public static function configure(bool $bootstrap = true, bool $adoptConfiguration = true): self
    {
        if ($bootstrap) {
            McpOperations::configure(durable: true);
            McpOperations::schema();
        }
        NativeEntitlementPostgresTestCase::nativeEvents();
        config([
            'native-entitlements.authority_generation' => 1,
            'mcp_test.native_form_commit' => true,
            'formy.pricing_enabled' => true,
            'opnform.extra_pro_users_emails' => [],
        ]);
        if ($adoptConfiguration) {
            DB::table('native_entitlement_policy_state')->where('id', 1)->update([
                'config_fingerprint' => app(NativeEntitlementManifest::class)->fingerprint(),
            ]);
        }
        app()->instance(self::class, $probe = new self());
        app()->instance(McpOperationPolicies::class, new McpOperationPolicies());
        app()->instance(OperationAdapters::class, new OperationAdapters());
        foreach (['forms.fields.draft', 'sending.dispatch'] as $id) {
            app(McpOperationPolicies::class)->register($id, new McpNativeAuthorityPolicy($probe));
            app(OperationAdapters::class)->register(new McpNativeAuthorityAdapter($id, $probe));
        }
        foreach (['operations.status', 'operations.result', 'operations.cancel'] as $id) {
            app(McpOperationPolicies::class)->register($id, app(OperationRecordPolicy::class));
        }

        return $probe;
    }

    public function called(string $name): void
    {
        $this->calls[$name] = ($this->calls[$name] ?? 0) + 1;
    }

    public static function readSet(int $formId): EntitlementReadSet
    {
        $form = DB::table('forms')->where('id', $formId)->whereNull('deleted_at')->first(['id', 'workspace_id'])
            ?? throw new OperationException(OperationFailure::NotFound);

        return new EntitlementReadSet(EntitlementProfile::FormDefinition, [$form->workspace_id], [$form->id => $form->workspace_id]);
    }
}
