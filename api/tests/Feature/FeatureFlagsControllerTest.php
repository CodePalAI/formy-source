<?php

use App\Http\Controllers\Content\FeatureFlagsController;
use App\Service\AI\GuestAiAvailability;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Config;

it('returns feature flags', function () {
    // Arrange
    Cache::flush();
    Config::set('formy.mvp_mode', false);
    Config::set('app.self_hosted', false);
    Config::set('custom-domains.enabled', true);
    Config::set('cashier.api_key', 'paddle_key');
    Config::set('services.stripe.key', 'stripe_key');
    Config::set('services.stripe.secret', 'stripe_secret');
    Config::set('services.appsumo.api_key', 'appsumo_key');
    Config::set('services.appsumo.api_secret', 'appsumo_secret');
    Config::set('filesystems.default', 's3');
    Config::set('services.openai.api_key', 'openai_key');
    Config::set('services.unsplash.access_key', 'unsplash_key');
    Config::set('services.google.fonts_api_key', 'google_fonts_key');
    Config::set('services.google.client_id', 'google_client_id');
    Config::set('services.google.client_secret', 'google_client_secret');
    Config::set('services.zapier.enabled', true);
    Config::set('services.telegram.bot_token', '123456:abcdef');

    // Act
    $response = $this->getJson(route('content.feature-flags'));

    // Assert
    $response->assertStatus(200)
        ->assertJson([
            'self_hosted' => false,
            'custom_domains' => true,
            'ai_features' => true,
            'guest_ai' => [
                'enabled' => false,
                'reason' => 'disabled',
            ],
            'mvp_mode' => false,
            'billing' => [
                'enabled' => true,
                'appsumo' => true,
            ],
            'storage' => [
                'local' => false,
                's3' => true,
            ],
            'services' => [
                'unsplash' => true,
                'google' => [
                    'fonts' => true,
                    'auth' => true,
                ],
            ],
            'integrations' => [
                'email' => true,
                'slack' => true,
                'discord' => true,
                'telegram' => true,
                'webhook' => true,
                'zapier' => true,
                'n8n' => true,
                'activepieces' => true,
                'google_sheets' => true,
            ],
            'integrations_configured' => [
                'email' => true,
                'slack' => true,
                'discord' => true,
                'telegram' => true,
                'webhook' => true,
                'zapier' => true,
                'n8n' => true,
                'activepieces' => true,
                'google_sheets' => true,
            ],
        ]);
});

it('keeps guest AI disabled when deployment intent is off', function () {
    Cache::flush();
    Config::set('formy.guest_ai.enabled', false);
    Config::set('services.openai.api_key', 'openai_key');

    expect(GuestAiAvailability::isAvailable())->toBeFalse();

    $this->getJson(route('content.feature-flags'))
        ->assertSuccessful()
        ->assertJsonPath('guest_ai.enabled', false)
        ->assertJsonPath('guest_ai.reason', 'disabled');
});

it('opens guest AI once deployed, only with a CAPTCHA it can verify and draw', function () {
    Cache::flush();
    Config::set('formy.guest_ai.enabled', true);
    Config::set('services.openai.api_key', 'openai_key');
    Config::set('services.re_captcha.secret_key', null);

    expect(GuestAiAvailability::deploymentEnabled())->toBeTrue()
        ->and(GuestAiAvailability::providerConfigured())->toBeTrue()
        ->and(GuestAiAvailability::productReady())->toBeTrue()
        ->and(GuestAiAvailability::isAvailable())->toBeFalse();

    $this->getJson(route('content.feature-flags'))
        ->assertSuccessful()
        ->assertJsonPath('guest_ai.enabled', false)
        ->assertJsonPath('guest_ai.reason', 'captcha_unavailable');

    Cache::flush();
    Config::set('services.re_captcha.secret_key', 'captcha-secret');
    Config::set('services.re_captcha.site_key', 'captcha-site');

    expect(GuestAiAvailability::isAvailable())->toBeTrue();
    $this->getJson(route('content.feature-flags'))
        ->assertSuccessful()
        ->assertJsonPath('guest_ai.enabled', true)
        ->assertJsonPath('guest_ai.reason', null);
});

it('reports a missing AI provider without weakening the guest readiness gate', function () {
    Cache::flush();
    Config::set('formy.guest_ai.enabled', true);
    Config::set('services.openai.api_key', null);

    $this->getJson(route('content.feature-flags'))
        ->assertSuccessful()
        ->assertJsonPath('ai_features', false)
        ->assertJsonPath('guest_ai.enabled', false)
        ->assertJsonPath('guest_ai.reason', 'provider_unavailable');
});

