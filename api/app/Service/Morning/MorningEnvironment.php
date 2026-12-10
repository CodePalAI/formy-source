<?php

namespace App\Service\Morning;

use App\Models\Morning\MorningConnection;

/**
 * Resolves the fixed provider hosts for a connection's environment.
 *
 * The hosts come from config and are never user-configurable: a
 * customer-supplied base URL would turn a server-side client that attaches
 * real credentials into an SSRF primitive. An unknown environment throws
 * rather than falling back, so a corrupted row cannot silently send
 * production credentials somewhere unexpected.
 */
class MorningEnvironment
{
    public function __construct(
        public readonly string $name,
        public readonly string $tokenUrl,
        public readonly string $baseUrl,
    ) {
    }

    public static function for(MorningConnection $connection): self
    {
        return self::named((string) $connection->environment);
    }

    public static function named(string $environment): self
    {
        $config = config('morning.environments.' . $environment);

        if (!is_array($config) || empty($config['token_url']) || empty($config['base_url'])) {
            throw MorningApiException::failedSafe(
                'unknown_environment',
                trans('messages.morning.unknown_environment'),
                context: ['environment' => $environment],
            );
        }

        return new self($environment, $config['token_url'], rtrim($config['base_url'], '/'));
    }

    public function url(string $path): string
    {
        return $this->baseUrl . '/' . ltrim($path, '/');
    }

    public function isProduction(): bool
    {
        return $this->name === MorningConnection::ENVIRONMENT_PRODUCTION;
    }
}
