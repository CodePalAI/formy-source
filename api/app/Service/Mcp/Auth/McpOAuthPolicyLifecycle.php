<?php

namespace App\Service\Mcp\Auth;

use App\Models\Mcp\Clients\McpClientIdentity;
use App\Models\Mcp\Clients\McpClientMetadataVersion;
use App\Models\Mcp\McpAuthorizationRequest;
use App\Models\Mcp\McpConnection;
use App\Models\Mcp\McpOAuthClient;
use App\Models\Mcp\McpOAuthPolicyState;
use App\Models\Mcp\McpOAuthPrincipal;
use App\Service\Mcp\Clients\McpClientDatabaseBudget;
use App\Service\Mcp\Clients\McpClientProfiles;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;
use LogicException;

final readonly class McpOAuthPolicyLifecycle
{
    public function __construct(
        private McpOAuthConfig $config,
        private McpClientProfiles $profiles,
        private McpRevocationService $revocation,
        private McpClientDatabaseBudget $database,
        private NativeEntitlementRoots $roots,
    ) {
    }

    /** Explicit fresh-install initialization; never adopts existing credentials or registrations. */
    public function initializeEmpty(): void
    {
        if ($this->roots->current() !== null) {
            throw new LogicException('OAuth policy initialization cannot run under native authority roots.');
        }
        $this->database->transaction(function (): void {
            DB::table('mcp_oauth_limits')->where('id', 'clients')->lockForUpdate()->firstOrFail();
            $state = McpOAuthPolicyState::query()->whereKey('issuer')->lockForUpdate()->first();
            if ($state) {
                app(McpOAuthPolicy::class)->assertActive();

                return;
            }
            if (McpOAuthClient::query()->exists() || McpOAuthPrincipal::query()->exists()
                || McpAuthorizationRequest::query()->exists() || McpConnection::query()->exists()) {
                throw new LogicException('Existing MCP authority requires explicit quiesce and retirement.');
            }
            $this->persist(new McpOAuthPolicyState(), [
                'id' => 'issuer', ...$this->publication(), 'revision' => 1, 'phase' => 'active',
            ]);
        });
    }

    public function quiesce(): void
    {
        $this->assertOutermost();
        $this->database->transaction(function (): void {
            DB::table('mcp_oauth_limits')->where('id', 'clients')->lockForUpdate()->firstOrFail();
            $state = McpOAuthPolicyState::query()->whereKey('issuer')->lockForUpdate()->first();
            if (! $state) {
                $this->persist(new McpOAuthPolicyState(), [
                    'id' => 'issuer', ...$this->publication(), 'revision' => 1, 'phase' => 'quiescing',
                ]);
            } elseif ($state->phase !== 'quiescing') {
                if ($state->phase === 'retiring') {
                    throw new LogicException('Resume OAuth retirement before another policy transition.');
                }
                $this->persist($state, ['phase' => 'quiescing', 'revision' => $this->nextRevision($state)]);
            }
        });
        $this->database->transaction(function (): void {
            $this->lockedState('quiescing');
            $this->drainClients();
        });
        // Browser decisions lock pending -> Client; release the Client drain before consuming pending rows.
        $this->database->transaction(function (): void {
            $state = $this->lockedState('quiescing');
            $this->consumePending();
            $this->persist($state, ['phase' => 'quiesced']);
        });
    }

    public function publishProfiles(): void
    {
        $this->assertOutermost();
        $this->database->transaction(function (): void {
            $state = $this->lockedState('quiesced');
            DB::table('mcp_oauth_limits')->where('id', 'clients')->lockForUpdate()->firstOrFail();
            $this->assertClientCount();
            $fingerprints = $this->profiles->fingerprints();
            $limit = $this->config->limit('max_registered_clients', 10000);
            $identities = McpClientIdentity::query()->whereNotNull('current_client_id')->orderBy('id')->limit($limit + 1)->lockForUpdate()->get();
            if ($identities->count() > $limit) {
                throw new LogicException('Managed MCP identity population exceeds the policy transition limit.');
            }
            foreach ($identities as $identity) {
                $client = McpOAuthClient::query()->whereKey($identity->current_client_id)->lockForUpdate()->first();
                $version = $client ? McpClientMetadataVersion::query()->find($client->id) : null;
                if (! $client || ! $version || $version->identity_id !== $identity->id
                    || $version->version !== $identity->version || $version->issuer !== $identity->issuer
                    || $version->protocol_client_id !== $identity->protocol_client_id
                    || $client->protocol_client_id !== $identity->protocol_client_id) {
                    throw new LogicException('Managed MCP identity is incomplete; publication cannot proceed.');
                }
                if ($version->issuer !== $this->config->issuer()
                    || ($fingerprints[$version->profile_id] ?? null) !== $version->profile_fingerprint) {
                    if (! $client->revoked) {
                        $this->persist($client, ['revoked' => true]);
                        $this->persist($identity, ['state' => 'metadata_changed', 'fresh_until' => null]);
                    }
                }
            }
            $this->persist($state, [...$this->publication(), 'revision' => $this->nextRevision($state)]);
        });
    }

    public function retireAuthority(int $batchSize = 100): int
    {
        $this->assertOutermost();
        if ($batchSize < 1 || $batchSize > 500) {
            throw new LogicException('OAuth retirement batch size must be between 1 and 500.');
        }
        $this->database->transaction(function (): void {
            $state = $this->lockedState('quiesced', 'retiring');
            if ($state->phase !== 'retiring') {
                $this->persist($state, ['phase' => 'retiring', 'revision' => $this->nextRevision($state)]);
            }
        });
        $retired = 0;
        foreach (McpConnection::query()->whereNull('revoked_at')->select('id')->lazyById($batchSize) as $connection) {
            $this->database->transaction(function () use ($connection): void {
                $state = McpOAuthPolicyState::query()->whereKey('issuer')->sharedLock()->firstOrFail();
                if ($state->phase !== 'retiring') {
                    throw new LogicException('OAuth retirement lost its persistent phase.');
                }
                $this->revocation->connection($connection->id, 'issuer_policy_changed');
                if (McpConnection::query()->whereKey($connection->id)->whereNull('revoked_at')->exists()) {
                    throw new LogicException('OAuth connection retirement did not persist.');
                }
            });
            $retired++;
        }
        $this->database->transaction(function (): void {
            $state = $this->lockedState('retiring');
            $this->consumePending();
            $this->persist($state, ['phase' => 'quiesced']);
        });

        return $retired;
    }

    public function activate(): void
    {
        $this->assertOutermost();
        $this->database->transaction(function (): void {
            $state = $this->lockedState('quiesced');
            if ($state->only(array_keys($this->publication())) !== $this->publication()) {
                throw new LogicException('Publish the exact configured OAuth policy and profiles before activation.');
            }
            $this->drainClients();
            $oldAuthority = DB::table('mcp_oauth_principals as principal')
                ->join('mcp_consents as consent', 'consent.id', '=', 'principal.consent_id')
                ->whereNull('principal.revoked_at')
                ->where(function ($query): void {
                    $query->where('consent.policy_version', '!=', McpPrincipalValidator::POLICY_VERSION)
                        ->orWhere('principal.issuer', '!=', $this->config->issuer())
                        ->orWhere('principal.resource_url', '!=', $this->config->resource());
                })->exists();
            if ($oldAuthority) {
                throw new LogicException('Retire previous OAuth authority before activating this issuer policy.');
            }
            $this->persist($state, ['phase' => 'active', 'revision' => $this->nextRevision($state)]);
        });
    }

    private function publication(): array
    {
        return [
            'issuer' => $this->config->issuer(),
            'resource' => $this->config->resource(),
            'policy_version' => McpPrincipalValidator::POLICY_VERSION,
            'profile_fingerprints' => $this->profiles->fingerprints(),
        ];
    }

    private function lockedState(string ...$phases): McpOAuthPolicyState
    {
        DB::table('mcp_oauth_limits')->where('id', 'clients')->lockForUpdate()->firstOrFail();
        $state = McpOAuthPolicyState::query()->whereKey('issuer')->lockForUpdate()->first();
        if (! $state || ! in_array($state->phase, $phases, true)) {
            throw new LogicException('OAuth policy transition requires its explicit quiesced lifecycle phase.');
        }

        return $state;
    }

    private function drainClients(): void
    {
        DB::table('mcp_oauth_limits')->where('id', 'clients')->lockForUpdate()->firstOrFail();
        $this->assertClientCount();
        McpOAuthClient::query()->orderBy('id')->lockForUpdate()->get(['id']);
    }

    private function assertClientCount(): void
    {
        if (McpOAuthClient::query()->count() > $this->config->limit('max_registered_clients', 10000)) {
            throw new LogicException('OAuth client population exceeds the bounded policy transition limit.');
        }
    }

    private function consumePending(): void
    {
        McpAuthorizationRequest::query()->whereNull('consumed_at')->where('expires_at', '>', now())
            ->update(['consumed_at' => now()]);
    }

    private function assertOutermost(): void
    {
        if (DB::transactionLevel() !== 0 || $this->roots->current() !== null) {
            throw new LogicException('OAuth policy transitions require the outermost database boundary.');
        }
    }

    private function persist(Model $model, array $attributes): void
    {
        if (! $model->forceFill($attributes)->save()) {
            throw new LogicException('OAuth policy transition did not persist.');
        }
    }

    private function nextRevision(McpOAuthPolicyState $state): int
    {
        if ($state->revision < 1 || $state->revision >= PHP_INT_MAX) {
            throw new LogicException('OAuth policy revision is invalid or exhausted.');
        }

        return $state->revision + 1;
    }
}
