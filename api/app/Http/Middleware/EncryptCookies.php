<?php

namespace App\Http\Middleware;

use Illuminate\Cookie\Middleware\EncryptCookies as Middleware;

class EncryptCookies extends Middleware
{
    /**
     * The names of the cookies that should not be encrypted.
     *
     * @var array
     */
    protected $except = [
        /*
         * The audit visitor id is written in plain text by the browser
         * (`client/lib/audit/visitor.js`) so that a `sendBeacon` fired during
         * page unload can carry it. Left out of this list the middleware fails
         * to decrypt it and hands the request a `null`, which silently breaks
         * session stitching for every request that does not go through the
         * SPA's own fetch wrapper.
         *
         * It is a random opaque token with no privileges attached — it answers
         * "same browser?" and nothing else — so there is nothing here for
         * encryption to protect.
         */
        'formy_visitor',
    ];
}
