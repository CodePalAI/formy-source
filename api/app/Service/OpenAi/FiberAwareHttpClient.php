<?php

namespace App\Service\OpenAi;

use GuzzleHttp\Client;
use GuzzleHttp\RequestOptions;
use Psr\Http\Client\ClientInterface;
use Psr\Http\Message\RequestInterface;
use Psr\Http\Message\ResponseInterface;

/**
 * The PSR-18 client the OpenAI SDK is given.
 *
 * Synchronous, like any PSR-18 client, from the caller's point of view. Inside
 * a task of ConcurrentRequests::run() it sends asynchronously through the
 * shared multi handle and yields the task until the response arrives, so the
 * other tasks' requests travel at the same time. Everywhere else it is exactly
 * Guzzle's own sendRequest().
 */
final class FiberAwareHttpClient implements ClientInterface
{
    public function __construct(private readonly Client $client)
    {
    }

    public function sendRequest(RequestInterface $request): ResponseInterface
    {
        if (! ConcurrentRequests::inTask()) {
            return $this->client->sendRequest($request);
        }

        // The options Guzzle's own sendRequest() applies, minus `synchronous`,
        // which would pin the transfer to the blocking handler.
        return ConcurrentRequests::await($this->client->sendAsync($request, [
            RequestOptions::ALLOW_REDIRECTS => false,
            RequestOptions::HTTP_ERRORS => false,
        ]));
    }
}
