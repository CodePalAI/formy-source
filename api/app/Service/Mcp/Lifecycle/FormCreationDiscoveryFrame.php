<?php

namespace App\Service\Mcp\Lifecycle;

use App\Models\Mcp\McpFormCreationClaim;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Projections\Lifecycle\CreateResult;
use App\Service\Mcp\Schemas\FormsLifecycle\CreateSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use Illuminate\Database\Connection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use LogicException;
use PDO;
use stdClass;

/** Bounded discovery hints only; never a grant, row-adoption or decryption authority. */
final class FormCreationDiscoveryFrame
{
    public readonly Connection $connection;
    private readonly PDO $pdo;
    private readonly array $identifiers;
    private readonly string $fingerprint;
    private readonly string $tokenId;
    private readonly string $familyId;
    private readonly stdClass $input;
    public readonly string $claimId;
    private bool $open = true;
    private bool $admitted = false;
    private ?string $admissionStamp = null;

    public function __construct(
        private readonly FormCreationDiscovery $owner,
        McpCredentialContext $context,
        stdClass $input,
        public readonly string $requestHash,
        public readonly string $identityScope,
        public readonly string $keyHash,
        private readonly ?stdClass $hint,
    ) {
        $this->connection = DB::connection();
        $this->input = clone $input;
        $this->pdo = $this->connection->getPdo();
        $this->identifiers = $context->identifiers();
        $this->fingerprint = $context->authorityFingerprint();
        $this->tokenId = $context->tokenId;
        $this->familyId = $context->familyId;
        $this->claimId = $hint?->id ?? (string) Str::uuid();
    }

    public function __serialize(): array
    {
        throw new LogicException('Creation discovery frames cannot be serialized.');
    }

    public function assertOpen(): void
    {
        if (! $this->open || ! $this->owner->owns($this) || DB::connection() !== $this->connection
            || $this->connection->getPdo() !== $this->pdo
            || ($this->connection->transactionLevel() > 0) !== $this->pdo->inTransaction()) {
            throw new OperationException(OperationFailure::InvalidState);
        }
    }

    public function assertCredential(McpCredentialContext $context): void
    {
        $this->assertOpen();
        if ($context->identifiers() !== $this->identifiers || $context->tokenId !== $this->tokenId
            || $context->familyId !== $this->familyId || ! hash_equals($this->fingerprint, $context->authorityFingerprint())) {
            throw new OperationException(OperationFailure::InvalidState);
        }
    }

    public function assertArguments(stdClass $arguments): void
    {
        $this->assertOpen();
        $arguments = CreateSchemas::validateInput($arguments);
        if (! hash_equals($this->requestHash, app(OperationPayloads::class)->digest(
            $arguments,
            app(OperationLimits::class)->get('request_bytes'),
        ))) {
            throw new OperationException(OperationFailure::InvalidState);
        }
    }

    public function assertDiscovery(?McpFormCreationClaim $claim): void
    {
        $this->assertOpen();
        $expected = $this->admitted ? $this->admissionStamp
            : ($this->hint === null ? null : JsonValue::canonical($this->hint));
        if (($claim === null) !== ($expected === null)
            || ($claim !== null && JsonValue::canonical(FormCreationClaims::hint($claim)) !== $expected)) {
            // The next invocation must rediscover a winner before acquiring its Form root.
            throw new OperationException(OperationFailure::IdempotencyConflict);
        }
    }

    public function admit(McpFormCreationClaim $claim): void
    {
        $this->assertOpen();
        if ($this->admitted || $claim->id !== $this->claimId
            || $claim->identity_scope !== $this->identityScope || $claim->key_hash !== $this->keyHash
            || $claim->request_hash !== $this->requestHash) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $this->admitted = true;
        $this->admissionStamp = JsonValue::canonical(FormCreationClaims::hint($claim));
    }

    public function assertAdmitted(): void
    {
        $this->assertOpen();
        if (! $this->admitted || DB::transactionLevel() < 1) {
            throw new OperationException(OperationFailure::InvalidState);
        }
    }

    public function input(): stdClass
    {
        $this->assertOpen();

        return clone $this->input;
    }

    public function readSet(?stdClass $result = null): EntitlementReadSet
    {
        $this->assertOpen();
        $formId = $this->hint !== null && hash_equals($this->hint->request_hash, $this->requestHash)
            ? $this->hint->form_id : null;
        if ($result !== null) {
            $result = (new CreateResult())->validateData($result);
            if ($result->workspace_id !== $this->input->workspace_id
                || ($formId !== null && $result->form_id !== $formId)
                || ($this->hint === null && ! $this->admitted)
                || ($this->hint !== null && $formId === null)) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            $formId = $result->form_id;
        }

        return new EntitlementReadSet(
            EntitlementProfile::FormDefinition,
            [$this->input->workspace_id],
            $formId === null ? [] : [$formId => $this->input->workspace_id],
        );
    }

    public function close(): void
    {
        $this->open = false;
    }
}
