<?php

namespace Tests;

use App\Service\Plans\NativeEntitlementManifest;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\DB;

abstract class TestCase extends BaseTestCase
{
    use CreatesApplication;
    use RefreshDatabase {
        refreshDatabase as refreshDatabaseInTransaction;
    }
    use TestHelpers;
    use TestHelpers\OAuthTestHelpers;

    /**
     * FORMY_TEST_AUTHORITY_GENERATION=1 runs Feature tests the way production
     * runs at native entitlement authority generation 1, which refuses an
     * entitlement write inside an outer transaction it cannot prove. The usual
     * wrapping transaction would trip that on every write, so each test gets
     * a freshly migrated in-memory database instead. It is slow; run it on
     * the directories you need (docs/development/mcp-generation-one-activation.mdx).
     */
    public static function atAuthorityGenerationOne(): bool
    {
        return getenv('FORMY_TEST_AUTHORITY_GENERATION') === '1';
    }

    public function refreshDatabase()
    {
        if (! self::atAuthorityGenerationOne()) {
            $this->refreshDatabaseInTransaction();

            return;
        }
        if (config('database.default') !== 'sqlite' || config('database.connections.sqlite.database') !== ':memory:') {
            throw new \RuntimeException('Generation 1 Feature runs require isolated in-memory SQLite.');
        }
        $this->artisan('migrate:fresh', ['--force' => true])->assertSuccessful();
    }

    protected function setUp(): void
    {
        parent::setUp();
        if (self::atAuthorityGenerationOne()) {
            config(['native-entitlements.authority_generation' => 1]);
            DB::table('native_entitlement_policy_state')->where('id', 1)->update([
                'config_fingerprint' => app(NativeEntitlementManifest::class)->fingerprint(),
            ]);
        }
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
