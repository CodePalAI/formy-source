<?php

namespace App\Service\Mcp\Auth;

use App\Models\Mcp\McpAuthorizationRequest;
use App\Models\User;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Mcp\Clients\McpClientBinding;
use App\Service\Mcp\Clients\McpClientIdentifiers;
use App\Service\Mcp\Clients\McpClientPreflight;
use App\Service\Mcp\Contracts\Grant;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Laravel\Passport\Bridge\Scope;
use Laravel\Passport\Bridge\User as OAuthUser;
use League\OAuth2\Server\Exception\OAuthServerException;
use League\OAuth2\Server\RequestTypes\AuthorizationRequestInterface;
use Nyholm\Psr7\Response;
use Nyholm\Psr7\ServerRequest;
use Psr\Http\Message\ServerRequestInterface;

final class McpAuthorizationService
{
    private const AUTHORIZE_PARAMETERS = [
        'client_id', 'response_type', 'redirect_uri', 'scope', 'state', 'code_challenge', 'code_challenge_method', 'resource',
    ];

    public function __construct(
        private McpOAuthServer $server,
        private McpOAuthConfig $config,
        private McpClientRepository $clients,
        private McpClientRegistration $registration,
        private McpConsentService $consents,
        private UserAuthorizationLock $actors,
        private McpClientPreflight $preflight,
        private McpClientIdentifiers $identifiers,
        private McpOAuthPolicy $policy,
    ) {
    }

    public function begin(ServerRequestInterface $request): string
    {
        $params = $this->parameters($request);
        $policyRevision = $this->policy->assertActive();
        $binding = $this->preflight->resolve($params['client_id']);
        $request = $this->withDefaults($request, $params, $binding);
        $params = $request->getQueryParams();
        $this->validate($request, $binding);
        $handoff = Str::random(64);
        $pending = DB::transaction(function () use ($params, $handoff, $binding, $policyRevision) {
            DB::table('mcp_oauth_limits')->where('id', 'authorization_requests')->lockForUpdate()->firstOrFail();
            if ($this->clients->lockActive($binding->clientId) === null) {
                throw new McpOAuthException('invalid_client', 401);
            }
            $this->identifiers->assertBinding($binding);
            if ($this->policy->assertActive() !== $policyRevision) {
                throw new McpOAuthException('temporarily_unavailable', 503);
            }
            if (McpAuthorizationRequest::query()->whereNull('consumed_at')->where('expires_at', '>', now())->count()
                >= $this->config->limit('max_pending_requests', 10000)) {
                throw new McpOAuthException('request_limit_exceeded', 429);
            }

            return McpAuthorizationRequest::query()->create([
                'client_id' => $binding->clientId,
                'parameters' => [
                    'request' => $params,
                    'issuer' => $this->config->issuer(),
                    'policy_version' => McpPrincipalValidator::POLICY_VERSION,
                    'policy_revision' => $policyRevision,
                    'client_binding' => $binding->value(),
                ],
                'handoff_hash' => hash('sha256', $handoff),
                'expires_at' => now()->addSeconds($this->config->seconds('authorization_request_seconds')),
            ]);
        });

        return $this->config->consentUrl().'?request_id='.$pending->id.'#handoff='.$handoff;
    }

    public function bind(User $actor, string $id, string $handoff, string $browserTokenHash): array
    {
        return DB::transaction(function () use ($actor, $id, $handoff, $browserTokenHash) {
            $actor = $this->actors->acquire($actor->id);
            $pending = McpAuthorizationRequest::query()->whereKey($id)->lockForUpdate()->firstOrFail();
            if ($actor->is_blocked || $this->clients->lockActive($pending->client_id) === null) {
                throw new McpOAuthException('access_denied', 403);
            }
            if (! hash_equals($pending->handoff_hash, hash('sha256', $handoff))) {
                throw new McpOAuthException('not_found', 404);
            }
            $this->assertPending($pending);
            if ($pending->user_id !== null) {
                throw new McpOAuthException('consent_conflict', 409);
            }
            $binding = $this->storedBinding($pending);
            $authorization = $this->validate($this->storedRequest($pending), $binding);
            $decision = Str::random(64);
            $pending->forceFill([
                'user_id' => $actor->id,
                'browser_token_hash' => $browserTokenHash,
                'decision_hash' => hash('sha256', $decision),
            ])->save();

            return [
                'request_id' => $pending->id,
                'decision_token' => $decision,
                'expires_at' => $pending->expires_at->toIso8601String(),
                'actor' => ['id' => $actor->id, 'name' => $actor->name],
                'client' => $this->clientSummary($pending->client_id),
                'resource' => $this->config->resource(),
                'issuer' => $this->config->issuer(),
                'redirect_uri' => $authorization->getRedirectUri(),
                'requested_scopes' => array_map(fn ($scope) => $scope->getIdentifier(), $authorization->getScopes()),
                'requested_grants' => array_values(array_filter(array_map(
                    fn ($scope) => ($grant = Grant::tryFrom($scope->getIdentifier())) ? [
                        'value' => $grant->value,
                        'category' => $grant->category(),
                        'default_granted' => $grant->defaultGranted(),
                    ] : null,
                    $authorization->getScopes()
                ))),
                'default_authority' => ['account_grants' => [], 'workspaces' => []],
                'consent_is_operation_approval' => false,
            ];
        });
    }

