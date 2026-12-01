<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

class DevCorsMiddleware
{
    public function handle(Request $request, Closure $next)
    {
        // Only apply in development mode
        if (!config('app.dev_cors')) {
            return $next($request);
        }

        $response = $next($request);

        // Handle preflight OPTIONS request
        if ($request->isMethod('OPTIONS')) {
            $response = response('', 200);
        }

        // Reflect the request Origin when it matches the configured allowlist.
        // Using a wildcard is incompatible with credentialed requests, so we echo
        // the caller's Origin only when it is explicitly trusted.
        $origin = (string) $request->headers->get('Origin', '');
        $allowed = $this->allowedOrigins();

        if ($origin !== '' && in_array($origin, $allowed, true)) {
            $response->headers->set('Access-Control-Allow-Origin', $origin, true);
            $response->headers->set('Vary', 'Origin', false);
        }

        $response->headers->set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS, PATCH', true);
        // Keep in sync with every custom header the client attaches to API
        // calls. `X-Formy-Visitor` is sent by useOpnApi() on *all* requests, so
        // omitting it fails the preflight for every credentialed call (login
        // included) in split-origin development.
        //
        // The `Precognition` pair is sent by vForm::validate(), which is how a
        // multi-page form checks the current page before advancing. Leaving it
        // out fails the preflight, and the respondent is told their answers
        // caused "an unexpected validation error" when the request never left
        // the browser.
        //
        // `form-password` unlocks a password-protected form. Omitting it fails
        // the refetch that follows a correct password, and because the stale
        // payload still reports the form as protected, the respondent is told
        // the password they just typed correctly is wrong — with no way out but
        // a full reload.
        //
        // `X-Formy-CashCow-Session` is the store session the CashCow settings
        // page (/cashcow/app) calls with instead of a Formy sign-in; without it
        // the page cannot even start linking a store in split-origin development.
        //
        // `X-Annual-Report-Access` is the verified session of an annual-report
        // signer (client/api/annualReports.js); without it the report never
        // opens after a correct code in split-origin development.
        //
        // `X-Formy-Guest-Device` and `X-Formy-Guest-Capability` belong to the
        // no-signup converter (client/api/forms.js `aiGuest`): the browser its
        // daily limit counts, and the capability that reads and claims one
        // conversion. Without them the converter on
        // /features/paper-form-to-digital fails its preflight in split-origin
        // development.
        //
        // This list has been short four times now, always in the same shape: a
        // request that never leaves the browser, reported to the user as their
        // own mistake. DevCorsAllowsEveryClientHeaderTest derives the required
        // set from the client itself and fails when one is missing.
        $response->headers->set('Access-Control-Allow-Headers', 'DNT, User-Agent, X-Requested-With, If-Match, If-Modified-Since, Cache-Control, Content-Type, Range, Authorization, X-XSRF-TOKEN, X-Formy-Marketing-Consent, X-Formy-Visitor, X-Formy-CashCow-Session, X-Annual-Report-Access, X-Formy-Guest-Device, X-Formy-Guest-Capability, Precognition, Precognition-Validate-Only, form-password, x-custom-domain, Accept', true);
        $response->headers->set('Access-Control-Allow-Credentials', 'true', true);
        $exposedHeaders = array_unique(array_merge(
            ['Content-Length', 'Content-Range'],
            config('cors.exposed_headers', []),
        ));
        $response->headers->set('Access-Control-Expose-Headers', implode(', ', $exposedHeaders), true);

        return $response;
    }

    /**
     * @return array<int, string>
     */
    private function allowedOrigins(): array
    {
        $configured = config('app.dev_cors_origins');

        if (is_string($configured)) {
            $configured = array_filter(array_map('trim', explode(',', $configured)));
        }

        if (!is_array($configured) || empty($configured)) {
            // Defaults cover the upstream OpnForm dev port (3000) and the Formy
            // dev port (3300), on both localhost and 127.0.0.1.
            $configured = [
                'http://localhost:3000',
                'http://127.0.0.1:3000',
                'http://localhost:3300',
                'http://127.0.0.1:3300',
            ];
        }

        return array_values(array_unique($configured));
    }
}