it('uses Paddle pricing config rather than Stripe form-payment config for subscription billing', function () {
    Cache::flush();
    Config::set('cashier.api_key', null);
    Config::set('services.stripe.key', 'stripe_key');
    Config::set('services.stripe.secret', 'stripe_secret');

    $response = $this->getJson(route('content.feature-flags'));

    $response->assertStatus(200)
        ->assertJson([
            'billing' => [
                'enabled' => false,
                'stripe_publishable_key' => 'stripe_key',
            ],
        ]);

    Cache::flush();
    Config::set('cashier.api_key', 'paddle_key');

    $response = $this->getJson(route('content.feature-flags'));

    $response->assertStatus(200)
        ->assertJson([
            'billing' => [
                'enabled' => true,
            ],
        ]);
});

it('caches feature flags', function () {
    // Arrange
    Config::set('formy.mvp_mode', false);
    Config::set('formy.allow_public_registration', false);
    // The controller reads a cached setup_done flag before remember(); stub it
    // so this cache-key mock tolerates that lookup without a real DB hit.
    Cache::shouldReceive('get')->andReturn(true);
    Cache::shouldReceive('remember')
        ->once()
        ->withArgs(function ($key, $ttl, $callback) {
            return is_string($key)
                && str_starts_with($key, 'feature_flags:api_uploads:icfg_')
                && $ttl === 3600
                && is_callable($callback);
        })
        ->andReturn(['some' => 'data']);

    // Act
    $controller = new FeatureFlagsController();
    $response = $controller->index();

    // Assert
    $this->assertEquals(['some' => 'data'], $response->getData(true));
});

it('keeps full-product flags enabled when legacy mvp flag is true', function () {
    // The legacy config key may still be present in env files, but it no longer
    // suppresses integrations or billing. OIDC stays disabled because Formy
    // does not ship OpnForm Enterprise SSO code.
    Cache::flush();
    Config::set('formy.mvp_mode', true);
    Config::set('cashier.api_key', 'paddle_key');
    Config::set('services.stripe.key', 'stripe_key');
    Config::set('services.stripe.secret', 'stripe_secret');
    Config::set('services.openai.api_key', 'openai_key');
    Config::set('services.unsplash.access_key', 'unsplash_key');
    Config::set('services.zapier.enabled', true);
    Config::set('services.google.client_id', 'google_client_id');
    Config::set('services.google.client_secret', 'google_client_secret');

    $response = $this->getJson(route('content.feature-flags'));

    $response->assertStatus(200)
        ->assertJson([
            'mvp_mode' => false,
            'ai_features' => true,
            'billing' => [
                'enabled' => true,
                'appsumo' => false,
                'stripe_publishable_key' => 'stripe_key',
            ],
            'services' => [
                'unsplash' => true,
                'google' => [
                    'auth' => true,
                    'client_id' => 'google_client_id',
                ],
            ],
            'integrations' => [
                'email' => true,
                'slack' => true,
                'discord' => true,
                'telegram' => true,
                'webhook' => true,
                'zapier' => true,
                'n8n' => true,
                'activepieces' => true,
                'google_sheets' => true,
            ],
            'integrations_configured' => [
                'zapier' => true,
                'google_sheets' => true,
                'telegram' => false,
            ],
            'oidc' => [
                'available' => false,
                'forced' => false,
                'settings_enabled' => false,
                'provider' => null,
            ],
        ]);
});

it('always uses the canonical cache key when legacy mvp flag is true', function () {
    Config::set('formy.mvp_mode', true);
    Config::set('formy.allow_public_registration', false);
    // Tolerate the setup_done cache read the controller performs before remember().
    Cache::shouldReceive('get')->andReturn(true);
    Cache::shouldReceive('remember')
        ->once()
        ->withArgs(function ($key, $ttl, $callback) {
            return is_string($key)
                && str_starts_with($key, 'feature_flags:api_uploads:icfg_')
                && $ttl === 3600
                && is_callable($callback);
        })
        ->andReturn(['mvp' => false]);

    $controller = new FeatureFlagsController();
    $response = $controller->index();

    $this->assertEquals(['mvp' => false], $response->getData(true));
});