    public function decide(User $actor, string $id, string $browserTokenHash, array $decision): array
    {
        return DB::transaction(function () use ($actor, $id, $browserTokenHash, $decision) {
            $actor = $this->actors->acquire($actor->id);
            $pending = McpAuthorizationRequest::query()->whereKey($id)->lockForUpdate()->firstOrFail();
            if ($actor->is_blocked || $this->clients->lockActive($pending->client_id) === null) {
                throw new McpOAuthException('access_denied', 403);
            }
            $this->assertPending($pending);
            if ($pending->user_id !== $actor->id || $pending->browser_token_hash !== $browserTokenHash
                || ! is_string($pending->decision_hash)
                || ! hash_equals($pending->decision_hash, hash('sha256', $decision['decision_token']))) {
                throw new McpOAuthException('consent_conflict', 409);
            }
            $binding = $this->storedBinding($pending);
            $authorization = $this->validate($this->storedRequest($pending), $binding);
            $approved = $decision['decision'] === 'approve';
            $connectionId = null;
            if ($approved) {
                $scopes = array_map(fn ($scope) => $scope->getIdentifier(), $authorization->getScopes());
                $grants = McpGrantSet::select($actor, $decision['authority'], $scopes);
                $principal = $this->consents->issue(
                    $actor,
                    $pending->client_id,
                    $grants,
                    $decision['connection_id'] ?? null,
                    $decision['consent_version'] ?? null
                );
                $connectionId = $principal->connection_id;
                $authorization->setUser(new OAuthUser($principal->id));
                $authorization->setScopes(array_map(fn (string $scope) => new Scope($scope), $grants->scopes()));
            } else {
                $authorization->setUser(new OAuthUser((string) $actor->id));
            }
            $authorization->setAuthorizationApproved($approved);
            try {
                $issuance = new McpIssuance($binding->clientId, $this->config->resource(), $binding);
                $response = $this->server->authorization($issuance)->completeAuthorizationRequest($authorization, new Response());
            } catch (OAuthServerException $exception) {
                if ($approved || $exception->getErrorType() !== 'access_denied') {
                    throw $exception;
                }
                $redirect = $authorization->getRedirectUri();
                if (! is_string($redirect) || $redirect === '') {
                    throw new McpOAuthException('server_error', 503);
                }
                // Preserve the validated callback prefix without vendor error parameters.
                $response = new Response(302, ['Location' => $redirect
                    .(str_contains($redirect, '?') ? '&' : '?')
                    .http_build_query([
                        'error' => 'access_denied',
                        'error_description' => 'The authorization request was denied.',
                        'state' => $authorization->getState(),
                    ], '', '&', PHP_QUERY_RFC3986),
                ]);
            }
            $pending->forceFill(['consumed_at' => now()])->save();
            $redirect = $response->getHeaderLine('Location');
            if ($redirect === '') {
                throw new McpOAuthException('server_error', 503);
            }

            return [
                'redirect_url' => $redirect.(str_contains($redirect, '?') ? '&' : '?').'iss='.rawurlencode($this->config->issuer()),
                'connection_id' => $connectionId,
            ];
        });
    }

    public function clientSummary(string $id): array
    {
        $client = $this->clients->findActive($id);
        if (! $client) {
            throw new McpOAuthException('invalid_client', 401);
        }

        return [
            'id' => $client->id,
            'name' => $client->name,
            'token_endpoint_auth_method' => $client->token_endpoint_auth_method,
            'application_type' => $client->application_type,
            ...$this->identifiers->provenance($client),
        ];
    }

