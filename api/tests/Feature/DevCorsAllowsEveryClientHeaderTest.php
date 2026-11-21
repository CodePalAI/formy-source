<?php

use Illuminate\Http\Request;

/**
 * The allow list in DevCorsMiddleware is written by hand, and it has been short
 * three separate times: X-Formy-Visitor, the Precognition pair, and
 * form-password. Every one of them failed the same way — the browser refuses
 * the preflight, the request never leaves the page, and the client reports the
 * silence as the user's own mistake ("unexpected validation error", "wrong
 * password"). Nothing in the code connected the header the client attaches to
 * the header the API permits, so the list could only be corrected after someone
 * hit it.
 *
 * These tests close that loop: the required set is read out of the client, so
 * attaching a new header without allowing it fails here rather than in a
 * respondent's browser.
 */
function devCorsAllowedHeaders(): array
{
    config([
        'app.dev_cors' => true,
        'app.dev_cors_origins' => 'http://localhost:3300',
    ]);

    $request = Request::create('/api/test', 'OPTIONS', [], [], [], [
        'HTTP_ORIGIN' => 'http://localhost:3300',
    ]);

    $response = app(\App\Http\Middleware\DevCorsMiddleware::class)
        ->handle($request, fn () => response('', 204));

    return array_map(
        fn (string $header) => strtolower(trim($header)),
        explode(',', (string) $response->headers->get('Access-Control-Allow-Headers'))
    );
}

function clientDirectory(): string
{
    $path = __DIR__ . '/../../../client';

    expect(is_dir($path))->toBeTrue(
        'The client directory has to be readable for this test to mean anything. '
        . 'Run the suite through scripts/test-api.sh, which bind-mounts it.'
    );

    return $path;
}

/**
 * Reads the header names useOpnApi attaches to outgoing API calls. Two arrive
 * as imported constants rather than literals, so those are resolved from the
 * modules that export them — otherwise renaming a constant's value would slip
 * past this test unnoticed.
 */
function headersTheClientAttaches(): array
{
    $client = clientDirectory();
    $source = file_get_contents($client . '/composables/useOpnApi.js');

    expect($source)->not->toBeFalse('useOpnApi.js is the single place API headers are attached.');

    $headers = [];

    // options.headers["form-password"] = ...
    preg_match_all('/(?:options|opts)\.headers\[\s*[\'"]([^\'"]+)[\'"]\s*\]\s*=/', $source, $literal);
    foreach ($literal[1] as $name) {
        $headers[] = strtolower($name);
    }

    // options.headers[VISITOR_HEADER] = ...  → resolve the exported constant.
    preg_match_all('/(?:options|opts)\.headers\[\s*([A-Z][A-Z0-9_]+)\s*\]\s*=/', $source, $viaConstant);
    foreach ($viaConstant[1] as $constant) {
        $headers[] = strtolower(resolveExportedConstant($client, $source, $constant));
    }

    expect($headers)->not->toBeEmpty('Parsing found no headers at all, which means the parser broke.');

    return array_values(array_unique($headers));
}

function resolveExportedConstant(string $client, string $source, string $constant): string
{
    $importPattern = '/import\s*\{[^}]*\b' . preg_quote($constant, '/') . '\b[^}]*\}\s*from\s*[\'"]~\/([^\'"]+)[\'"]/';

    expect(preg_match($importPattern, $source, $import))->toBe(
        1,
        "useOpnApi.js uses {$constant} but no import for it was found."
    );

    $module = $client . '/' . $import[1];
    expect(file_exists($module))->toBeTrue("{$constant} is imported from {$import[1]}, which does not exist.");

    $declaration = '/export\s+const\s+' . preg_quote($constant, '/') . '\s*=\s*[\'"]([^\'"]+)[\'"]/';
    expect(preg_match($declaration, file_get_contents($module), $value))->toBe(
        1,
        "{$constant} is not exported as a string literal from {$import[1]}."
    );

    return $value[1];
}

/**
 * Attached only when `import.meta.server` is true, so no browser ever sends it
 * and the preflight never sees it. Allowing it cross-origin would advertise a
 * server credential to every page on the internet, so this is an exclusion with
 * a reason rather than an oversight.
 */
const SERVER_ONLY_HEADERS = ['x-api-secret'];

