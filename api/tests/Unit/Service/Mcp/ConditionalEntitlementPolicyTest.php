<?php

use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthorityPhases;
use App\Service\Mcp\Auth\McpConditionalEntitlementPolicy;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Contracts\Classification;
use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Contracts\Risk;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Plans\EntitlementReadSet;

it('never extends a plan-independent read decision into a mutating provider or consequential contract', function () {
    $policy = new class () implements McpConditionalEntitlementPolicy {
        public function requiresNativeEntitlements(OperationContract $operation, array $arguments): bool
        {
            return false;
        }

        public function entitlementReadSet(OperationContract $operation, array $arguments, ?SemanticProposal $proposal, McpAuthorityPhase $phase, ?stdClass $committedResult = null): EntitlementReadSet
        {
            throw new LogicException('This structural probe must not create a scope.');
        }

        public function authorize(McpPolicyContext $credential, OperationContract $operation, array $arguments): McpOperationAuthorization
        {
            throw new LogicException('This structural probe must not authorize an operation.');
        }
    };
    $operations = OperationRegistry::fromDirectory(dirname(__DIR__, 4).'/resources/mcp');
    foreach ($operations->all() as $operation) {
        $allowed = $operation->classification === Classification::Direct
            && $operation->semantics->risk === Risk::Read
            && ! $operation->semantics->mutates && ! $operation->semantics->writesFormDefinition
            && $operation->semantics->provider === 'none' && $operation->semantics->job === 'none'
            && $operation->semantics->approval === 'none';
        $check = fn () => McpAuthorityPhases::requiresNativeEntitlements($policy, $operation, [], McpAuthorityPhase::Direct);
        if ($allowed) {
            expect($check())->toBeFalse();
        } else {
            expect($check)->toThrow(OperationException::class);
        }
    }
});
