<?php

namespace App\Service\Mcp\Http;

use Illuminate\Http\Request;
use InvalidArgumentException;
use JsonException;
use Symfony\Component\HttpKernel\Exception\HttpException;

final class McpRequestBudget
{
    public function validate(Request $request, int $maxBytes, int $jsonDepth, bool $validateJson = true): void
    {
        if ($maxBytes < 1 || $maxBytes > 1048576 || $jsonDepth < ($validateJson ? 2 : 1) || $jsonDepth > 128) {
            throw new InvalidArgumentException('MCP request limits are invalid.');
        }

        if ($request->getRealMethod() !== $request->method()) {
            throw new HttpException(400, 'HTTP method overrides are not supported.');
        }

        $query = $request->server->get('QUERY_STRING', '');
        if (! is_string($query)) {
            throw new HttpException(400, 'Invalid query string.');
        }
        if (strlen($query) > $maxBytes) {
            throw new HttpException(413, 'Request query is too large.');
        }

        // RFC 3875 4.1.2 defines empty CGI length as absent, unlike an empty HTTP header.
        $cgiLength = $request->server->get('CONTENT_LENGTH');
        $lengths = [
            $request->headers->get('Content-Length'),
            $cgiLength === '' ? null : $cgiLength,
        ];
        $declaredLength = null;
        foreach ($lengths as $length) {
            if ($length === null) {
                continue;
            }
            if ((! is_string($length) && ! is_int($length)) || preg_match('/^[0-9]+$/D', (string) $length) !== 1) {
                throw new HttpException(400, 'Invalid content length.');
            }

            $normalized = ltrim((string) $length, '0') ?: '0';
            if (strlen($normalized) > strlen((string) $maxBytes) || (int) $normalized > $maxBytes) {
                throw new HttpException(413, 'Request body is too large.');
            }
            if ($declaredLength !== null && $declaredLength !== (int) $normalized) {
                throw new HttpException(400, 'Conflicting content lengths.');
            }
            $declaredLength = (int) $normalized;
        }

        if ($declaredLength !== null && $request->headers->has('Transfer-Encoding')) {
            throw new HttpException(400, 'Ambiguous body framing.');
        }

        $encoding = $request->headers->get('Content-Encoding');
        if ($encoding !== null && strtolower(trim($encoding)) !== 'identity') {
            throw new HttpException(415, 'Unsupported content encoding.');
        }

        $content = $request->getContent();
        if (strlen($content) > $maxBytes) {
            throw new HttpException(413, 'Request body is too large.');
        }
        if ($declaredLength !== null && $declaredLength !== strlen($content)) {
            throw new HttpException(400, 'Content length does not match the body.');
        }

        if ($validateJson && $content !== '' && $request->isJson()) {
            try {
                json_decode($content, false, $jsonDepth, JSON_THROW_ON_ERROR);
            } catch (JsonException) {
                throw new HttpException(400, 'Invalid or excessively nested JSON.');
            }
        }
    }
}