it('exposes dashboard_full_mode defaulting to true', function () {
    // Phase 5 seam: the dashboard-scoped full-product flag must be surfaced
    // so the Hebrew dashboard can gate sidebar/settings/trash independently.
    Cache::flush();
    Config::set('formy.mvp_mode', true);
    // Explicitly omit `formy.dashboard_full_mode` → fall through to config default.
    Config::set('formy.dashboard_full_mode', true);

    $response = $this->getJson(route('content.feature-flags'));

    $response->assertStatus(200)
        ->assertJson([
            'mvp_mode' => false,
            'dashboard_full_mode' => true,
        ]);
});

it('respects an explicit dashboard_full_mode=false override', function () {
    Cache::flush();
    Config::set('formy.mvp_mode', true);
    Config::set('formy.dashboard_full_mode', false);

    $response = $this->getJson(route('content.feature-flags'));

    $response->assertStatus(200)
        ->assertJson([
            'mvp_mode' => false,
            'dashboard_full_mode' => false,
        ]);
});

it('uses a distinct cache key when dashboard_full_mode is disabled', function () {
    // Cache key must vary by dashboard_full_mode too, otherwise toggling
    // the flag between requests would serve stale flags.
    Config::set('formy.mvp_mode', true);
    Config::set('formy.dashboard_full_mode', false);
    Config::set('formy.allow_public_registration', false);

    // Tolerate the setup_done cache read the controller performs before remember().
    Cache::shouldReceive('get')->andReturn(true);
    Cache::shouldReceive('remember')
        ->once()
        ->withArgs(function ($key, $ttl, $callback) {
            return is_string($key)
                && str_starts_with($key, 'feature_flags:api_uploads:dfm_off:icfg_')
                && $ttl === 3600
                && is_callable($callback);
        })
        ->andReturn(['dfm' => 'off']);

    $controller = new FeatureFlagsController();
    $response = $controller->index();

    $this->assertEquals(['dfm' => 'off'], $response->getData(true));
});

it('uses a distinct cache key when allow_public_registration is enabled', function () {
    // Formy: cache key must vary by allow_public_registration so toggling
    // the env var invalidates cached payloads instead of serving stale flags.
    Config::set('formy.mvp_mode', true);
    Config::set('formy.dashboard_full_mode', true);
    Config::set('formy.allow_public_registration', true);

    // Tolerate the setup_done cache read the controller performs before remember().
    Cache::shouldReceive('get')->andReturn(true);
    Cache::shouldReceive('remember')
        ->once()
        ->withArgs(function ($key, $ttl, $callback) {
            return is_string($key)
                && str_starts_with($key, 'feature_flags:api_uploads:apr_on:icfg_')
                && $ttl === 3600
                && is_callable($callback);
        })
        ->andReturn(['apr' => 'on']);

    $controller = new FeatureFlagsController();
    $response = $controller->index();

    $this->assertEquals(['apr' => 'on'], $response->getData(true));
});

it('surfaces allow_public_registration in the payload', function () {
    Cache::flush();
    Config::set('formy.allow_public_registration', true);

    $response = $this->getJson(route('content.feature-flags'));

    $response->assertStatus(200)
        ->assertJson([
            'allow_public_registration' => true,
        ]);
});

it('uses distinct cache key suffixes for computed_fields on/off states', function () {
    Config::set('formy.computed_fields', false);

    // Tolerate the setup_done cache read the controller performs before remember().
    Cache::shouldReceive('get')->andReturn(true);

    $offKey = null;
    Cache::shouldReceive('remember')
        ->once()
        ->withArgs(function ($key, $ttl, $callback) use (&$offKey) {
            $offKey = $key;
            return is_string($key)
                && str_contains($key, ':cf_off')
                && $ttl === 3600
                && is_callable($callback);
        })
        ->andReturn(['computed_fields' => false]);

    (new FeatureFlagsController())->index();

    Config::set('formy.computed_fields', true);

    $onKey = null;
    Cache::shouldReceive('remember')
        ->once()
        ->withArgs(function ($key, $ttl, $callback) use (&$onKey) {
            $onKey = $key;
            return is_string($key)
                && str_contains($key, ':cf_on')
                && $ttl === 3600
                && is_callable($callback);
        })
        ->andReturn(['computed_fields' => true]);

    (new FeatureFlagsController())->index();

    $this->assertNotSame($offKey, $onKey);
});