    /**
     * RFC 6749 section 3.1: the authorization server MUST ignore unrecognized request parameters.
     * Clients add their own (prompt, nonce, ui_locales, ...); they are dropped before validation
     * so they are neither stored with the pending request nor forwarded to the OAuth server.
     */
    private function parameters(ServerRequestInterface $request): array
    {
        $params = array_intersect_key($request->getQueryParams(), array_flip(self::AUTHORIZE_PARAMETERS));
        $validator = Validator::make(['oauth' => $params], [
            'oauth' => 'required|array:'.implode(',', self::AUTHORIZE_PARAMETERS),
            'oauth.client_id' => 'required|string|max:2048',
            'oauth.response_type' => 'required|in:code',
            'oauth.redirect_uri' => 'required|string|max:2048',
            'oauth.scope' => 'sometimes|string|max:4096',
            'oauth.state' => ['required', 'string', 'max:512', 'regex:/^[\x21-\x7e]+$/D'],
            'oauth.code_challenge' => 'required|string|size:43',
            'oauth.code_challenge_method' => 'required|in:S256',
            'oauth.resource' => 'sometimes|string|max:2048',
        ]);
        if ($validator->fails()) {
            throw new McpOAuthException('invalid_request');
        }
        if (array_key_exists('resource', $params)) {
            $this->config->assertResource($params['resource']);
        }

        return $params;
    }

    /**
     * Claude.ai has been observed authorizing without scope or resource. RFC 6749 section 3.3
     * allows a predefined default scope, and this server protects exactly one resource, so both
     * are filled in before validation and stored explicitly for consent and code issuance.
     */
    private function withDefaults(ServerRequestInterface $request, array $params, McpClientBinding $binding): ServerRequestInterface
    {
        $params['resource'] ??= $this->config->resource();
        if (($params['scope'] ?? '') === '') {
            $params['scope'] = implode(' ', $this->identifiers->assertBinding($binding)->scopes);
        }

        return $request->withQueryParams($params);
    }

    private function validate(ServerRequestInterface $request, McpClientBinding $binding): AuthorizationRequestInterface
    {
        $params = $this->parameters($request);
        $client = $this->identifiers->assertBinding($binding);
        if ($params['client_id'] !== $binding->protocolId || ! $this->clients->findActive($binding->clientId)) {
            throw new McpOAuthException('invalid_client', 401);
        }
        if (! $this->identifiers->allowsNativeLocalhost($client, $params['redirect_uri'])) {
            $this->registration->validateRedirect($params['redirect_uri'], $client->application_type, $client->token_endpoint_auth_method);
        }
        $scopes = explode(' ', $params['scope'] ?? '');
        if (! in_array('mcp:use', $scopes, true) || array_diff($scopes, $client->scopes)
            || count(array_unique($scopes)) !== count($scopes)) {
            throw new McpOAuthException('invalid_scope');
        }

        return $this->server->authorization(new McpIssuance($binding->clientId, $this->config->resource(), $binding))
            ->validateAuthorizationRequest($request);
    }

    private function storedBinding(McpAuthorizationRequest $pending): McpClientBinding
    {
        $stored = $pending->parameters;
        if (($stored['issuer'] ?? null) !== $this->config->issuer()
            || ($stored['policy_version'] ?? null) !== McpPrincipalValidator::POLICY_VERSION
            || ($stored['policy_revision'] ?? null) !== $this->policy->assertActive()) {
            throw new McpOAuthException('consent_conflict', 409);
        }
        $binding = McpClientBinding::fromValue($stored['client_binding'] ?? null);
        if ($binding->clientId !== $pending->client_id || ($stored['request']['client_id'] ?? null) !== $binding->protocolId) {
            throw new McpOAuthException('consent_conflict', 409);
        }

        return $binding;
    }

    private function storedRequest(McpAuthorizationRequest $pending): ServerRequestInterface
    {
        return (new ServerRequest('GET', $this->config->endpoint('authorize')))->withQueryParams($pending->parameters['request']);
    }

    private function assertPending(McpAuthorizationRequest $pending): void
    {
        if ($pending->consumed_at !== null || $pending->expires_at->lte(now())) {
            throw new McpOAuthException('consent_conflict', 409);
        }
    }
}
