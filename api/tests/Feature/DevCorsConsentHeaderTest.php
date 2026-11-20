<?php

use Illuminate\Http\Request;

it('allows the marketing consent header in split-origin development', function () {
    config([
        'app.dev_cors' => true,
        'app.dev_cors_origins' => 'http://localhost:3300',
    ]);

    $request = Request::create('/api/test', 'OPTIONS', [], [], [], [
        'HTTP_ORIGIN' => 'http://localhost:3300',
    ]);
    $response = app(\App\Http\Middleware\DevCorsMiddleware::class)
        ->handle($request, fn () => response('', 204));

    expect($response->headers->get('Access-Control-Allow-Headers'))
        ->toContain('X-Formy-Marketing-Consent');
});

it('allows the visitor header in split-origin development', function () {
    config([
        'app.dev_cors' => true,
        'app.dev_cors_origins' => 'http://localhost:3300',
    ]);

    $request = Request::create('/api/test', 'OPTIONS', [], [], [], [
        'HTTP_ORIGIN' => 'http://localhost:3300',
    ]);
    $response = app(\App\Http\Middleware\DevCorsMiddleware::class)
        ->handle($request, fn () => response('', 204));

    expect($response->headers->get('Access-Control-Allow-Headers'))
        ->toContain('X-Formy-Visitor');
});

/**
 * A multi-page form validates the page you are on before it lets you move to
 * the next one, and vForm sends the Precognition pair to do it. Without these
 * the preflight fails, the request never leaves the browser, and the toast
 * blames the respondent's answers for a connection that was never made.
 */
it('allows the precognition headers a multi-page form validates with', function () {
    config([
        'app.dev_cors' => true,
        'app.dev_cors_origins' => 'http://localhost:3300',
    ]);

    $request = Request::create('/api/test', 'OPTIONS', [], [], [], [
        'HTTP_ORIGIN' => 'http://localhost:3300',
    ]);
    $response = app(\App\Http\Middleware\DevCorsMiddleware::class)
        ->handle($request, fn () => response('', 204));

    expect($response->headers->get('Access-Control-Allow-Headers'))
        ->toContain('Precognition')
        ->toContain('Precognition-Validate-Only');
});
