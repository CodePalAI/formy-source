<?php

namespace App\Service\Mcp\Auth;

use League\OAuth2\Server\CryptKey;

final class McpOAuthConfig
{
    public function issuer(): string
    {
        $issuer = $this->url(config('mcp.authorization_server'));
        if (parse_url($issuer, PHP_URL_PATH)) {
            throw new McpOAuthException('server_error', 503);
        }

        return $issuer;
    }

    public function resource(): string
    {
        return $this->url(config('mcp.formy.resource_url'));
    }

    public function consentUrl(): string
    {
        return $this->url(config('mcp.formy.oauth.consent_url'));
    }

    public function browserOrigin(): string
    {
        return $this->origin($this->consentUrl());
    }

    public function endpoint(string $path): string
    {
        return $this->issuer().'/mcp/oauth/'.$path;
    }

    public function metadataUrl(string $kind): string
    {
        $url = $kind === 'resource' ? $this->resource() : $this->issuer();
        $name = $kind === 'resource' ? 'oauth-protected-resource' : 'oauth-authorization-server';

        return $this->origin($url).'/.well-known/'.$name.(parse_url($url, PHP_URL_PATH) ?: '');
    }

    public function assertResource(mixed $resource): void
    {
        if (! is_string($resource) || ! hash_equals($this->resource(), $resource)) {
            throw new McpOAuthException('invalid_target');
        }
    }

    public function seconds(string $name): int
    {
        $value = config('mcp.formy.oauth.'.$name);
        $maximum = match ($name) {
            'access_token_seconds', 'authorization_request_seconds' => 900,
            'authorization_code_seconds' => 120,
            'refresh_idle_seconds' => 14 * 86400,
            'refresh_absolute_seconds' => 90 * 86400,
            'consent_seconds' => 180 * 86400,
            'client_secret_seconds' => 730 * 86400,
            default => 0,
        };

        if (! is_int($value) || $value < 1 || $value > $maximum) {
            throw new McpOAuthException('server_error', 503);
        }

        return $value;
    }

    public function limit(string $name, int $maximum): int
    {
        $value = config('mcp.formy.oauth.'.$name);
        if (! is_int($value) || $value < 1 || $value > $maximum) {
            throw new McpOAuthException('server_error', 503);
        }

        return $value;
    }

    public function encryptionKey(): string
    {
        $key = config('mcp.formy.oauth.encryption_key');
        if (! is_string($key) || strlen($key) < 32) {
            throw new McpOAuthException('server_error', 503);
        }

        return $key;
    }

    public function key(string $kind): CryptKey
    {
        $key = config('mcp.formy.oauth.'.$kind.'_key');
        if (! is_string($key) || $key === '') {
            throw new McpOAuthException('server_error', 503);
        }

        return new CryptKey(str_replace('\\n', "\n", $key));
    }

    private function url(mixed $value): string
    {
        $parts = is_string($value) ? parse_url($value) : false;
        if (! is_array($parts) || ($parts['scheme'] ?? null) !== 'https'
            || empty($parts['host']) || isset($parts['user']) || isset($parts['pass'])
            || isset($parts['fragment']) || isset($parts['query'])
            || preg_match('/[\x00-\x20\x7f\\\\]/', $value)
            || str_ends_with($value, '/')) {
            throw new McpOAuthException('server_error', 503);
        }

        return $value;
    }

    private function origin(string $url): string
    {
        $parts = parse_url($url);

        return $parts['scheme'].'://'.$parts['host'].(isset($parts['port']) ? ':'.$parts['port'] : '');
    }
}
