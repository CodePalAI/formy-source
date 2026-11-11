<?php

namespace App\Service\Mcp\Transport;

use App\Http\Middleware\AcceptsJsonMiddleware;
use Illuminate\Http\Request;
use JsonException;
use Laravel\Mcp\Enums\MetaKey;
use LogicException;
use stdClass;
use Symfony\Component\HttpFoundation\AcceptHeader;

final readonly class McpRequestValidator
{
    public function __construct(
        private McpTransportPolicy $policy,
        private McpTransportLimits $limits,
        private McpCatalogCursor $cursors,
    ) {
    }

    public function validate(Request $request): McpRequestContext
    {
        $this->validateOrigin($request);
        if (!$request->isMethod('POST')) {
            throw new McpProtocolException('This MCP transport accepts POST only.', httpStatus: 405);
        }
        $this->validateMediaTypes($request);

        $message = $this->decodeBody($request);
        $id = $this->requestId($message);
        if (
            ($message->jsonrpc ?? null) !== '2.0'
            || array_diff(array_keys(get_object_vars($message)), ['jsonrpc', 'id', 'method', 'params']) !== []
            || !isset($message->method)
            || !is_string($message->method)
            || !$this->plainHeaderValue($message->method)
            || strlen($message->method) > $this->limits->maxMethodBytes
        ) {
            throw new McpProtocolException('Invalid JSON-RPC request envelope.', requestId: $id);
        }

        $params = property_exists($message, 'params') ? $message->params : new stdClass();
        if (!$params instanceof stdClass) {
            throw new McpProtocolException('The params member must be an object.', -32602, requestId: $id);
        }

        $meta = property_exists($params, '_meta') ? $params->_meta : new stdClass();
        if (!$meta instanceof stdClass) {
            throw new McpProtocolException('The _meta member must be an object.', -32602, requestId: $id);
        }

        $headerVersion = $this->header($request, 'MCP-Protocol-Version', $id);
        $hasModernMeta = property_exists($meta, MetaKey::PROTOCOL_VERSION->value)
            || property_exists($meta, MetaKey::CLIENT_CAPABILITIES->value);
        [$version, $modern] = $this->resolveVersion($message->method, $params, $meta, $headerVersion, $hasModernMeta, $id);

        $this->validateMethod($message->method, $modern, $id);
        $this->validateParams($message->method, $params, $id);
        $name = $message->method === 'tools/call' ? $params->name : null;
        $this->validateMirroredHeader($request, 'Mcp-Method', $message->method, $modern, $id);
        $this->validateMirroredHeader($request, 'Mcp-Name', $name, $modern && $name !== null, $id);

        if (property_exists($meta, 'progressToken') && !$this->validId($meta->progressToken)) {
            throw new McpProtocolException('Invalid progress token.', -32602, requestId: $id);
        }

        $pageSize = null;
        $offset = null;
        $snapshot = null;
        if ($message->method === 'tools/list') {
            $pageSize = property_exists($params, 'per_page') ? $params->per_page : $this->limits->defaultPageSize;
            if (!is_int($pageSize) || $pageSize < 1 || $pageSize > $this->limits->maxPageSize) {
                throw new McpProtocolException('Catalogue page size is outside the configured range.', -32602, requestId: $id);
            }
            $offset = property_exists($params, 'cursor') ? $this->cursors->decode($params->cursor, $id) : 0;
            $snapshot = property_exists($params, 'cursor') ? $this->cursors->snapshot($params->cursor, $id) : null;
        }

        return new McpRequestContext($version, $modern, $message->method, $id, hash('sha256', $request->getContent()), $pageSize, $offset, $snapshot, $name);
    }

    public function toolArguments(Request $request): stdClass
    {
        $context = McpRequestContext::fromRequest($request);
        if ($context->method !== 'tools/call' || !hash_equals($context->bodyHash, hash('sha256', $request->getContent()))) {
            throw new LogicException('Tool arguments require the unchanged, validated tools/call request.');
        }

        $params = $this->decodeBody($request)->params ?? null;
        if (!$params instanceof stdClass) {
            throw new LogicException('Validated tool parameters are missing.');
        }
        if (!property_exists($params, 'arguments')) {
            return new stdClass();
        }
        if (!$params->arguments instanceof stdClass) {
            throw new LogicException('Validated tool arguments must remain an object.');
        }

        return $params->arguments;
    }

    private function decodeBody(Request $request): stdClass
    {
        $length = $this->header($request, 'Content-Length');
        if ($length !== null && preg_match('/\A[0-9]+\z/D', $length) !== 1) {
            throw new McpProtocolException('Invalid Content-Length.');
        }
        if ($length !== null && (float) $length > $this->limits->maxBodyBytes) {
            throw new McpProtocolException('Content-Length exceeds the configured byte limit.', httpStatus: 413);
        }

        $raw = $request->getContent();
        if (strlen($raw) > $this->limits->maxBodyBytes) {
            throw new McpProtocolException('MCP request body exceeds the configured byte limit.', httpStatus: 413);
        }
        try {
            // Count root object depth as one; decode objects without collapsing [] into {}.
            $message = json_decode($raw, false, $this->limits->maxJsonDepth + 1, JSON_THROW_ON_ERROR);
        } catch (JsonException $exception) {
            throw new McpProtocolException(
                $exception->getCode() === JSON_ERROR_DEPTH ? 'MCP request exceeds the configured JSON depth.' : 'Invalid JSON.',
                $exception->getCode() === JSON_ERROR_DEPTH ? -32600 : -32700
            );
        }
        if (!$message instanceof stdClass) {
            throw new McpProtocolException('The JSON-RPC envelope must be one object; batches are not supported.');
        }

        return $message;
    }

    private function validateOrigin(Request $request): void
    {
        if (!$request->headers->has('Origin')) {
            return;
        }

        $origins = $request->headers->all('Origin');
        if (
            count($origins) !== 1
            || !is_string($origins[0])
            || strlen($origins[0]) > $this->limits->maxHeaderBytes
            || !$this->policy->allowsOrigin($origins[0])
        ) {
            throw new McpProtocolException('Origin is not permitted.', httpStatus: 403);
        }
    }

    private function validateMediaTypes(Request $request): void
    {
        $contentType = $this->header($request, 'Content-Type');
        if (
            $contentType === null
            || preg_match('~\Aapplication/json(?:\s*;\s*charset\s*=\s*(?:"utf-8"|utf-8))?\z~iD', $contentType) !== 1
            || ($request->headers->has('Content-Encoding') && $this->header($request, 'Content-Encoding') !== 'identity')
        ) {
            throw new McpProtocolException('Use an unencoded application/json request body.', httpStatus: 415);
        }

        $accept = $request->attributes->has(AcceptsJsonMiddleware::ORIGINAL_ACCEPT_ATTRIBUTE)
            ? $request->attributes->get(AcceptsJsonMiddleware::ORIGINAL_ACCEPT_ATTRIBUTE)
            : $request->header('Accept');
        if (!is_string($accept) || strlen($accept) > $this->limits->maxHeaderBytes || !$this->plainHeaderValue($accept)) {
            throw new McpProtocolException('Accept must allow application/json and text/event-stream.', httpStatus: 406);
        }

        $accepted = AcceptHeader::fromString($accept);
        foreach (['application/json', 'text/event-stream'] as $type) {
            $quality = null;
            $specificity = -1;
            foreach ($accepted->all() as $item) {
                $value = strtolower($item->getValue());
                $match = match ($value) {
                    $type => 2,
                    explode('/', $type)[0] . '/*' => 1,
                    '*/*' => 0,
                    default => -1,
                };
                if ($match > $specificity) {
                    $quality = $item->getQuality();
                    $specificity = $match;
                }
            }
            if ($quality === null || $quality <= 0 || $quality > 1) {
                throw new McpProtocolException('Accept must allow application/json and text/event-stream.', httpStatus: 406);
            }
        }
    }

    private function requestId(stdClass $message): int|string|null
    {
        if (!property_exists($message, 'id')) {
            return null;
        }
        if (!$this->validId($message->id)) {
            throw new McpProtocolException('Request IDs must be bounded strings or safe integers.');
        }

        return $message->id;
    }

    private function validId(mixed $id): bool
    {
        return (is_string($id) && strlen($id) <= $this->limits->maxIdBytes)
            || (is_int($id) && $id >= -9_007_199_254_740_991 && $id <= 9_007_199_254_740_991);
    }

    private function resolveVersion(
        string $method,
        stdClass $params,
        stdClass $meta,
        ?string $header,
        bool $hasModernMeta,
        int|string|null $id
    ): array {
        if ($header !== null && !in_array($header, $this->policy->supportedVersions(), true)) {
            throw $this->unsupportedVersion($header, $id);
        }

        if ($hasModernMeta || in_array($header, $this->policy->modernVersions, true)) {
            $version = $meta->{MetaKey::PROTOCOL_VERSION->value} ?? null;
            if (
                !is_string($version)
                || !($meta->{MetaKey::CLIENT_CAPABILITIES->value} ?? null) instanceof stdClass
                || !($meta->{MetaKey::CLIENT_INFO->value} ?? null) instanceof stdClass
            ) {
                throw new McpProtocolException('Modern requests require protocolVersion, clientCapabilities and clientInfo metadata.', -32602, requestId: $id);
            }

            $this->validateClientInfo($meta->{MetaKey::CLIENT_INFO->value}, $id);
            if ($header === null || $header !== $version) {
                throw new McpProtocolException('MCP-Protocol-Version must match request metadata.', -32020, requestId: $id);
            }
            if (!in_array($version, $this->policy->modernVersions, true)) {
                if (in_array($version, $this->policy->legacyVersions, true)) {
                    throw new McpProtocolException('Legacy revisions do not use modern request metadata.', -32602, requestId: $id);
                }
                throw $this->unsupportedVersion($version, $id);
            }

            return [$version, true];
        }

        if ($method === 'initialize' && $this->policy->legacyVersions !== []) {
            $requested = $params->protocolVersion ?? null;
            if (
                !is_string($requested)
                || preg_match('/\A[0-9]{4}-[0-9]{2}-[0-9]{2}\z/D', $requested) !== 1
                || !($params->capabilities ?? null) instanceof stdClass
                || !($params->clientInfo ?? null) instanceof stdClass
            ) {
                throw new McpProtocolException('Invalid legacy initialization parameters.', -32602, requestId: $id);
            }
            $this->validateClientInfo($params->clientInfo, $id);
            if ($header !== null && $header !== $requested) {
                throw new McpProtocolException('Initialization version conflicts with MCP-Protocol-Version.', -32020, requestId: $id);
            }

            return [
                in_array($requested, $this->policy->legacyVersions, true) ? $requested : $this->policy->legacyVersions[0],
                false,
            ];
        }

        if ($method === 'initialize') {
            throw new McpProtocolException('Legacy initialization is not enabled.', -32601, 404, $id, [
                'supported' => $this->policy->supportedVersions(),
            ]);
        }
        if ($header === null) {
            throw new McpProtocolException('MCP-Protocol-Version is required after legacy initialization.', -32020, requestId: $id);
        }
        if (!in_array($header, $this->policy->legacyVersions, true)) {
            throw $this->unsupportedVersion($header, $id);
        }

        return [$header, false];
    }

    private function validateClientInfo(stdClass $info, int|string|null $id): void
    {
        foreach (['name', 'version'] as $key) {
            if (!isset($info->{$key}) || !is_string($info->{$key}) || $info->{$key} === '' || strlen($info->{$key}) > $this->limits->maxIdBytes) {
                throw new McpProtocolException('Client identity requires bounded name and version strings.', -32602, requestId: $id);
            }
        }
    }

    private function validateMethod(string $method, bool $modern, int|string|null $id): void
    {
        if ($id === null) {
            if ($modern || $method !== 'notifications/initialized') {
                throw new McpProtocolException('This notification is not supported.', -32601);
            }

            return;
        }

        $methods = ['ping', 'tools/list', 'tools/call', $modern ? 'server/discover' : 'initialize'];
        if (!in_array($method, $methods, true)) {
            throw new McpProtocolException('Method is not supported.', -32601, 404, $id);
        }
    }

    private function validateParams(string $method, stdClass $params, int|string|null $id): void
    {
        $allowed = match ($method) {
            'initialize' => ['_meta', 'protocolVersion', 'capabilities', 'clientInfo'],
            'tools/list' => ['_meta', 'cursor', 'per_page'],
            'tools/call' => ['_meta', 'name', 'arguments'],
            default => ['_meta'],
        };
        if (array_diff(array_keys(get_object_vars($params)), $allowed) !== []) {
            throw new McpProtocolException('Unsupported method parameters.', -32602, requestId: $id);
        }

        if ($method === 'tools/call') {
            if (!isset($params->name) || !is_string($params->name) || $params->name === '' || strlen($params->name) > $this->limits->maxNameBytes) {
                throw new McpProtocolException('A bounded tool name is required.', -32602, requestId: $id);
            }
            if (property_exists($params, 'arguments') && !$params->arguments instanceof stdClass) {
                throw new McpProtocolException('Tool arguments must be an object.', -32602, requestId: $id);
            }
        }
    }

    private function validateMirroredHeader(
        Request $request,
        string $header,
        ?string $expected,
        bool $required,
        int|string|null $id
    ): void {
        $value = $this->header($request, $header, $id);
        if ($value === null && !$required) {
            return;
        }
        if ($value === null || !$this->plainHeaderValue($value)) {
            throw new McpProtocolException('Missing or malformed mirrored request header.', -32020, requestId: $id);
        }

        if ($header === 'Mcp-Name' && str_starts_with($value, '=?base64?')) {
            if (!str_ends_with($value, '?=')) {
                throw new McpProtocolException('Invalid mirrored name encoding.', -32020, requestId: $id);
            }
            $encoded = substr($value, 9, -2);
            $decoded = base64_decode($encoded, true);
            if ($decoded === false || base64_encode($decoded) !== $encoded || !mb_check_encoding($decoded, 'UTF-8')) {
                throw new McpProtocolException('Invalid mirrored name encoding.', -32020, requestId: $id);
            }
            $value = $decoded;
        }
        if ($value !== $expected) {
            throw new McpProtocolException('Mirrored request header does not match the body.', -32020, requestId: $id);
        }
    }

    private function header(Request $request, string $name, int|string|null $id = null): ?string
    {
        if (!$request->headers->has($name)) {
            return null;
        }
        $values = $request->headers->all($name);
        if (count($values) !== 1 || !is_string($values[0]) || strlen($values[0]) > $this->limits->maxHeaderBytes || !$this->plainHeaderValue($values[0])) {
            throw new McpProtocolException('Malformed or excessive request header.', -32020, requestId: $id);
        }

        return $values[0];
    }

    private function plainHeaderValue(string $value): bool
    {
        return preg_match('/\A[\x21-\x7E](?:[\x20-\x7E\x09]*[\x21-\x7E])?\z/D', $value) === 1;
    }

    private function unsupportedVersion(string $version, int|string|null $id): McpProtocolException
    {
        return new McpProtocolException('Unsupported protocol version.', -32022, requestId: $id, data: [
            'supported' => $this->policy->supportedVersions(),
            'requested' => $version,
        ]);
    }
}
