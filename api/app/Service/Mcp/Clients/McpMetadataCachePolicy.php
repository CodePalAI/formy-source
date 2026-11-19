<?php

namespace App\Service\Mcp\Clients;

use DateTimeImmutable;
use GuzzleHttp\Psr7\Response;

final readonly class McpMetadataCachePolicy
{
    public function __construct(private McpClientMetadataLimits $limits)
    {
    }

    public function seconds(McpFetchedClientMetadata $fetched): int
    {
        $response = new Response(200, $fetched->headers);
        if ($response->hasHeader('Set-Cookie') || $response->hasHeader('Vary')
            || count($response->getHeader('Cache-Control')) !== 1 || count($response->getHeader('Age')) > 1
            || count($response->getHeader('Date')) > 1) {
            return 0;
        }
        $directives = [];
        foreach (explode(',', strtolower($response->getHeaderLine('Cache-Control'))) as $directive) {
            [$name, $value] = array_pad(explode('=', trim($directive), 2), 2, null);
            if ($name === '' || array_key_exists($name, $directives)) {
                return 0;
            }
            $directives[$name] = $value;
        }
        if (array_intersect(array_keys($directives), ['no-store', 'no-cache', 'private'])
            || ! is_string($directives['max-age'] ?? null)
            || preg_match('/\A[0-9]{1,8}\z/D', $directives['max-age']) !== 1) {
            return 0;
        }
        $age = $response->getHeaderLine('Age');
        if ($age !== '' && preg_match('/\A[0-9]{1,8}\z/D', $age) !== 1) {
            return 0;
        }
        $age = (int) $age;
        if ($response->hasHeader('Date')) {
            $date = DateTimeImmutable::createFromFormat(DATE_RFC7231, $response->getHeaderLine('Date'));
            if ($date === false || $date->format(DATE_RFC7231) !== $response->getHeaderLine('Date')
                || $date->getTimestamp() > $fetched->receivedAt + 5) {
                return 0;
            }
            $age = max($age, $fetched->receivedAt - $date->getTimestamp());
        }

        return max(0, min($this->limits->maxCacheSeconds, (int) $directives['max-age']) - $age);
    }
}
