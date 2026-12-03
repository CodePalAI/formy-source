<?php

namespace App\Service\Mcp\Clients;

use App\Service\Mcp\Auth\McpOAuthException;

final readonly class McpClientMetadataUrl
{
    private function __construct(
        public string $value,
        public string $host,
        public int $port,
        public string $path,
    ) {
    }

    public static function from(string $value): self
    {
        if ($value === '' || strlen($value) > 2048 || preg_match('/[^\x21-\x7e]|[\\\\%]/', $value)
            || preg_match('~\Ahttps://[a-z0-9.-]+(?::[1-9][0-9]{0,4})?/~iD', $value) !== 1) {
            throw new McpOAuthException('invalid_client_metadata');
        }
        $parts = parse_url($value);
        if (! is_array($parts) || strtolower($parts['scheme'] ?? '') !== 'https'
            || array_key_exists('user', $parts)
            || array_key_exists('pass', $parts) || array_key_exists('query', $parts)
            || array_key_exists('fragment', $parts) || ($parts['path'] ?? '') === '') {
            throw new McpOAuthException('invalid_client_metadata');
        }
        $host = strtolower($parts['host'] ?? '');
        $port = $parts['port'] ?? 443;
        $path = $parts['path'];
        if (! self::publicHostName($host) || $port < 1 || $port > 65535
            || array_intersect(explode('/', $path), ['.', '..'])) {
            throw new McpOAuthException('invalid_client_metadata');
        }

        return new self($value, $host, $port, $path);
    }

    public function origin(): string
    {
        return 'https://'.$this->host.($this->port === 443 ? '' : ':'.$this->port);
    }

    public static function publicHostName(string $host): bool
    {
        if (strlen($host) > 253 || filter_var($host, FILTER_VALIDATE_IP)
            || preg_match('/\A[a-z0-9-]+(?:\.[a-z0-9-]+)+\z/D', $host) !== 1) {
            return false;
        }
        $labels = explode('.', $host);
        foreach ($labels as $label) {
            if (strlen($label) > 63 || $label[0] === '-' || str_ends_with($label, '-')) {
                return false;
            }
        }
        $suffix = end($labels);

        return preg_match('/[a-z]/', $suffix) === 1
            && ! in_array($suffix, [
                'localhost', 'local', 'internal', 'home', 'lan', 'corp',
                'onion', 'invalid', 'test', 'example', 'alt', 'arpa',
            ], true);
    }
}
