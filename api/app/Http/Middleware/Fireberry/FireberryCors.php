<?php

namespace App\Http\Middleware\Fireberry;

use App\Service\Fireberry\FireberryAvailability;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * CORS for the Fireberry components, ahead of the global CORS layers.
 *
 * The global policy answers every origin with `*` and no credentials, which
 * is right for public forms and wrong here: the components share a
 * partitioned refresh cookie, and a credentialed request needs its exact
 * origin echoed. Other Fireberry apps are served from the same parent domain,
 * so the allowlist is the exact component origins, never a pattern, and a
 * custom header forces a preflight that a neighbouring app cannot pass.
 *
 * Runs first so it can answer preflights itself and have the last word on
 * the headers of everything under `fireberry/`.
 */
class FireberryCors
{
    public const MARKER_HEADER = 'X-Formy-Fireberry';

    private const ALLOWED_HEADERS = 'Content-Type, Accept, X-Formy-Fireberry, X-Formy-Fireberry-Session';

    private const EXPOSED_HEADERS = 'Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining';

    public function handle(Request $request, Closure $next): Response
    {
        if (! $request->is('fireberry/*')) {
            return $next($request);
        }

        $origin = $request->headers->get('Origin');

        // The approval popup on formy.co.il calls these endpoints same-origin;
        // the browser still sends Origin on a POST. Same-origin needs no CORS.
        if ($origin !== null && $this->isOwnOrigin($origin)) {
            return $next($request);
        }

        $allowed = FireberryAvailability::originAllowed($origin);

        if ($request->isMethod('OPTIONS')) {
            $response = response('', $allowed ? 204 : 403);

            return $allowed ? $this->decorate($response, (string) $origin, $request) : $response;
        }

        // A browser always sends Origin on these cross-site calls. One that
        // names an origin we do not serve is refused before any work; a
        // request with no Origin is not a browser and gains nothing from it.
        if ($origin !== null && ! $allowed) {
            return response()->json([
                'message' => trans('fireberry.errors.origin_not_allowed'),
                'code' => 'fireberry.origin_not_allowed',
            ], 403);
        }

        $response = $next($request);

        // Drop whatever the global layers added, then set exactly ours.
        foreach (['Access-Control-Allow-Origin', 'Access-Control-Allow-Credentials', 'Access-Control-Allow-Methods',
            'Access-Control-Allow-Headers', 'Access-Control-Expose-Headers'] as $header) {
            $response->headers->remove($header);
        }

        return $allowed ? $this->decorate($response, (string) $origin, $request) : $response;
    }

    private function isOwnOrigin(string $origin): bool
    {
        $origin = rtrim(strtolower($origin), '/');

        foreach ([config('app.front_url'), config('app.url')] as $url) {
            if (! is_string($url) || $url === '') {
                continue;
            }

            $parts = parse_url($url);
            if (! isset($parts['scheme'], $parts['host'])) {
                continue;
            }

            $own = strtolower($parts['scheme'] . '://' . $parts['host'] . (isset($parts['port']) ? ':' . $parts['port'] : ''));
            if ($own === $origin) {
                return true;
            }
        }

        return false;
    }

    private function decorate(Response $response, string $origin, Request $request): Response
    {
        $response->headers->set('Access-Control-Allow-Origin', $origin);
        $response->headers->set('Vary', 'Origin', false);
        $response->headers->set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        $response->headers->set('Access-Control-Allow-Headers', self::ALLOWED_HEADERS);
        $response->headers->set('Access-Control-Expose-Headers', self::EXPOSED_HEADERS);
        $response->headers->set('Access-Control-Max-Age', '600');

        // Only the session endpoints read the refresh cookie.
        if ($request->is('fireberry/v1/session/*', 'fireberry/v1/connect/*')) {
            $response->headers->set('Access-Control-Allow-Credentials', 'true');
        }

        return $response;
    }
}
