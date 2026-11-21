<?php

namespace App\Service\Mcp\Contracts;

enum Disclosure: string
{
    case Metadata = 'metadata';
    case FormDefinition = 'form_definition';
    case Responses = 'allowed_response_fields';
    case Aggregates = 'allowed_aggregates';
    case Contacts = 'contact_pii';
    case Participants = 'participant_pii';
    case Members = 'member_pii';
    case IntegrationMetadata = 'redacted_integration';
    case CredentialMetadata = 'credential_metadata';
    case Billing = 'billing_metadata';
    case Finance = 'accounting_metadata';
    case Audit = 'customer_audit';
    case Artifact = 'artifact_reference';
    case Continuation = 'secure_continuation';
    case None = 'none';

    /** @return list<Grant> */
    public function requiredGrants(): array
    {
        return match ($this) {
            self::Responses => [Grant::SubmissionsRead],
            self::Aggregates => [Grant::SubmissionsAggregate],
            self::Contacts => [Grant::ContactsRead],
            self::Participants => [Grant::SigningRead],
            self::Members => [Grant::WorkspacesMembersRead],
            self::CredentialMetadata => [Grant::CredentialsRead],
            self::Billing => [Grant::BillingRead],
            self::Finance => [Grant::FinanceRead],
            self::Audit => [Grant::AuditRead],
            self::Artifact => [Grant::ArtifactsRead],
            default => [],
        };
    }

    /** @return list<Grant> */
    public function conditionalGrants(): array
    {
        return match ($this) {
            self::Responses, self::Aggregates, self::Contacts, self::Participants, self::Members, self::Artifact,
            self::Audit, self::Finance, self::Billing => [Grant::SensitiveDataRead],
            default => [],
        };
    }
}
