<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\CursorBinding;
use App\Service\Mcp\Schemas\CursorCodec;
use App\Service\Mcp\Schemas\CursorPosition;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use stdClass;

final readonly class McpReadPager
{
    public function __construct(
        private OperationSchemaRegistry $schemas,
        private McpRuntimeLimits $limits,
        private ?CursorCodec $codec,
    ) {
    }

    public function ready(): bool
    {
        return $this->codec !== null;
    }

    public function binding(McpReadOperation $operation, McpCredentialContext $credential, stdClass $arguments, ?int $revision = null): CursorBinding
    {
        $query = clone $arguments;
        unset($query->cursor);
        $query->order = 'id_ascending_v1';
        if ($revision !== null) {
            $query->definition_revision = $revision;
        }

        return new CursorBinding(
            $operation->value,
            $this->schemas->operationVersion($operation->value),
            $credential->authorityFingerprint(),
            $query,
        );
    }

    public function after(stdClass $arguments, CursorBinding $binding): int
    {
        if ($this->codec === null) {
            throw McpRuntimeFailure::unavailable();
        }

        if ($arguments->cursor === null) {
            return 0;
        }
        $position = $this->codec->decode($arguments->cursor, $binding);
        if ($position->keys !== []) {
            throw new ContractViolation(ErrorCode::InvalidCursor);
        }

        return $position->rowId;
    }

    public function next(CursorBinding $binding, int $lastId, bool $hasMore): ?string
    {
        if ($this->codec === null) {
            throw McpRuntimeFailure::unavailable();
        }

        return $hasMore ? $this->codec->encode($binding, new CursorPosition($lastId, []), $this->limits->cursorTtlSeconds) : null;
    }
}