it('allows the headers API modules pass per call', function () {
    $allowed = devCorsAllowedHeaders();
    // Headers a module attaches through `options.headers` rather than through
    // useOpnApi, e.g. the annual-report signer's verified session.
    foreach (glob(clientDirectory() . '/api/*.js') as $module) {
        preg_match_all("/['\"](X-[A-Za-z-]+)['\"]\s*:/", (string) file_get_contents($module), $matches);
        foreach ($matches[1] as $header) {
            expect(in_array(strtolower($header), $allowed, true))->toBeTrue(
                basename($module) . " sends '{$header}' but DevCorsMiddleware does not allow it."
            );
        }
    }
});

it('allows every header the client attaches to an API call', function () {
    $allowed = devCorsAllowedHeaders();

    foreach (headersTheClientAttaches() as $header) {
        if (in_array($header, SERVER_ONLY_HEADERS, true)) {
            continue;
        }

        expect(in_array($header, $allowed, true))->toBeTrue(
            "useOpnApi attaches '{$header}' but DevCorsMiddleware does not allow it. "
            . 'Cross-origin, the browser blocks the request before it is sent and the '
            . 'client reports the silence as the user\'s mistake. Allow it, or add it '
            . 'to SERVER_ONLY_HEADERS if no browser can ever send it.'
        );
    }
});

/**
 * The exclusion list is only safe while its entries really are unreachable from
 * a browser. If one stops being server-guarded, allowing it silently would be
 * the wrong repair, so the guard itself is pinned.
 */
it('keeps the server-only headers behind an import.meta.server guard', function () {
    $source = file_get_contents(clientDirectory() . '/composables/useOpnApi.js');

    foreach (SERVER_ONLY_HEADERS as $header) {
        $guarded = preg_match(
            '/import\.meta\.server[^\n]*\n[^\n]*headers\[\s*[\'"]' . preg_quote($header, '/') . '[\'"]/',
            $source
        );

        expect($guarded)->toBe(
            1,
            "'{$header}' is excluded from the CORS allow list because only the server "
            . 'sends it, but it is no longer behind an import.meta.server guard.'
        );
    }
});

/**
 * Named separately because the consequence is specific and worth stating: this
 * is the header that unlocks a password-protected form, and without it a
 * respondent who types the correct password is told it is wrong.
 */
it('allows the header that unlocks a password-protected form', function () {
    expect(devCorsAllowedHeaders())->toContain('form-password');
});

/**
 * The list above is derived by parsing, which means a restructure of
 * useOpnApi.js could quietly make it find fewer headers — and a test that
 * checks nothing passes. These four are known to be attached today, so the
 * parser has to keep finding them. Renaming one is fine; making it invisible
 * is not.
 */
it('still finds every header it is known to attach', function () {
    $attached = headersTheClientAttaches();

    foreach (['form-password', 'x-custom-domain', 'x-formy-visitor', 'x-formy-marketing-consent'] as $known) {
        expect(in_array($known, $attached, true))->toBeTrue(
            "The parser no longer finds '{$known}' in useOpnApi.js. Either it stopped "
            . 'being attached — in which case delete it here — or the parser broke and '
            . 'is now checking less than it appears to.'
        );
    }
});

/**
 * vForm sends these, not useOpnApi, so the derived list above cannot see them.
 * They stay pinned by hand — with the reason attached, so nobody removes them
 * as redundant.
 */
it('allows the precognition headers a multi-page form validates with', function () {
    expect(devCorsAllowedHeaders())
        ->toContain('precognition')
        ->toContain('precognition-validate-only');
});

/**
 * The CashCow settings page has no Formy sign-in: it calls the API with a store
 * session in its own header, through its own small client rather than
 * useOpnApi. The header is read from that client, so renaming it there without
 * allowing it here fails now instead of on the first "connect" click.
 */
it('allows the store session header the CashCow settings page calls with', function () {
    $module = file_get_contents(clientDirectory() . '/lib/cashcow/store-api.js');

    expect(preg_match('/export\s+const\s+CASHCOW_SESSION_HEADER\s*=\s*[\'"]([^\'"]+)[\'"]/', $module, $header))->toBe(
        1,
        'CASHCOW_SESSION_HEADER is no longer exported as a string literal from lib/cashcow/store-api.js.'
    );

    expect(devCorsAllowedHeaders())->toContain(strtolower($header[1]));
});
