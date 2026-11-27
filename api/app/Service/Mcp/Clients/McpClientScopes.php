<?php

namespace App\Service\Mcp\Clients;

use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Contracts\Grant;

final class McpClientScopes
{
    public static function known(): array
    {
        return ['mcp:use', ...array_column(Grant::cases(), 'value')];
    }

    public static function ceiling(mixed $ceiling): array
    {
        $known = self::known();
        if (! is_array($ceiling) || ! array_is_list($ceiling) || count($ceiling) > count($known)
            || array_filter($ceiling, 'is_string') !== $ceiling || ! in_array('mcp:use', $ceiling, true)
            || count(array_unique($ceiling, SORT_STRING)) !== count($ceiling) || array_diff($ceiling, $known) !== []) {
            throw new McpOAuthException('server_error', 503);
        }

        return $ceiling;
    }

    public static function registration(array $metadata, mixed $ceiling): array
    {
        $ceiling = self::ceiling($ceiling);
        if (! array_key_exists('scope', $metadata)) {
            return $ceiling;
        }
        if (! is_string($metadata['scope']) || strlen($metadata['scope']) > 4096) {
            throw new McpOAuthException('invalid_client_metadata');
        }
        $scopes = explode(' ', $metadata['scope']);
        if (! in_array('mcp:use', $scopes, true) || count(array_unique($scopes, SORT_STRING)) !== count($scopes)
            || array_diff($scopes, $ceiling) !== []) {
            throw new McpOAuthException('invalid_client_metadata');
        }

        return $scopes;
    }
}
