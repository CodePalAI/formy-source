<?php

namespace App\Service\Mcp\Contracts;

final readonly class AuthorizationRequirements
{
    /**
     * @param list<Grant> $grants All required, never alternatives.
     * @param list<Grant> $disclosureGrants Required in addition to action grants.
     * @param list<Grant> $conditionalGrants Required when sensitive fields are involved,
     * including filters, ordering, grouping and counts, not only returned values.
     * @param list<string> $sources
     */
    public function __construct(
        public string $rule,
        public string $authentication,
        public string $role,
        public string $object,
        public string $entitlements,
        public array $grants,
        public array $disclosureGrants,
        public array $conditionalGrants,
        public array $sources,
        public string $transportPlans = 'all',
        public string $patEligibility = 'unchanged',
    ) {
    }

    public static function fromArray(string $id, array $rule, array $grants, Disclosure $disclosure, Classification $classification): self
    {
        ContractData::keys($rule, ['role', 'object', 'entitlements', 'sources'], [], "rule {$id}");

        return new self(
            rule: $id,
            authentication: match ($classification) {
                Classification::Excluded => 'not_applicable',
                Classification::BrowserCompleted => 'delegated_handoff_then_trusted_browser',
                default => 'dedicated_oauth_and_request_scoped_delegated_context',
            },
            role: ContractData::text($rule['role'], "rule {$id}.role"),
            object: ContractData::text($rule['object'], "rule {$id}.object"),
            entitlements: ContractData::text($rule['entitlements'], "rule {$id}.entitlements"),
            grants: $grants,
            disclosureGrants: $disclosure->requiredGrants(),
            conditionalGrants: $disclosure->conditionalGrants(),
            sources: ContractData::paths($rule['sources'], "rule {$id}.sources"),
        );
    }
}
