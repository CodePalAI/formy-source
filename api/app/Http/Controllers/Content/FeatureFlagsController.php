<?php

namespace App\Http\Controllers\Content;

use App\Http\Controllers\Controller;
use App\Integrations\OAuth\Apple\AppleClientSecret;
use App\Service\AI\GuestAiAvailability;
use App\Service\Forms\CaptchaConfig;
use App\Service\Plans\PlanPolicy;
use App\Service\Storage\TemporaryUploadService;
use Illuminate\Support\Facades\Cache;
use App\Services\Messaging\MessageDispatcher;

class FeatureFlagsController extends Controller
{
    public function index()
    {
        $isDashboardFullMode = (bool) config('formy.dashboard_full_mode', true);
        $allowPublicRegistration = (bool) config('formy.allow_public_registration', false);
        $managedMailTransport = (bool) config('formy.managed_mail_transport', false);
        $computedFieldsEnabled = (bool) config('formy.computed_fields', false);
        $aiFeaturesEnabled = filled(config('services.openai.api_key'));
        $guestAi = GuestAiAvailability::status();
        $upstreamV2 = collect(config('formy.upstream_v2', []))
            ->map(fn ($enabled) => (bool) $enabled)
            ->all();
        $pricingEnabled = pricing_enabled();
        $apiUploads = !TemporaryUploadService::usesDirectUploads();

        // Formy: env-derived configuration status for credentialed integrations.
        // Visibility of integration cards in the FE is decoupled from this — the
        // FE always renders the full registry and uses these booleans to disable
        // (with tooltip) cards whose admin-side credentials are missing.
        $integrationsConfigured = [
            'email' => true,
            'slack' => true,
            'discord' => true,
            'telegram' => !empty(config('services.telegram.bot_token')),
            'webhook' => true,
            'zapier' => (bool) config('services.zapier.enabled'),
            'n8n' => true,
            'activepieces' => true,
            'google_sheets' => !empty(config('services.google.client_id')) && !empty(config('services.google.client_secret')),
            // Same Google OAuth credentials as Sheets: without them there is no
            // account to connect, so the card would be a dead end.
            'google_drive' => !empty(config('services.google.client_id')) && !empty(config('services.google.client_secret')),
            // Morning credentials are per-workspace (an encrypted connection),
            // not env-level, so the card is always "configured" once the
            // deployment flag lets it render at all.
            'morning' => true,
        ];

        // Formy: Morning is the deployment kill switch for the fiscal-document
        // integration. It gates *visibility* of the card here; the server-side
        // registry (FormIntegration::getAllIntegrations) independently drops
        // the entry so a hand-rolled API call cannot configure it either.
        $morningEnabled = (bool) config('morning.enabled', false);
        // Formy: CashCow App Market. Drives the workspace settings tab; the store
        // side reads its own answer from the settings page's session.
        $cashcowEnabled = \App\Service\CashCow\CashCowAvailability::enabled();
        $googleDriveEnabled = (bool) config('google_drive.enabled', false);

        // Formy: whether each social sign-in button can be rendered at all.
        // Both halves of the credential pair are required, because Socialite
        // will happily build a redirect URL around a null client_id and send
        // the visitor to a provider error page instead of a consent screen.
        $googleAuthEnabled = !empty(config('services.google.client_id'))
            && !empty(config('services.google.client_secret'));
        $facebookAuthEnabled = !empty(config('services.facebook.client_id'))
            && !empty(config('services.facebook.client_secret'));
        // Apple has no static secret to check for: the button needs the
        // Services ID, team ID, key ID and a .p8 key that actually loads, from
        // which the client secret is signed at sign-in time.
        $appleAuthEnabled = app(AppleClientSecret::class)->configured();

        // Public site keys for every provider the API can verify. Consumed by
        // the register page, which has no form payload to carry them.
        $captchaSiteKeys = CaptchaConfig::siteKeys();

        // Resolved to plain booleans out here rather than passed as an object
        // into the cached closure: what gets cached should be data, not a
        // service whose answers could drift from the cached payload around it.
        // Both calls are side-effect free and make no network request.
        //
        // The log driver reports *false* here even though it accepts every
        // channel. This payload answers "can this deployment actually deliver
        // a message to a phone", and the log driver cannot — it writes to a
        // file. Since `log` is also the default when FORMY_MESSAGING_DRIVER is
        // unset, reporting it as available would tell a production deployment
        // with no credentials that WhatsApp works while nothing whatsoever is
        // sent. That is the precise failure the whole messaging design is
        // built to avoid, and it would be reported by the very endpoint the
        // editor trusts.
        $messagingDispatcher = MessageDispatcher::make();
        $messaging = [
            'sms' => $messagingDispatcher->canDeliver('sms'),
            'whatsapp' => $messagingDispatcher->canDeliver('whatsapp'),
            'provider' => $messagingDispatcher->providerName(),
            'providers' => [
                'sms' => $messagingDispatcher->providerName('sms'),
                'whatsapp' => $messagingDispatcher->providerName('whatsapp'),
            ],
        ];
        $integrationsConfigured['sms'] = $messaging['sms'];

        // Formy: the account mobile at sign-up, whether giving one earns the
        // WhatsApp welcome, and whether a number without WhatsApp would get it
        // by SMS instead. The register form, the phone step and the settings
        // page choose their field and notice from these values.
        $whatsappWelcome = app(\App\Services\Messaging\Welcome\WhatsappWelcome::class);
        $registrationAuth = [
            'registration_phone' => app(\App\Service\Auth\RegistrationPolicy::class)->phoneMode(),
            'whatsapp_welcome' => $whatsappWelcome->live(),
        ];
        $registrationAuth['welcome_sms_fallback'] = $registrationAuth['whatsapp_welcome'] && $whatsappWelcome->smsFallbackLive();

        // Formy: bake the "first user exists?" signal into the cache key so the
        // `setup_required` payload self-invalidates the instant the setup wizard
        // creates the admin. Previously we relied on a hand-maintained list of
        // suffixes in RegisterController::create() to call Cache::forget(), but
        // the key has since grown additional suffixes (`:icfg_*`) that the
        // forget list never learned about — leaving the stale `setup_required:
        // true` blob in cache for an hour and trapping fresh deploys on /setup
        // even after a successful registration. Encoding setup state in the key
        // makes the transition correct-by-construction.
        //
        // `setup_required` flips exactly once — when the first user (the admin)
        // is created during initial setup — and never reverts on a running
        // instance. Issuing `User::max('id')` on *every* request (outside the
        // Cache::remember below) turned a brief database blip — e.g. the weekly
        // RDS maintenance failover — into a 500 on this otherwise fully cached,
        // unauthenticated public endpoint (Sentry FORMY-PHP-5). So we cache the
        // positive result permanently the first time we observe it: after setup
        // completes this endpoint serves with zero database access and rides
        // through transient DB unavailability. While setup is still pending we
        // re-check each request so the flag flips the instant the wizard creates
        // the admin. (Only a full user wipe can make this stale; recover with
        // `php artisan cache:clear`.)
        $setupDone = (bool) Cache::get('formy:setup_done', false);
        if (! $setupDone) {
            $setupDone = (bool) \App\Models\User::max('id');
            if ($setupDone) {
                Cache::forever('formy:setup_done', true);
            }
        }
        $cacheKey = 'feature_flags';
        $cacheKey .= $apiUploads ? ':api_uploads' : ':post_uploads';
        $cacheKey .= $isDashboardFullMode ? '' : ':dfm_off';
        // Formy: include public-registration override in the cache key so
        // toggling the env var invalidates the cached payload immediately.
        $cacheKey .= $allowPublicRegistration ? ':apr_on' : '';
        $cacheKey .= $managedMailTransport ? ':mmt_on' : '';
        // Formy: include the integrations-configured map in the cache key so
        // toggling any service env var invalidates the cached payload cleanly.
        $cacheKey .= ':icfg_' . substr(sha1(json_encode($integrationsConfigured)), 0, 8);
        $cacheKey .= $setupDone ? ':setup_done' : ':setup_pending';
        // Formy: include computed-fields flag state in the cache key so
        // both toggles (on/off) invalidate payloads immediately and we never
        // re-serve pre-flag cache blobs that omitted `computed_fields`.
        // Appended last so existing prefix-based cache-key tests keep matching.
        $cacheKey .= $computedFieldsEnabled ? ':cf_on' : ':cf_off';
        $cacheKey .= $aiFeaturesEnabled ? ':ai_on' : ':ai_off';
        $cacheKey .= ':guest_ai_' . substr(sha1(json_encode($guestAi)), 0, 8);
        // Formy: billing/pricing is now Paddle-backed. Vary by the same
        // pricing_enabled() signal used by backend gates so old cached
        // Stripe-derived payloads cannot hide Pro upsells on cloud.
        $cacheKey .= $pricingEnabled ? ':billing_on' : ':billing_off';
        // Formy: vary by the Drive kill switch, or throwing it leaves the
        // previous answer served for an hour — which for a switch whose whole
        // job is stopping an incident is the same as not having one.
        $cacheKey .= $googleDriveEnabled ? ':gdrive_on' : ':gdrive_off';
        // Formy: vary on the social sign-in credentials for the same reason as
        // Stripe below — otherwise the deploy that finally configures Facebook
        // leaves the button hidden for up to an hour, which reads as the
        // feature simply not working.
        $cacheKey .= $googleAuthEnabled ? ':gauth_on' : ':gauth_off';
        $cacheKey .= $facebookAuthEnabled ? ':fbauth_on' : ':fbauth_off';
        $cacheKey .= $appleAuthEnabled ? ':appleauth_on' : ':appleauth_off';
        // Formy: bake a hash of the plan matrix into the cache key so that
        // tweaks to `config/plans.php` (e.g. swapping the Pro display price
        // or a Free quota) invalidate the cached feature-flags payload at
        // boot — preventing stale matrices from leaking to the FE while the
        // next request rebuilds the cache.
        $planMatrix = PlanPolicy::publicMatrix();
        $cacheKey .= ':plans_' . substr(sha1(json_encode($planMatrix)), 0, 8);
        $cacheKey .= ':uv2_' . substr(sha1(json_encode($upstreamV2)), 0, 8);
        // Without this, switching FORMY_MESSAGING_DRIVER to a live provider
        // would leave the builder telling owners WhatsApp is unconfigured for
        // up to an hour after the deploy that configured it.
        $cacheKey .= ':msg_' . substr(sha1(json_encode($messaging)), 0, 8);
        $cacheKey .= $morningEnabled ? ':morning_on' : ':morning_off';
        $cacheKey .= $cashcowEnabled ? ':cashcow_on' : ':cashcow_off';
        // Vary on the captcha site keys so configuring or rotating a key takes
        // effect on the next request instead of after the 1h TTL.
        $cacheKey .= ':captcha_' . substr(sha1(json_encode($captchaSiteKeys)), 0, 8);
        // Formy: vary on Stripe Connect so populating (or clearing) the payment
        // credentials takes effect on the next request. Without this the editor
        // would keep hiding the payment block for up to an hour after the
        // deploy that finally made it work.
        $paymentsEnabled = stripe_connect_enabled();
        $cacheKey .= $paymentsEnabled ? ':pay_on' : ':pay_off';
        // Vary on the phone mode and the welcome, so flipping either (the
        // safety valve included) takes effect on the next request.
        $cacheKey .= ':rp_' . $registrationAuth['registration_phone'] . ($registrationAuth['whatsapp_welcome'] ? ':ww_on' : ':ww_off')
            . ($registrationAuth['welcome_sms_fallback'] ? ':ws_on' : ':ws_off');

        // Formy: payments in forms through Cardcom. `cardcom` is the
        // install-wide launch (kill switch on and opened to customers); the
        // product reads each workspace's own `payments_state` instead, which
        // also covers staff and pilot workspaces before launch. The partner
        // signup link is published only as a real https URL: it exists only
        // once the partner agreement is signed. Appended last so existing
        // prefix-based cache-key tests keep matching.
        $cardcomFlags = [
            'cardcom' => \App\Service\Payments\PaymentsAvailability::launchedForCustomers(),
            'cardcom_partner_url' => self::cardcomPartnerUrl(),
            'cardcom_partner_benefit' => (bool) config('payments.cardcom.partner_benefit_confirmed', false),
        ];
        $cacheKey .= ':cardcom_' . substr(sha1(json_encode($cardcomFlags)), 0, 8);

        $featureFlags = Cache::remember($cacheKey, 3600, function () use ($isDashboardFullMode, $allowPublicRegistration, $managedMailTransport, $computedFieldsEnabled, $aiFeaturesEnabled, $guestAi, $upstreamV2, $integrationsConfigured, $setupDone, $planMatrix, $pricingEnabled, $morningEnabled, $cashcowEnabled, $googleDriveEnabled, $messaging, $captchaSiteKeys, $paymentsEnabled, $googleAuthEnabled, $facebookAuthEnabled, $appleAuthEnabled, $apiUploads, $registrationAuth, $cardcomFlags) {
            return [
                'self_hosted' => config('app.self_hosted', true),
                'setup_required' => config('app.self_hosted', true) && !$setupDone,
                'custom_domains' => config('custom-domains.enabled', false),
                'ai_features' => $aiFeaturesEnabled,
                // Anonymous AI remains unavailable until the separate
                // capability-based ownership flow is implemented.
                'guest_ai' => $guestAi,
                'version' => $this->getAppVersion(),

                // Legacy compatibility bit. MVP route-surface gating has been removed,
                'mvp_mode' => false,

                // Formy Phase 5: orthogonal dashboard-full-product flag. Lets the
                // Hebrew OpnForm-parity dashboard expose workspace creation,
                // account/workspace settings modals, trash, and full sidebar
                // entries without gating the backend route surface.
                'dashboard_full_mode' => $isDashboardFullMode,

                // Formy: when true, public registration is open even in
                // self-hosted mode. Drives /register routing, the login-page
                // sign-up link, and the homepage hero CTA on the FE; the API
                // RegisterController honors the same flag.
                'allow_public_registration' => $allowPublicRegistration,

                // Formy: `registration_phone` is off | optional | required
                // (RegistrationPolicy::phoneMode()); `whatsapp_welcome` says a
                // number given now really gets the WhatsApp tutorial, and
                // `welcome_sms_fallback` that a number without WhatsApp would
                // get it by SMS. Together they pick the notice under the field.
                'auth' => $registrationAuth,

                // When true, outbound mail shares the platform's provider, so a
                // tenant-supplied From address cannot be honored. The email
                // integration hides its sender-email field accordingly.
                'managed_mail_transport' => $managedMailTransport,

                // Formy Phase 5: gates server-authoritative computed field
                // evaluation. When false the resolver short-circuits and
                // computed values are never written into submissions.
                'computed_fields' => $computedFieldsEnabled,

                // Repeatable field groups ("רשימת פריטים"): one field a
                // respondent can add several entries to in a single fill.
                // The editor uses this to drop the block from the palette so
                // a deployment without it never offers a field that cannot
                // be saved. Entitlement per workspace is separate and lives
                // in `workspace.features.repeatable_groups`.
                'repeatable_groups' => (bool) config('formy.repeatable_groups.enabled', true),

                // Imported V2 product code remains individually gated until
                // its Formy-specific rollout is complete.
                'upstream_v2' => $upstreamV2,

                'billing' => [
                    'enabled' => $pricingEnabled,
                    'appsumo' => !empty(config('services.appsumo.api_key')) && !empty(config('services.appsumo.api_secret')),
                    'stripe_publishable_key' => config('services.stripe.key'),
                ],

                // Formy: the form payment block (Stripe Connect), which is a
                // different product surface from `billing` above — that is
                // Paddle, charging customers for Formy. This charges a form's
                // respondents on the form owner's behalf, and is off until all
                // four Stripe credentials exist. The FE uses it to drop the
                // block from the editor palette and to keep the marketing page
                // for it out of the site, so nothing offers a capability the
                // deployment cannot honour.
                'payments' => [
                    'enabled' => $paymentsEnabled,
                    ...$cardcomFlags,
                ],
                'storage' => [
                    'local' => $apiUploads,
                    's3' => config('filesystems.default') !== 'local',
                ],
                'services' => [
                    'unsplash' => !empty(config('services.unsplash.access_key')),
                    'google' => [
                        'fonts' => !empty(config('services.google.fonts_api_key')),
                        'auth' => $googleAuthEnabled,
                        'client_id' => config('services.google.client_id'),
                    ],
                    // Facebook sign-in. No client_id is published: unlike
                    // Google One Tap, nothing on the client talks to Meta
                    // directly — the whole handshake is server-side, so the
                    // browser only needs to know whether to draw the button.
                    'facebook' => [
                        'auth' => $facebookAuthEnabled,
                    ],
                    // Sign in with Apple. Server-side end to end like
                    // Facebook, so nothing but whether to draw the button.
                    'apple' => [
                        'auth' => $appleAuthEnabled,
                    ],
                    'telegram' => [
                        'bot_id' => $this->extractTelegramBotId()
                    ],
                    // Registration's captcha needs a site key before the user
                    // has a form (or a session) to carry one. FormResource
                    // serves these for public forms; the register page has no
                    // such payload, so it reads them from here. Serving the
                    // API's own keys keeps both halves in sync — a deployment
                    // that configured the API but not the client's NUXT_PUBLIC_*
                    // env used to render no widget while RegisterController
                    // kept demanding a token, blocking every sign-up.
                    // Site keys are public by design; secrets never appear here.
                    'captcha_site_keys' => $captchaSiteKeys,
                ],
                'integrations' => [
                    'email' => true,
                    'slack' => true,
                    'discord' => true,
                    'telegram' => true,
                    'webhook' => true,
                    // Zapier has no per-workspace credential: `ZAPIER_ENABLED`
                    // is the entire switch, so "configured" and "enabled" are
                    // necessarily the same value. Reading the one already
                    // computed above keeps them from drifting apart.
                    //
                    // It gates *visibility*, not just clickability, because a
                    // permanently disabled card is worse than no card — it
                    // advertises an integration the install cannot deliver and
                    // invites a support ticket per curious owner. The registry
                    // (`integrations.json` -> `deployment_flag`) drops the entry
                    // server-side for the same reason, so a hand-rolled API call
                    // cannot configure what the UI refuses to offer.
                    'zapier' => $integrationsConfigured['zapier'],
                    'n8n' => true,
                    'activepieces' => true,
                    'google_sheets' => true,
                    // Same reasoning as Zapier above: the kill switch gates
                    // *visibility*, because a card that cannot deliver is worse
                    // than no card. The registry already drops the entry
                    // server-side, so an integration created before the switch
                    // was thrown stops running — but without this the builder
                    // still offered it, which is the one thing the switch is
                    // supposed to prevent.
                    'google_drive' => $googleDriveEnabled,
                    'morning' => $morningEnabled,
                    'cashcow' => $cashcowEnabled,
                ],
                // Formy: per-integration configuration status. The FE uses this
                // to disable (with tooltip) cards whose service credentials
                // are missing instead of hiding them. Decoupling visibility
                // from configurability matches OpnForm's UX intent and keeps
                // the registry discoverable for self-hosters.
                'integrations_configured' => $integrationsConfigured,
                'custom_code' => [
                    'enable_self_hosted' => \App\Service\Forms\FormCustomDomainPolicy::selfHostedRunsCustomCode(),
                ],
                'oidc' => [
                    'available' => false,
                    'forced' => false,
                    'settings_enabled' => false,
                    'provider' => null,
                ],
                // Formy: which non-email delivery channels this deployment can
                // actually use. Follows the same principle as
                // `integrations_configured`: the builder shows the channel and
                // explains that it needs configuring, rather than hiding it and
                // leaving the owner to wonder why a competitor has WhatsApp and
                // we appear not to.
                'messaging' => $messaging,
                // Formy: public-facing plan matrix (limits, feature gates,
                // ILS display prices). Single source of truth shared with
                // the backend enforcement layer via `PlanPolicy`. The FE
                // landing/pricing/UpgradeBanner/ProTag surfaces should read
                // numbers from here instead of duplicating them in
                // `useLandingContent.js`.
                'plans' => $planMatrix,
            ];
        });

        return response()->json($featureFlags);
    }

    /**
     * Get the application version from Docker environment or fallback
     */
    private function getAppVersion(): ?string
    {
        // Only return version for self-hosted installations
        if (!config('app.self_hosted', true)) {
            return null;
        }

        return config('app.docker_version');
    }

    /**
     * Extract bot ID from Telegram bot token
     */
    private function extractTelegramBotId(): string|false
    {
        $botToken = config('services.telegram.bot_token');

        if (empty($botToken)) {
            return false;
        }

        // Bot token format: 1234567890:ABCdefGHIjklMNOpqrsTUVwxyz
        // Extract the bot ID (everything before the colon)
        $parts = explode(':', $botToken);

        return $parts[0] ?? false;
    }

    /** Cardcom's partner signup link, or null unless it is an https URL. */
    private static function cardcomPartnerUrl(): ?string
    {
        $url = trim((string) config('payments.cardcom.partner_url', ''));

        if ($url === '' || filter_var($url, FILTER_VALIDATE_URL) === false
            || strtolower((string) parse_url($url, PHP_URL_SCHEME)) !== 'https') {
            return null;
        }

        return $url;
    }
}
