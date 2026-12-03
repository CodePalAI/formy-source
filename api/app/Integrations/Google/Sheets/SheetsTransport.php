<?php

namespace App\Integrations\Google\Sheets;

use App\Integrations\Google\Google;
use Google\Client;
use GuzzleHttp\Client as HttpClient;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use Psr\Http\Message\ResponseInterface;

final class SheetsTransport
{
    public static function client(Google $google): Client
    {
        $client = clone $google->getClient();
        $client->setConfig('retry', ['retries' => 0]);
        $config = $client->getHttpClient()->getConfig();
        $config['allow_redirects'] = false;
        $stack = ($config['handler'] ?? null) instanceof HandlerStack
            ? clone $config['handler'] : HandlerStack::create($config['handler'] ?? null);
        $stack->push(Middleware::mapResponse(static function (ResponseInterface $response): ResponseInterface {
            // The Google SDK treats 3xx as success unless the transport stops
            // it. A plain exception is necessary: the SDK catches Guzzle
            // RequestExceptions with responses and decodes even their 3xx.
            if ($response->getStatusCode() < 200
                || ($response->getStatusCode() >= 300 && $response->getStatusCode() < 400)) {
                throw new \RuntimeException('Google returned an unconfirmed redirect response.');
            }

            return $response;
        }), 'formy-sheets-status');
        $config['handler'] = $stack;
        $client->setHttpClient(new HttpClient($config));

        return $client;
    }
}
