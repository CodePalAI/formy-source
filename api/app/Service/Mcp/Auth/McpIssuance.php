<?php

namespace App\Service\Mcp\Auth;

use App\Models\Mcp\McpAuthCode;
use App\Models\Mcp\McpConnection;
use App\Models\Mcp\McpOAuthPrincipal;
use App\Models\Mcp\McpRefreshFamily;
use App\Models\Mcp\McpRefreshToken;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Mcp\Clients\McpClientBinding;
use App\Service\Mcp\Clients\McpClientIdentifiers;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\DB;

/** Transaction-local state shared only by one League exchange and its repositories. */
final class McpIssuance
{
    public ?McpRefreshToken $refreshToken = null;

    public ?McpAuthCode $authCode = null;

    public ?McpRefreshFamily $family = null;

    public ?string $replayedFamilyId = null;

    public function __construct(
        public readonly ?string $clientId = null,
        public readonly ?string $resource = null,
        public readonly ?McpClientBinding $clientBinding = null,
    ) {
    }

    public function assertProtocolClient(string $protocolId): string
    {
        if ($this->clientBinding === null || $this->clientBinding->clientId !== $this->clientId
            || $this->clientBinding->protocolId !== $protocolId) {
            throw new McpOAuthException('invalid_grant');
        }
        app(McpClientIdentifiers::class)->assertBinding($this->clientBinding);

        return $this->clientBinding->clientId;
    }

    public function lockConnection(string $principalId): McpConnection
    {
        if (DB::transactionLevel() < 1 || $this->clientId === null || $this->resource === null) {
            throw new McpOAuthException('invalid_grant');
        }
        $principal = McpOAuthPrincipal::query()->find($principalId);
        if (! $principal || $principal->client_id !== $this->clientId) {
            throw new McpOAuthException('invalid_grant');
        }
        try {
            app(UserAuthorizationLock::class)->acquire($principal->user_id);
        } catch (ModelNotFoundException) {
            throw new McpOAuthException('invalid_grant');
        }
        $connection = McpConnection::query()->whereKey($principal->connection_id)->lockForUpdate()->first();
        if (! $connection || $connection->revoked_at !== null
            || app(McpClientRepository::class)->lockActive($this->clientId) === null) {
            throw new McpOAuthException('invalid_grant');
        }
        if ($this->clientBinding === null) {
            throw new McpOAuthException('invalid_grant');
        }
        $this->assertProtocolClient($this->clientBinding->protocolId);

        return $connection;
    }
}
