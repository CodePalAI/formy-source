<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Mcp\Transport\McpCatalogCursor;
use Laravel\Mcp\Transport\JsonRpcResponse;
use LengthException;
use LogicException;

final class McpCatalogResponse extends JsonRpcResponse
{
    /** @param array{tools:list<array<string,mixed>>,nextCursor?:string} $result */
    public function __construct(
        int|string $id,
        array $result,
        private readonly int $offset,
        private readonly string $snapshot,
        private readonly McpCatalogCursor $cursors,
        private readonly McpRuntimeLimits $limits,
    ) {
        if (! isset($result['tools']) || ! is_array($result['tools']) || ! array_is_list($result['tools'])
            || $offset < 0 || ! preg_match('/\A[a-f0-9]{64}\z/', $snapshot)) {
            throw new LogicException('MCP catalogue responses require a validated page and snapshot.');
        }
        parent::__construct(JsonRpcResponse::result($id, $result)->content);
    }

    public function toJson(int $options = 0): string
    {
        // The SDK adds era-specific metadata before this serialization hook.
        $options |= JSON_THROW_ON_ERROR;
        $message = parent::toJson($options);
        if (strlen($message) <= $this->limits->maxResponseBytes) {
            return $message;
        }

        $original = $this->content;
        $tools = $original['result']['tools'];
        $lower = 1;
        $upper = count($tools) - 1;
        $selected = 0;
        $selectedMessage = null;
        while ($lower <= $upper) {
            $count = intdiv($lower + $upper, 2);
            $this->content['result']['tools'] = array_slice($tools, 0, $count);
            $this->content['result']['nextCursor'] = $this->cursors->encode($this->offset + $count, $this->snapshot);
            $message = parent::toJson($options);
            if (strlen($message) <= $this->limits->maxResponseBytes) {
                $selected = $count;
                $selectedMessage = $message;
                $lower = $count + 1;
            } else {
                $upper = $count - 1;
            }
        }

        if ($selectedMessage === null) {
            $this->content = $original;

            throw new LengthException('A complete MCP catalogue descriptor and envelope exceed the configured bound.');
        }
        $this->content['result']['tools'] = array_slice($tools, 0, $selected);
        $this->content['result']['nextCursor'] = $this->cursors->encode($this->offset + $selected, $this->snapshot);

        return $selectedMessage;
    }
}
