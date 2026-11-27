<?php

namespace Tests\Helpers;

use App\Service\OAuth\OAuthBrowserBinding;
use App\Service\OAuth\OAuthContextService;
use Illuminate\Testing\TestResponse;

/**
 * The browser side of a redirect OAuth flow in a test.
 *
 * Connect sets a cookie that the callback must send back (OAuthBrowserBinding),
 * and Laravel's test client keeps no cookie jar between requests, so a test
 * that finishes a flow carries the cookie over explicitly, as a browser would.
 */
final class OAuthBrowser
{
    /**
     * Keep the binding cookie a connect response set, for every later request
     * of this test. Returns the response for chaining.
     */
    public static function keep(TestResponse $connect): TestResponse
    {
        $state = (string) $connect->json('state');
        $name = OAuthBrowserBinding::cookieName($state);
        $connect->assertCookie($name);

        test()->withCredentials()->withCookie($name, (string) $connect->getCookie($name)->getValue());

        return $connect;
    }

    /**
     * A state stored the way connect stores it, already bound to this test's
     * browser. For tests that set up the flow's context directly.
     */
    public static function state(array $context): string
    {
        $binding = app(OAuthBrowserBinding::class);
        $nonce = $binding->newNonce();
        $state = app(OAuthContextService::class)->storeContext([
            ...$context,
            OAuthBrowserBinding::CONTEXT_KEY => $binding->contextValue($nonce),
        ]);
        test()->withCredentials()->withCookie(OAuthBrowserBinding::cookieName($state), $nonce);

        return $state;
    }
}
