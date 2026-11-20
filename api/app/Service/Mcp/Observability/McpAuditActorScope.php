<?php

namespace App\Service\Mcp\Observability;

use App\Models\AdminAuditLog;
use Closure;
use Illuminate\Container\Container;
use LogicException;
use SensitiveParameter;

/** Audit identity only. Never authentication, authorization or a propagated queue context. */
final class McpAuditActorScope
{
    private ?array $current = null;

    public function run(#[SensitiveParameter] array $actor, string $kind, Closure $work): mixed
    {
        $container = Container::getInstance();
        if (! $container->bound(self::class) || $container->make(self::class) !== $this) {
            throw new LogicException('MCP audit identity requires its registered scoped instance.');
        }
        if (array_keys($actor) !== ['actor_id', 'actor_type', 'actor_role', 'actor_name', 'actor_email']
            || ! is_int($actor['actor_id']) || $actor['actor_id'] < 1
            || ! in_array($actor['actor_type'], [AdminAuditLog::ACTOR_USER, AdminAuditLog::ACTOR_ADMIN, AdminAuditLog::ACTOR_MODERATOR], true)
            || ! in_array($actor['actor_role'], [null, AdminAuditLog::ROLE_ADMIN, AdminAuditLog::ROLE_MODERATOR], true)
            || ! is_string($actor['actor_name']) || strlen($actor['actor_name']) > 480
            || ! is_string($actor['actor_email']) || strlen($actor['actor_email']) > 764
            || ! in_array($kind, ['live', 'durable'], true)
            || strlen(json_encode(['actor' => $actor, 'kind' => $kind], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)) > 2048) {
            throw new LogicException('MCP audit identity must be a bounded canonical actor snapshot.');
        }
        $previous = $this->current;
        $this->current = ['actor' => $actor, 'kind' => $kind];

        try {
            return $work();
        } finally {
            $this->current = $previous;
        }
    }

    public static function current(): ?array
    {
        $container = Container::getInstance();
        if (! $container->bound(self::class) || ! $container->resolved(self::class)) {
            return null;
        }

        return $container->make(self::class)->current;
    }
}
