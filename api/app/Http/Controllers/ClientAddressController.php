<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Echoes what Laravel resolved for the caller behind its proxies.
 *
 * Every IP-keyed limiter, ipinfo lookup, reCAPTCHA check and signing-evidence
 * record depends on App\Http\Middleware\TrustProxies picking the visitor out
 * of X-Forwarded-For. Behind CloudFront and the ALB that is two hops deep, and
 * a mistake there is silent: every visitor would become an edge server. The
 * same goes for the Authorization header, which a CDN drops from GET requests
 * unless told otherwise, and which every authenticated API read needs. The
 * deploy smoke checks both. Nothing here is more than the caller already
 * knows.
 */
class ClientAddressController extends Controller
{
    public function __invoke(Request $request): JsonResponse
    {
        return response()
            ->json([
                'ip' => $request->ip(),
                'scheme' => $request->getScheme(),
                'authorization_header' => $request->headers->has('Authorization'),
            ])
            ->header('Cache-Control', 'no-store, private');
    }
}
