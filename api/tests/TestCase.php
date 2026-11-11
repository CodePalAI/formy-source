<?php

namespace Tests;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Routing\Middleware\ThrottleRequests;

abstract class TestCase extends BaseTestCase
{
    use CreatesApplication;
    use RefreshDatabase;
    use TestHelpers;
    use TestHelpers\OAuthTestHelpers;

    protected function setUp(): void
    {
        parent::setUp();
        // Pin the actor provider to JWT/Sanctum (`auth`) for the test suite so
        // existing helpers (`actingAsUser`, `actingAsProUser`) that login via
        // POST /login keep working even when the host container exports
        // `FORMY_ACTOR_PROVIDER=local` (dev local-actor mode).
        config(['formy.actor_provider' => 'auth']);
        // Pin the application + translator locale to `en` for every Feature
        // test. The upstream OpnForm Pest suite asserts on English copy
        // emitted by controllers, validators, and exception messages
        // (`assertJsonFragment(['message' => '...'])`, validator messages,
        // 2FA strings, etc.). Formy's Hebrew-first dashboard wraps response
        // copy in `__()` for runtime localization; tests deliberately stay
        // on `en` so they validate the canonical English source-of-truth
        // and remain stable across locale wiring changes. Keeping this pin
        // in the base TestCase avoids editing 141 assertions across 34
        // upstream test files (preserving parity with `upstream/main`).
        $this->app->setLocale('en');
        $this->app->setFallbackLocale('en');
        $this->withoutMiddleware(
            ThrottleRequests::class
        );
    }
}
