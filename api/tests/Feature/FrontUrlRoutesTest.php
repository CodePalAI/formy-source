<?php

/**
 * Every `front_url()` in the API becomes a link a real person clicks -- in an
 * email, in a Slack alert, in an API response. Nuxt resolves an unknown path to
 * `pages/[...all].vue`, which is a hard 404, so a stale path does not redirect
 * or degrade: it dead-ends. Nothing in either codebase fails when a page is
 * renamed out from under a link, and nobody notices until a user reports it,
 * which is how `/settings/admin` (every admin Slack alert), `/admin?user_id=`
 * (spam and user-action alerts) and `/form-templates/` (every Template API
 * response) all ended up pointing at pages that do not exist.
 *
 * This walks the client's page tree the way Nuxt does and fails if any linked
 * path has no page behind it.
 */
function clientPagesDir(): string
{
    return dirname(base_path()) . '/client/pages';
}

/**
 * Collect the literal paths passed to front_url() across the API source.
 *
 * Only string literals are visible to this; `front_url($someVar)` is skipped
 * because the destination is not knowable statically.
 */
function frontUrlPaths(): array
{
    $roots = [base_path('app'), base_path('resources')];
    $paths = [];

    foreach ($roots as $root) {
        if (! is_dir($root)) {
            continue;
        }

        $files = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root));
        foreach ($files as $file) {
            if (! $file->isFile() || $file->getExtension() !== 'php') {
                continue;
            }

            if (preg_match_all("/front_url\(\s*'([^']*)'/", file_get_contents($file->getPathname()), $matches)) {
                foreach ($matches[1] as $path) {
                    $paths[$path][] = str_replace(base_path() . '/', '', $file->getPathname());
                }
            }
        }
    }

    ksort($paths);

    return $paths;
}

/**
 * Resolve a URL path against the Nuxt page tree.
 *
 * A trailing slash means the caller concatenates a dynamic value onto it
 * (`front_url('/forms/' . $slug)`), so the next segment has to be satisfied by
 * a dynamic page. The catch-all is deliberately not treated as a match -- it is
 * the 404 page, so matching it is exactly the failure being tested for.
 */
function resolvesToPage(string $rawPath): bool
{
    $path = parse_url($rawPath, PHP_URL_PATH) ?? $rawPath;
    $expectsDynamicTail = str_ends_with($path, '/') && trim($path, '/') !== '';

    $segments = array_values(array_filter(explode('/', trim($path, '/')), fn ($s) => $s !== ''));
    if ($expectsDynamicTail) {
        $segments[] = '__dynamic__';
    }

    if ($segments === []) {
        return file_exists(clientPagesDir() . '/index.vue');
    }

    $dir = clientPagesDir();
    foreach ($segments as $i => $segment) {
        $isLast = $i === count($segments) - 1;
        // `[...all].vue` is the 404 page, so it must not count as a match --
        // resolving to it is precisely the failure this test looks for.
        $notCatchAll = fn (string $p) => ! str_starts_with(basename($p), '[...');
        $dynamicInDir = array_filter(glob($dir . '/[[]*[]].vue') ?: [], $notCatchAll);
        $dynamicDirs = array_filter(glob($dir . '/[[]*[]]') ?: [], fn ($d) => is_dir($d) && $notCatchAll($d));

        // A literal segment prefers its own file/directory; a dynamic tail can
        // only ever be served by a [param] page.
        if ($segment !== '__dynamic__') {
            if ($isLast && (file_exists("$dir/$segment.vue") || file_exists("$dir/$segment/index.vue"))) {
                return true;
            }

            if (! $isLast && is_dir("$dir/$segment")) {
                $dir = "$dir/$segment";
                continue;
            }
        }

        if ($isLast && ($dynamicInDir !== [] || array_filter($dynamicDirs, fn ($d) => file_exists("$d/index.vue")) !== [])) {
            return true;
        }

        if (! $isLast && $dynamicDirs !== []) {
            $dir = reset($dynamicDirs);
            continue;
        }

        return false;
    }

    return false;
}

it('has a real client page behind every linked path', function () {
    expect(clientPagesDir())->toBeDirectory();

    $broken = [];
    foreach (frontUrlPaths() as $path => $sources) {
        if (! resolvesToPage($path)) {
            $broken[$path] = array_values(array_unique($sources));
        }
    }

    expect($broken)->toBe([], 'front_url() paths with no matching page in client/pages: ' . json_encode($broken, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
});

it('recognises a missing page', function () {
    // Guards the guard: if resolvesToPage() ever silently starts returning true
    // for everything, the test above becomes decoration.
    expect(resolvesToPage('/settings/admin?user_id=5'))->toBeFalse()
        ->and(resolvesToPage('/form-templates/some-slug'))->toBeFalse()
        ->and(resolvesToPage('/definitely-not-a-page'))->toBeFalse();
});

it('recognises the pages that do exist', function () {
    expect(resolvesToPage('/'))->toBeTrue()
        ->and(resolvesToPage('/home'))->toBeTrue()
        ->and(resolvesToPage('/admin/lookup?user_id=5'))->toBeTrue()
        ->and(resolvesToPage('/templates/'))->toBeTrue()
        ->and(resolvesToPage('/forms/'))->toBeTrue()
        ->and(resolvesToPage('/password/reset/'))->toBeTrue()
        ->and(resolvesToPage('/redirect/checkout?_ptxn=abc'))->toBeTrue()
        ->and(resolvesToPage('/signing/'))->toBeTrue()
        ->and(resolvesToPage('/pro-offer/'))->toBeTrue();
});
