<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class NoIndexApiJsonResponses
{
    public function handle(Request $request, Closure $next): Response
    {
        /** @var Response $response */
        $response = $next($request);

        if (! $response->headers->has('X-Robots-Tag') && $this->isJsonResponse($response)) {
            $response->headers->set('X-Robots-Tag', 'noindex');
        }

        return $response;
    }

    private function isJsonResponse(Response $response): bool
    {
        $contentType = $response->headers->get('Content-Type', '');

        return (bool) preg_match('/^application\/(?:[\w.+-]+\+)?json\b/i', $contentType);
    }
}