it('keeps credentialed integrations visible while integrations_configured tracks env credentials', function () {
    // Formy: visibility (integrations.*) is decoupled from configurability
    // (integrations_configured.*). The FE always renders the registry; admins
    // wire env credentials to flip individual cards from disabled to clickable.
    //
    // Zapier is the deliberate exception and is asserted separately below: it
    // has no per-workspace credential to wire, so a disabled card could never
    // become clickable and is hidden outright instead.
    Cache::flush();
    Config::set('services.zapier.enabled', false);
    Config::set('services.telegram.bot_token', '');
    Config::set('services.google.client_id', '');
    Config::set('services.google.client_secret', '');

    $response = $this->getJson(route('content.feature-flags'));

    $response->assertStatus(200)
        ->assertJson([
            'integrations' => [
                'email' => true,
                'slack' => true,
                'discord' => true,
                'telegram' => true,
                'webhook' => true,
                'n8n' => true,
                'activepieces' => true,
                'google_sheets' => true,
            ],
            'integrations_configured' => [
                'email' => true,
                'slack' => true,
                'discord' => true,
                'telegram' => false,
                'webhook' => true,
                'zapier' => false,
                'n8n' => true,
                'activepieces' => true,
                'google_sheets' => false,
            ],
        ]);
});

it('hides the zapier card entirely when the deployment flag is off', function () {
    // ZAPIER_ENABLED is the whole switch — there is no per-workspace credential
    // an owner could supply to make a disabled card work. A permanently
    // un-clickable card only advertises something the install cannot deliver,
    // so visibility tracks the flag rather than staying pinned true.
    Cache::flush();
    Config::set('services.zapier.enabled', false);

    $this->getJson(route('content.feature-flags'))
        ->assertStatus(200)
        ->assertJsonPath('integrations.zapier', false)
        ->assertJsonPath('integrations_configured.zapier', false);
});

it('shows the zapier card once the deployment flag is on', function () {
    Cache::flush();
    Config::set('services.zapier.enabled', true);

    $this->getJson(route('content.feature-flags'))
        ->assertStatus(200)
        ->assertJsonPath('integrations.zapier', true)
        ->assertJsonPath('integrations_configured.zapier', true);
});

it('uses a distinct cache key suffix when integration env credentials change', function () {
    // Toggling, e.g., TELEGRAM_BOT_TOKEN must invalidate the cached payload
    // so the FE sees the new integrations_configured map without manual flush.
    Config::set('formy.mvp_mode', true);
    Config::set('formy.dashboard_full_mode', true);
    Config::set('formy.allow_public_registration', false);
    Config::set('services.telegram.bot_token', '');
    Config::set('services.zapier.enabled', false);
    Config::set('services.google.client_id', '');
    Config::set('services.google.client_secret', '');

    // Tolerate the setup_done cache read the controller performs before remember().
    Cache::shouldReceive('get')->andReturn(true);

    $unconfiguredKey = null;
    Cache::shouldReceive('remember')
        ->once()
        ->withArgs(function ($key, $ttl, $callback) use (&$unconfiguredKey) {
            $unconfiguredKey = $key;
            return is_string($key)
                && str_starts_with($key, 'feature_flags:api_uploads:icfg_')
                && $ttl === 3600
                && is_callable($callback);
        })
        ->andReturn([]);

    (new FeatureFlagsController())->index();

    // Flip telegram to configured: cache suffix must change.
    Config::set('services.telegram.bot_token', '123456:abcdef');

    $configuredKey = null;
    Cache::shouldReceive('remember')
        ->once()
        ->withArgs(function ($key, $ttl, $callback) use (&$configuredKey) {
            $configuredKey = $key;
            return is_string($key)
                && str_starts_with($key, 'feature_flags:api_uploads:icfg_')
                && $ttl === 3600
                && is_callable($callback);
        })
        ->andReturn([]);

    (new FeatureFlagsController())->index();

    $this->assertNotSame($unconfiguredKey, $configuredKey);
});

it('keeps imported V2 features off by default and invalidates cache per flag state', function () {
    Cache::flush();
    Config::set('formy.upstream_v2', [
        'input_masks' => false,
        'select_option_images' => false,
        'sdk_bridge' => false,
        'auto_next' => false,
        'overlay_scrollbars' => false,
    ]);

    $this->getJson(route('content.feature-flags'))
        ->assertSuccessful()
        ->assertJsonPath('upstream_v2.input_masks', false)
        ->assertJsonPath('upstream_v2.select_option_images', false)
        ->assertJsonPath('upstream_v2.sdk_bridge', false)
        ->assertJsonPath('upstream_v2.auto_next', false)
        ->assertJsonPath('upstream_v2.overlay_scrollbars', false);

    // Do not flush. The changed flag must produce a different cache key while
    // every unrelated feature remains disabled.
    Config::set('formy.upstream_v2.input_masks', true);

    $this->getJson(route('content.feature-flags'))
        ->assertSuccessful()
        ->assertJsonPath('upstream_v2.input_masks', true)
        ->assertJsonPath('upstream_v2.select_option_images', false)
        ->assertJsonPath('upstream_v2.sdk_bridge', false)
        ->assertJsonPath('upstream_v2.auto_next', false)
        ->assertJsonPath('upstream_v2.overlay_scrollbars', false);
});

