<?php

namespace App\Service\Mcp\Transport;

use InvalidArgumentException;

final readonly class McpTransportPolicy
{
    /**
     * @param list<string> $allowedOrigins Exact serialized origins; no wildcards.
     * @param list<string> $modernVersions Preferred revision first.
     * @param list<string> $legacyVersions Preferred revision first.
     */
    public function __construct(
        public array $allowedOrigins = [],
        public array $modernVersions = ['2026-07-28'],
        public array $legacyVersions = ['2025-11-25', '2025-06-18'],
    ) {
        $this->validateVersions($modernVersions, ['2026-07-28']);
        $this->validateVersions($legacyVersions, ['2025-11-25', '2025-06-18']);

        if ($modernVersions === [] && $legacyVersions === []) {
            throw new InvalidArgumentException('MCP must have at least one qualified protocol revision.');
        }

        if (!array_is_list($allowedOrigins) || count(array_unique($allowedOrigins, SORT_REGULAR)) !== count($allowedOrigins)) {
            throw new InvalidArgumentException('MCP origins must be a unique list.');
        }

        foreach ($allowedOrigins as $origin) {
            if (!is_string($origin) || self::normalizeOrigin($origin) !== $origin) {
                throw new InvalidArgumentException('MCP origins must be canonical HTTP(S) origins without paths or wildcards.');
            }
        }
    }

    /** @return list<string> */
    public function supportedVersions(): array
    {
        return [...$this->modernVersions, ...$this->legacyVersions];
    }

    public function allowsOrigin(string $origin): bool
    {
        $normalized = self::normalizeOrigin($origin);

        return $normalized !== null && in_array($normalized, $this->allowedOrigins, true);
    }

    private function validateVersions(array $versions, array $qualified): void
    {
        if (!array_is_list($versions) || count(array_unique($versions, SORT_REGULAR)) !== count($versions)) {
            throw new InvalidArgumentException('MCP protocol revisions must be a unique list.');
        }

        foreach ($versions as $version) {
            if (!is_string($version) || !in_array($version, $qualified, true)) {
                throw new InvalidArgumentException('An unqualified MCP protocol revision cannot be enabled.');
            }
        }
    }

    private static function normalizeOrigin(string $origin): ?string
    {
        if (preg_match('~\Ahttps?://(?:[a-zA-Z0-9.-]+|\[[0-9a-fA-F:]+\])(?::[0-9]{1,5})?\z~D', $origin) !== 1) {
            return null;
        }

        $parts = parse_url($origin);
        if ($parts === false || !isset($parts['scheme'], $parts['host'])) {
            return null;
        }

        $host = strtolower($parts['host']);
        $port = $parts['port'] ?? null;

        if ($host === '' || str_contains($host, '..') || str_starts_with($host, '.') || str_ends_with($host, '.')) {
            return null;
        }

        $validHost = str_starts_with($host, '[')
            ? filter_var(trim($host, '[]'), FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)
            : filter_var($host, FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME);
        if ($validHost === false) {
            return null;
        }

        if ($port !== null && ($port < 1 || $port > 65535)) {
            return null;
        }

        $defaultPort = $parts['scheme'] === 'https' ? 443 : 80;

        return $parts['scheme'] . '://' . $host . ($port === null || $port === $defaultPort ? '' : ':' . $port);
    }
}
