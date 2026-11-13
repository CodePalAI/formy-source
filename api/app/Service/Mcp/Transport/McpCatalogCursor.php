<?php

namespace App\Service\Mcp\Transport;

use JsonException;
use stdClass;

final readonly class McpCatalogCursor
{
    public function __construct(private McpTransportLimits $limits)
    {
    }

    public function decode(mixed $cursor, int|string|null $id = null): int
    {
        return $this->payload($cursor, $id)->offset;
    }

    public function snapshot(mixed $cursor, int|string|null $id = null): ?string
    {
        return $this->payload($cursor, $id)->snapshot ?? null;
    }

    private function payload(mixed $cursor, int|string|null $id): stdClass
    {
        if (!is_string($cursor) || $cursor === '' || strlen($cursor) > $this->limits->maxCursorBytes) {
            throw new McpProtocolException('Invalid catalogue cursor.', -32602, requestId: $id);
        }

        $json = base64_decode($cursor, true);
        if ($json === false || base64_encode($json) !== $cursor) {
            throw new McpProtocolException('Invalid catalogue cursor.', -32602, requestId: $id);
        }

        try {
            $value = json_decode($json, false, 3, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            throw new McpProtocolException('Invalid catalogue cursor.', -32602, requestId: $id);
        }

        if (
            !$value instanceof stdClass
            || !in_array(array_keys(get_object_vars($value)), [['offset'], ['offset', 'snapshot']], true)
            || !is_int($value->offset)
            || $value->offset < 1
            || $value->offset >= $this->limits->maxCatalogItems
            || (property_exists($value, 'snapshot') && (!is_string($value->snapshot) || !preg_match('/^[a-f0-9]{64}$/D', $value->snapshot)))
            || json_encode($value, JSON_THROW_ON_ERROR) !== $json
        ) {
            throw new McpProtocolException('Invalid catalogue cursor.', -32602, requestId: $id);
        }

        return $value;
    }

    public function encode(int $offset, ?string $snapshot = null): string
    {
        $value = ['offset' => $offset];
        if ($snapshot !== null) {
            $value['snapshot'] = $snapshot;
        }
        $cursor = base64_encode(json_encode($value, JSON_THROW_ON_ERROR));
        $this->decode($cursor);

        return $cursor;
    }
}
