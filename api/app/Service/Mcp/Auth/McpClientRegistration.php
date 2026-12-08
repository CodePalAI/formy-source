<?php

namespace App\Service\Mcp\Auth;

use App\Models\Mcp\McpOAuthClient;
use App\Service\Mcp\Clients\McpClientProfiles;
use App\Service\Mcp\Clients\McpClientRegistrationMode;
use App\Service\Mcp\Clients\McpClientScopes;
use App\Service\Mcp\Clients\McpProfileClientRegistration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use League\OAuth2\Server\RedirectUriValidators\RedirectUriValidator;

final class McpClientRegistration
{
    public function __construct(
        private McpClientRepository $clients,
        private McpOAuthConfig $config,
    ) {
    }

    /** Pre-registration is application-owned; DCR additionally requires an enabled profile. */
    public function register(array $metadata, bool $dynamic = false, ?string $profileId = null): array
    {
        if ($dynamic && app()->bound(McpClientProfiles::class)) {
            return app(McpProfileClientRegistration::class)->register((object) $metadata, McpClientRegistrationMode::Dynamic);
        }
        $validator = Validator::make(['metadata' => $metadata], [
            'metadata' => 'required|array:client_name,redirect_uris,token_endpoint_auth_method,grant_types,response_types,application_type,scope',
            'metadata.client_name' => ['required', 'string', 'max:160', 'regex:/^[^\x00-\x1f\x7f<>]+$/u'],
            'metadata.redirect_uris' => 'required|array|min:1|max:5',
            'metadata.redirect_uris.*' => 'required|string|max:2048|distinct:strict',
            'metadata.token_endpoint_auth_method' => 'required|in:none,client_secret_basic,client_secret_post',
            'metadata.application_type' => 'required|in:web,native',
            'metadata.grant_types' => 'required|array|size:2',
            'metadata.grant_types.*' => 'required|in:authorization_code,refresh_token|distinct:strict',
            'metadata.response_types' => 'required|array|size:1',
            'metadata.response_types.0' => 'required|in:code',
            'metadata.scope' => 'sometimes|required|string|max:4096',
        ]);
        if ($validator->fails()) {
            throw new McpOAuthException('invalid_client_metadata');
        }

        foreach ($metadata['redirect_uris'] as $redirect) {
            $this->validateRedirect($redirect, $metadata['application_type'], $metadata['token_endpoint_auth_method']);
        }

        $profiles = config('mcp.formy.oauth.registration_profiles', []);
        $matches = [];
        foreach ($profiles as $id => $profile) {
            if (($profileId !== null && $id !== $profileId)
                || ($dynamic && empty($profile['dynamic']))
                || ($profile['application_type'] ?? null) !== $metadata['application_type']
                || ($profile['token_endpoint_auth_method'] ?? null) !== $metadata['token_endpoint_auth_method']) {
                continue;
            }
            $redirectValidator = new RedirectUriValidator($profile['redirect_uris'] ?? []);
            if (collect($metadata['redirect_uris'])->every($redirectValidator->validateRedirectUri(...))) {
                $matches[$id] = $profile;
            }
        }
        if (count($matches) !== 1) {
            throw new McpOAuthException('invalid_redirect_uri');
        }
        $profileId = array_key_first($matches);
        $profile = $matches[$profileId];
        $profileLimit = $profile['max_clients'] ?? 20;
        if (! is_string($profileId) || preg_match('/^[a-zA-Z0-9_-]{1,80}$/', $profileId) !== 1
            || ! is_int($profileLimit) || $profileLimit < 1 || $profileLimit > 1000) {
            throw new McpOAuthException('server_error', 503);
        }
        $scopes = McpClientScopes::registration(
            $metadata,
            array_key_exists('scope_ceiling', $profile) ? $profile['scope_ceiling'] : McpClientScopes::known(),
        );

        return DB::transaction(function () use ($metadata, $profileId, $profileLimit, $scopes) {
            DB::table('mcp_oauth_limits')->where('id', 'clients')->lockForUpdate()->firstOrFail();
            if (McpOAuthClient::query()->count() >= $this->config->limit('max_registered_clients', 10000)
                || McpOAuthClient::query()->where('registration_profile', $profileId)->count() >= $profileLimit) {
                throw new McpOAuthException('registration_limit_exceeded', 429);
            }
            $client = $this->clients->register($metadata, $profileId, $scopes);

            return [
                'client_id' => $client->id,
                'client_id_issued_at' => $client->created_at->timestamp,
                ...$metadata,
                'scope' => implode(' ', $client->scopes),
                ...($client->confidential() ? [
                    'client_secret' => $client->plainSecret,
                    'client_secret_expires_at' => $client->secret_expires_at->timestamp,
                ] : []),
            ];
        });
    }

    public function validateRedirect(string $uri, string $applicationType, string $method): void
    {
        $parts = parse_url($uri);
        if (! is_array($parts) || empty($parts['scheme']) || isset($parts['user']) || isset($parts['pass'])
            || isset($parts['fragment']) || preg_match('/[\x00-\x20\x7f\\\\*]/', $uri)) {
            throw new McpOAuthException('invalid_redirect_uri');
        }
        $host = $parts['host'] ?? '';
        $scheme = $parts['scheme'];
        $native = $applicationType === 'native' && $method === 'none';
        $loopback = $native && $scheme === 'http' && in_array($host, ['127.0.0.1', '[::1]'], true);
        $custom = $native && ! in_array($scheme, ['http', 'https'], true)
            && preg_match('/^[a-z][a-z0-9+.-]+$/', $scheme) === 1
            && str_contains($scheme, '.');
        if (! $loopback && ! $custom && ($scheme !== 'https' || $host === ''
            || filter_var($host, FILTER_VALIDATE_IP) || in_array(strtolower($host), ['localhost', '[::1]'], true))) {
            throw new McpOAuthException('invalid_redirect_uri');
        }
        parse_str($parts['query'] ?? '', $query);
        if (array_intersect(array_keys($query), ['code', 'state', 'error', 'iss'])) {
            throw new McpOAuthException('invalid_redirect_uri');
        }
    }
}
