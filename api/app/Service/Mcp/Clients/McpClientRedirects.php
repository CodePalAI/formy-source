<?php

namespace App\Service\Mcp\Clients;

use App\Service\Mcp\Auth\McpOAuthException;

final class McpClientRedirects
{
    public static function assertSyntax(string $uri, bool $native): void
    {
        $parts = parse_url($uri);
        if ($uri === '' || strlen($uri) > 2048 || preg_match('/[^\x21-\x7e]|[\\\\%*]/', $uri)
            || ! is_array($parts) || array_intersect(array_keys($parts), ['user', 'pass', 'fragment', 'query'])
            || ($parts['port'] ?? 1) < 1 || array_intersect(explode('/', $parts['path'] ?? ''), ['.', '..'])) {
            throw new McpOAuthException('invalid_redirect_uri');
        }
        $host = $parts['host'] ?? '';
        $scheme = $parts['scheme'] ?? '';
        $loopback = $native && $scheme === 'http' && in_array($host, ['127.0.0.1', '[::1]', 'localhost'], true);
        if (! $loopback && ($scheme !== 'https' || ! McpClientMetadataUrl::publicHostName($host))) {
            throw new McpOAuthException('invalid_redirect_uri');
        }
        $authority = $scheme.'://'.$host;
        if (isset($parts['port'])) {
            $authority .= ':'.$parts['port'];
        }
        if ($authority.($parts['path'] ?? '') !== $uri) {
            throw new McpOAuthException('invalid_redirect_uri');
        }
    }

    /** @param list<string> $registered */
    public static function matches(array $registered, string $requested, bool $native, bool $localhostPorts = false): bool
    {
        self::assertSyntax($requested, true);
        if (! $native && parse_url($requested, PHP_URL_SCHEME) === 'http') {
            return false;
        }
        if (in_array($requested, $registered, true)) {
            return true;
        }
        $host = parse_url($requested, PHP_URL_HOST);
        if (! $native || parse_url($requested, PHP_URL_SCHEME) !== 'http'
            || (! in_array($host, ['127.0.0.1', '[::1]'], true) && ! ($localhostPorts && $host === 'localhost'))) {
            return false;
        }
        $withoutPort = static fn (string $uri): string => preg_replace(
            '~\A(http://(?:127\.0\.0\.1|\[::1\]|localhost))(?::[0-9]+)?(?=/|\z)~D',
            '$1',
            $uri
        );
        foreach ($registered as $candidate) {
            if ($withoutPort($candidate) === $withoutPort($requested)) {
                return true;
            }
        }

        return false;
    }
}
