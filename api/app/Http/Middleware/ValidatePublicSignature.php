<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Routing\Exceptions\InvalidSignatureException;
use Illuminate\Routing\Middleware\ValidateSignature;

/**
 * Signature check for the links we hand out publicly: submission files, PDF
 * downloads and temporary local-disk URLs.
 *
 * Laravel's `signed` middleware validates the *absolute* URL, which folds the
 * host into the signature. That breaks the moment the host we signed with is
 * not the host the request arrives on — behind a reverse proxy that rewrites
 * `Host`, inside Docker where the container sees an internal name, on a
 * self-hosted install whose `APP_URL` drifted from the public origin, or on a
 * white-labelled custom domain. The link is genuine and the user still gets a
 * 401 they cannot act on.
 *
 * These routes carry their authorization in the path — which form, which
 * submission, which file — and the signature exists to prove those parameters
 * were not edited. The host contributes nothing to that proof, so we drop it
 * and validate the relative URL.
 *
 * Absolute signatures are still accepted. Several of these links are minted
 * without an expiry and are already sitting in webhook payloads, exported
 * spreadsheets and inboxes; switching to relative-only validation would break
 * every one of them at once. Accepting either shape does not weaken anything:
 * a forger has to produce a valid signature either way, and the effective
 * strength is the relative signature we deliberately chose.
 *
 * @see \App\Providers\AppServiceProvider::registerPublicSignedUrlMacros()
 */
class ValidatePublicSignature extends ValidateSignature
{
    /**
     * @param  \Illuminate\Http\Request  $request
     * @return mixed
     *
     * @throws \Illuminate\Routing\Exceptions\InvalidSignatureException
     */
    public function handle($request, Closure $next, ...$args)
    {
        [, $ignore] = $this->parseArguments($args);

        $valid = $request->hasValidSignatureWhileIgnoring($ignore, false)
            || $request->hasValidSignatureWhileIgnoring($ignore, true);

        if ($valid) {
            return $next($request);
        }

        throw new InvalidSignatureException();
    }
}
