<?php

namespace App\Service\Mcp\Auth;

use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Schemas\JsonValue;
use Carbon\CarbonImmutable;
use stdClass;

final readonly class McpExecutionBinding
{
    public function __construct(private OperationPayloads $payloads, private OperationLimits $limits)
    {
    }

    public function authorization(McpOperationAuthorization $authorization): stdClass
    {
        if (count($authorization->targets) > $this->limits->get('max_items')) {
            throw new OperationException(OperationFailure::LimitExceeded);
        }
        $targets = [];
        foreach ($authorization->targets as $target) {
            if (! $target instanceof McpAuthorizationTarget || ! array_is_list($target->fieldIds)
                || array_filter($target->fieldIds, fn ($field) => ! is_string($field)) !== []
                || count($target->fieldIds) > $this->limits->get('max_items')) {
                throw new OperationException(OperationFailure::InvalidState);
            }
            $fields = $target->fieldIds;
            $ids = $target->collectionIds;
            sort($fields, SORT_STRING);
            sort($ids, SORT_NUMERIC);
            $targets[] = (object) [
                'workspace_id' => $target->workspaceId, 'form_id' => $target->formId,
                'field_ids' => $fields, 'collection_kind' => $target->collectionKind, 'collection_ids' => $ids,
            ];
        }
        usort($targets, fn (stdClass $a, stdClass $b) => strcmp(JsonValue::canonical($a), JsonValue::canonical($b)));
        $grants = array_map(fn ($grant) => $grant->value, $authorization->additionalGrants);
        sort($grants);

        return (object) [
            'targets' => $targets,
            'uses_sensitive_data' => $authorization->usesSensitiveData,
            'requires_approval' => $authorization->requiresApproval,
            'additional_grants' => $grants,
        ];
    }

    public function authorizationHash(McpOperationAuthorization $authorization): string
    {
        return $this->payloads->digest($this->authorization($authorization), $this->limits->get('proposal_bytes'));
    }

    /** The caller must verify the sealed grant and its digest before using these as requirements. */
    public function restoreAuthorization(stdClass $value): McpOperationAuthorization
    {
        $keys = array_keys(get_object_vars($value));
        sort($keys);
        if ($keys !== ['additional_grants', 'requires_approval', 'targets', 'uses_sensitive_data']
            || ! is_array($value->targets) || ! array_is_list($value->targets) || $value->targets === []
            || count($value->targets) > $this->limits->get('max_items')
            || ! is_bool($value->uses_sensitive_data) || ! is_bool($value->requires_approval)
            || ! is_array($value->additional_grants) || ! array_is_list($value->additional_grants)
            || count($value->additional_grants) > count(Grant::cases())) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        $targets = [];
        foreach ($value->targets as $target) {
            if (! $target instanceof stdClass || ! is_array($target->field_ids ?? null)
                || count($target->field_ids) > $this->limits->get('max_items')) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            $targets[] = McpAuthorizationTarget::fromRecorded($target);
        }
        $grants = [];
        foreach ($value->additional_grants as $name) {
            $grant = is_string($name) ? Grant::tryFrom($name) : null;
            if ($grant === null) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            $grants[] = $grant;
        }
        $requirements = new McpOperationAuthorization($targets, $value->uses_sensitive_data, $value->requires_approval, $grants);
        if (! hash_equals($this->authorizationHash($requirements), $this->payloads->digest($value, $this->limits->get('proposal_bytes')))) {
            throw new OperationException(OperationFailure::StaleProposal);
        }

        return $requirements;
    }

    public function legacyHash(
        McpCredentialReference $reference,
        string $operation,
        int $version,
        int $schemaVersion,
        string $proposalHash,
        CarbonImmutable $expires,
    ): string {
        return $this->payloads->digest((object) [
            'identity' => (object) $reference->identifiers,
            'authority' => $reference->authorityFingerprint,
            'operation' => $operation,
            'version' => $version,
            'schema_version' => $schemaVersion,
            'proposal_hash' => $proposalHash,
            'expires_at' => $expires->utc()->format('Y-m-d\TH:i:s\Z'),
        ], $this->limits->get('request_bytes'));
    }

    public function hash(
        McpCredentialReference $reference,
        string $operation,
        int $version,
        int $schemaVersion,
        string $requestHash,
        string $proposalHash,
        CarbonImmutable $expires,
        int $familyRevision,
        string $targetsHash,
        ?string $subjectOperationId = null,
        ?CarbonImmutable $retainUntil = null,
    ): string {
        if (($subjectOperationId === null) !== ($retainUntil === null)) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        return $this->payloads->digest((object) [
            'identity' => (object) $reference->identifiers,
            'authority' => $reference->authorityFingerprint,
            'operation' => $operation,
            'version' => $version,
            'schema_version' => $schemaVersion,
            'request_hash' => $requestHash,
            'proposal_hash' => $proposalHash,
            'expires_at' => $expires->utc()->format('Y-m-d\TH:i:s\Z'),
            'execution_authority_version' => 1,
            'family_id' => $reference->familyId,
            'family_revision' => $familyRevision,
            'source_token_id' => $reference->tokenId,
            'targets_hash' => $targetsHash,
            ...($subjectOperationId === null ? [] : [
                'subject_operation_id' => $subjectOperationId,
                'retain_until' => $retainUntil->utc()->format('Y-m-d\TH:i:s\Z'),
            ]),
        ], $this->limits->get('request_bytes'));
    }
}