// Sign-up's captcha has no form payload to carry a site key, so it reads one
// from here. Production once enforced the captcha with an empty client-side
// key: the widget never rendered, yet every registration was rejected for a
// missing token. These lock the two halves together.
it('serves the site key of every captcha provider the api can verify', function () {
    Cache::flush();
    Config::set('services.re_captcha.secret_key', 'secret');
    Config::set('services.re_captcha.site_key', 'public-site-key');

    $this->getJson(route('content.feature-flags'))
        ->assertSuccessful()
        ->assertJsonPath('services.captcha_site_keys.recaptcha', 'public-site-key');
});

it('never leaks a captcha secret key', function () {
    Cache::flush();
    Config::set('services.re_captcha.secret_key', 'super-secret');
    Config::set('services.re_captcha.site_key', 'public-site-key');

    $response = $this->getJson(route('content.feature-flags'))->assertSuccessful();

    expect($response->getContent())->not->toContain('super-secret');
});

it('omits captcha site keys when no provider is verifiable', function () {
    Cache::flush();
    Config::set('services.re_captcha.secret_key', null);
    Config::set('services.re_captcha.site_key', 'public-site-key');
    Config::set('services.h_captcha.secret_key', null);

    $this->getJson(route('content.feature-flags'))
        ->assertSuccessful()
        ->assertJsonPath('services.captcha_site_keys', []);
});

it('reflects a rotated captcha site key without waiting for the cache to expire', function () {
    Cache::flush();
    Config::set('services.re_captcha.secret_key', 'secret');
    Config::set('services.re_captcha.site_key', 'old-key');

    $this->getJson(route('content.feature-flags'))
        ->assertJsonPath('services.captcha_site_keys.recaptcha', 'old-key');

    Config::set('services.re_captcha.site_key', 'new-key');

    $this->getJson(route('content.feature-flags'))
        ->assertJsonPath('services.captcha_site_keys.recaptcha', 'new-key');
});

/**
 * Social sign-in buttons are drawn from this payload, so a wrong answer here
 * is either a button that goes nowhere or a feature that silently never ships.
 */
it('advertises Facebook sign-in only once both credentials exist', function () {
    Cache::flush();
    Config::set('services.facebook.client_id', 'fb-app-id');
    Config::set('services.facebook.client_secret', null);

    $this->getJson(route('content.feature-flags'))
        ->assertSuccessful()
        ->assertJsonPath('services.facebook.auth', false);

    Config::set('services.facebook.client_secret', 'fb-app-secret');

    $this->getJson(route('content.feature-flags'))
        ->assertSuccessful()
        ->assertJsonPath('services.facebook.auth', true);
});

/**
 * The payload is cached for an hour. Without the credentials in the cache key,
 * the deploy that finally configures Facebook leaves the button hidden until
 * the cache expires — which reads to everyone as the feature not working.
 */
it('lights up Facebook sign-in without waiting for the cache to expire', function () {
    Cache::flush();
    Config::set('services.facebook.client_id', null);
    Config::set('services.facebook.client_secret', null);

    $this->getJson(route('content.feature-flags'))
        ->assertJsonPath('services.facebook.auth', false);

    Config::set('services.facebook.client_id', 'fb-app-id');
    Config::set('services.facebook.client_secret', 'fb-app-secret');

    $this->getJson(route('content.feature-flags'))
        ->assertJsonPath('services.facebook.auth', true);
});

it('never publishes the Facebook app secret', function () {
    Cache::flush();
    Config::set('services.facebook.client_id', 'fb-app-id');
    Config::set('services.facebook.client_secret', 'fb-super-secret');

    $response = $this->getJson(route('content.feature-flags'))->assertSuccessful();

    expect($response->getContent())->not->toContain('fb-super-secret')
        // Unlike Google One Tap, nothing in the browser talks to Meta directly,
        // so even the public app ID has no reason to be here.
        ->and($response->getContent())->not->toContain('fb-app-id');
});
