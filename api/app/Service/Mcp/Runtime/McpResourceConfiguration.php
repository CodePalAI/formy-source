<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Forms\Submissions\SubmissionReadBudget;
use App\Service\Mcp\Schemas\CursorCodec;
use App\Service\Mcp\Transport\McpTransportLimits;
use App\Service\Mcp\Transport\McpTransportPolicy;
use Illuminate\Contracts\Config\Repository;
use InvalidArgumentException;
use JsonException;

final readonly class McpResourceConfiguration
{
    public function __construct(private Repository $config)
    {
    }

    public function policy(): McpTransportPolicy
    {
        $origins = $this->config->get('mcp.formy.transport.allowed_origins');
        if (is_string($origins)) {
            try {
                $origins = json_decode($origins, false, 4, JSON_THROW_ON_ERROR);
            } catch (JsonException) {
                throw new InvalidArgumentException('MCP allowed origins must be a JSON list.');
            }
        }
        if (! is_array($origins) || ! array_is_list($origins) || count($origins) > 64) {
            throw new InvalidArgumentException('MCP allowed origins must be a bounded list.');
        }
        $modern = $this->config->get('mcp.formy.protocol.request_versions');
        $legacy = $this->config->get('mcp.formy.protocol.initialize_versions');
        if (! is_array($modern) || ! is_array($legacy)) {
            throw new InvalidArgumentException('MCP protocol revisions must be explicit lists.');
        }

        return new McpTransportPolicy($origins, $modern, $legacy);
    }

    public function transportLimits(): McpTransportLimits
    {
        return new McpTransportLimits(
            maxBodyBytes: $this->integer('transport.limits.max_body_bytes', 1, 262144),
            maxJsonDepth: $this->integer('transport.limits.max_json_depth', 2, 128),
            maxIdBytes: $this->integer('transport.limits.max_id_bytes', 1, 128),
            maxMethodBytes: $this->integer('transport.limits.max_method_bytes', 1, 128),
            maxNameBytes: $this->integer('transport.limits.max_name_bytes', 1, 2048),
            maxHeaderBytes: $this->integer('transport.limits.max_header_bytes', 1, 4096),
            maxCursorBytes: $this->integer('transport.limits.max_cursor_bytes', 1, 256),
            defaultPageSize: $this->integer('transport.limits.default_page_size', 1, 50),
            maxPageSize: $this->integer('transport.limits.max_page_size', 1, 50),
            maxCatalogItems: $this->integer('transport.limits.max_catalog_items', 1, 1000),
        );
    }

    public function runtimeLimits(): McpRuntimeLimits
    {
        return new McpRuntimeLimits(
            maxResponseBytes: $this->integer('runtime.max_response_bytes', 1024, 262144),
            cursorTtlSeconds: $this->integer('runtime.cursor_ttl_seconds', 1, 900),
            maxSourceBytes: $this->integer('runtime.max_source_bytes', 1024, 262144),
        );
    }

    public function cursorCodec(): CursorCodec
    {
        $configured = $this->config->get('mcp.formy.runtime.cursor_key');
        if (! is_string($configured) || strlen($configured) !== 51 || ! str_starts_with($configured, 'base64:')) {
            throw new InvalidArgumentException('MCP requires a dedicated base64-encoded 32-byte cursor key.');
        }
        $encoded = substr($configured, 7);
        $key = base64_decode($encoded, true);
        if ($key === false || strlen($key) !== 32 || base64_encode($key) !== $encoded) {
            throw new InvalidArgumentException('MCP cursor key encoding is invalid.');
        }

        return new CursorCodec($key, static fn (): int => now()->timestamp);
    }

    public function submissionBudget(): SubmissionReadBudget
    {
        return new SubmissionReadBudget(
            candidateRows: $this->integer('submissions.candidate_rows', 1, 10000),
            sourceBytes: $this->integer('submissions.source_bytes', 1, 16777216),
            statementMilliseconds: $this->integer('submissions.statement_milliseconds', 1, 5000),
            groups: $this->integer('submissions.groups', 1, 1000),
        );
    }

    public function requestsPerMinute(string $scope): int
    {
        if (! in_array($scope, ['ip', 'user', 'connection'], true)) {
            throw new InvalidArgumentException('MCP request-rate scope is invalid.');
        }

        return $this->integer('runtime.requests_per_'.$scope.'_per_minute', 1, 1000);
    }

    private function integer(string $key, int $minimum, int $maximum): int
    {
        $value = $this->config->get('mcp.formy.'.$key);
        if (! is_int($value) || $value < $minimum || $value > $maximum) {
            throw new InvalidArgumentException('MCP resource configuration has an invalid limit.');
        }

        return $value;
    }
}
