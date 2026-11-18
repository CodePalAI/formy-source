<?php

use Illuminate\Support\Facades\Route;
use Symfony\Component\Yaml\Yaml;

/**
 * The API reference is the only instruction most integrators ever get, and a
 * wrong path in it is indistinguishable from a broken product: the request
 * comes back 404 and there is nothing in the response to suggest the URL was
 * the problem rather than the token, the form id or the payload.
 *
 * That is not hypothetical. Every `/external/*` operation and the public
 * submission endpoint shipped for months with the `/api` prefix missing, so
 * `POST https://formy.co.il/external/forms/{id}/signing-requests` — copied
 * verbatim from our own docs — answered 404 from the front end and never
 * reached Laravel at all. The ingress only forwards `/api/*` and `/open/*`
 * to the API container (infra/terraform/alb.tf) and strips the `/api` segment
 * on the way through (docker/nginx.prod.conf), so a path that is correct in
 * `routes/api-external.php` is wrong the moment it is published as a URL.
 *
 * Prose cannot hold that invariant. This test can.
 */
function apiReferencePaths(): array
{
    $spec = Yaml::parseFile(base_path('../docs/api-reference/openapi.yaml'));

    $operations = [];

    foreach ($spec['paths'] ?? [] as $path => $methods) {
        foreach (array_keys($methods ?? []) as $method) {
            if (! in_array(strtolower($method), ['get', 'post', 'put', 'patch', 'delete'], true)) {
                continue;
            }
            $operations[] = [strtoupper($method), $path];
        }
    }

    return $operations;
}

/**
 * Turns a published URL path back into the path Laravel actually sees, which
 * is the same rewrite the ingress performs.
 */
function laravelPathFor(string $publicPath): string
{
    $path = preg_replace('#^/api(/|$)#', '/', $publicPath);

    return ltrim($path ?? $publicPath, '/');
}

it('publishes only paths the ingress will forward to the API', function () {
    // The front end is the ALB's default target. Anything outside these
    // prefixes is served by Nuxt, which knows nothing about the API and
    // answers 404 — the failure mode this test exists to prevent.
    $forwarded = ['api/', 'open/', 'forms/assets/', 'local/temp/', 'broadcasting/', 'storage/'];

    $unreachable = [];

    foreach (apiReferencePaths() as [$method, $path]) {
        $candidate = ltrim($path, '/');

        $reachable = collect($forwarded)->contains(fn ($prefix) => str_starts_with($candidate, $prefix));

        if (! $reachable) {
            $unreachable[] = "{$method} {$path}";
        }
    }

    expect($unreachable)->toBe(
        [],
        'These documented paths never reach the API — the load balancer sends them to the front end: '
        . implode(', ', $unreachable)
    );
});

it('publishes only paths that a route actually answers', function () {
    $registered = collect(Route::getRoutes()->getRoutes())
        ->flatMap(fn ($route) => collect($route->methods())->map(fn ($method) => $method . ' ' . $route->uri()))
        ->unique();

    // Route parameters are named for the reader in the spec ({formId}, {slug})
    // and for the binding in the code ({form}, {submission}). Comparing the
    // shape rather than the names keeps the docs free to be readable.
    $shape = fn (string $signature) => preg_replace('#\{[^}]+\}#', '{}', $signature);

    $registeredShapes = $registered->map($shape)->unique()->all();

    $missing = [];

    foreach (apiReferencePaths() as [$method, $path]) {
        $signature = $shape($method . ' ' . laravelPathFor($path));

        if (! in_array($signature, $registeredShapes, true)) {
            $missing[] = "{$method} {$path}";
        }
    }

    expect($missing)->toBe(
        [],
        'The API reference documents endpoints that do not exist: ' . implode(', ', $missing)
    );
});

it('links every reference page to an operation the spec still defines', function () {
    // A Mintlify page whose `openapi:` frontmatter no longer matches an
    // operation does not fail the build — it renders as a title with nothing
    // underneath. Renaming a path in the spec and forgetting the page that
    // points at it therefore produces a blank endpoint page in production,
    // which is worse than a wrong one because there is nothing to correct.
    $documented = collect(apiReferencePaths())->map(fn ($operation) => implode(' ', $operation))->all();

    $orphans = [];

    $pages = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator(base_path('../docs/api-reference'), FilesystemIterator::SKIP_DOTS)
    );

    foreach ($pages as $page) {
        if ($page->getExtension() !== 'mdx') {
            continue;
        }

        $contents = file_get_contents($page->getPathname());

        if (! preg_match('/^openapi:\s*"?([a-zA-Z]+)\s+([^"\n]+?)"?\s*$/m', $contents, $matches)) {
            continue;
        }

        $reference = strtoupper($matches[1]) . ' ' . trim($matches[2]);

        if (! in_array($reference, $documented, true)) {
            $orphans[] = basename($page->getPathname()) . ' → ' . $reference;
        }
    }

    expect($orphans)->toBe(
        [],
        'These reference pages point at operations the spec does not define: ' . implode(', ', $orphans)
    );
});
