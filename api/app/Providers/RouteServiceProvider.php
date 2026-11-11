<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Foundation\Support\Providers\RouteServiceProvider as ServiceProvider;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Route;

class RouteServiceProvider extends ServiceProvider
{
    /**
     * The path to the "home" route for your application.
     *
     * This is used by Laravel authentication to redirect users after login.
     *
     * @var string
     */
    public const HOME = '/home';

    /**
     * Define your route model bindings, pattern filters, etc.
     *
     * @return void
     */
    public function boot()
    {
        $this->configureRateLimiting();
        $this->registerGlobalRouteParamConstraints();

        $this->routes(function () {
            Route::middleware('api')
                ->namespace($this->namespace)
                ->group(base_path('routes/api.php'));

            Route::middleware('api-external')
                ->namespace($this->namespace)
                ->group(base_path('routes/api-external.php'));
        });
    }

    /**
     * Configure the rate limiters for the application.
     *
     * @return void
     */
    protected function configureRateLimiting()
    {
        foreach (['contexts', 'events', 'replay'] as $scope) {
            RateLimiter::for('journey-' . $scope, function (Request $request) use ($scope) {
                return Limit::perMinute((int) config('journey.throttle.' . $scope))
                    ->by('journey:' . $scope . ':' . ($request->user()?->id ?: $request->ip()));
            });
        }

        RateLimiter::for('api', function (Request $request) {
            return Limit::perMinute(60)->by($request->user()?->id ?: $request->ip());
        });

        RateLimiter::for('formy.api', function (Request $request) {
            $user = $request->user();
            $identifier = $user ? 'user:' . $user->getAuthIdentifier() : 'ip:' . $request->ip();
            $profile = $user ? 'authenticated' : 'guest';
            $method = $request->isMethod('HEAD') ? 'GET' : $request->method();
            // Use the route template, not caller-controlled IDs, slugs or query strings.
            $endpoint = $method . ':' . ($request->route()?->uri() ?? 'unmatched');

            if ($request->route()?->getName() === 'forms.answer') {
                // Background work must never spend the final submission's allowance.
                $endpoint .= ':' . ($request->isAttemptingPrecognition()
                    ? 'validation'
                    : ($request->boolean('is_partial') ? 'draft' : 'submit'));
            }

            return Limit::perMinute(max(1, (int) config('formy.throttle.api_' . $profile . '_per_minute', 600)))
                ->by($endpoint . ':' . $identifier);
        });

        RateLimiter::for('formy.admin', function (Request $request) {
            $user = $request->user();

            return Limit::perMinute(max(1, (int) config('formy.throttle.admin_per_minute', 600)))
                ->by($user ? 'user:' . $user->getAuthIdentifier() : 'ip:' . $request->ip());
        });

        RateLimiter::for('formy.evidence.public', function (Request $request) {
            $route = $request->route()?->getName();
            $limit = $route === 'evidence.copies.email' ? 3 : 60;

            return Limit::perMinute($limit)->by(($route ?? 'evidence.public') . ':' . $request->ip());
        });

        RateLimiter::for('export', function (Request $request) {
            return Limit::perMinute(10)->by($request->user()?->id ?: $request->ip());
        });

        /*
         * Password reset requests.
         *
         * The endpoint answers identically whether or not the address is
         * registered, so this is no longer about enumeration -- it is about not
         * letting anyone use us as a mail cannon aimed at somebody's inbox, and
         * not letting a script burn queue workers.
         *
         * The per-address ceiling is the one that protects a person. The per-IP
         * ceilings are deliberately roomy for the hour: Israeli mobile carriers
         * put large numbers of subscribers behind one address, and locking a
         * legitimately locked-out user out of the *recovery* flow as well is the
         * worst failure this endpoint has. The per-minute burst limit is what
         * actually stops a script.
         */
        RateLimiter::for('password-reset', function (Request $request) {
            $requestedEmail = $request->input('email');
            $email = is_string($requestedEmail) ? strtolower(trim($requestedEmail)) : '';
            $emailKey = hash('sha256', $email !== '' ? $email : 'unknown');

            $tooManyForAddress = fn (Request $request, array $headers) => response()->json([
                'message' => trans('passwords.reset_throttled_email'),
            ], 429, $headers);

            $tooManyFromHere = fn (Request $request, array $headers) => response()->json([
                'message' => trans('passwords.reset_throttled_ip'),
            ], 429, $headers);

            return [
                Limit::perMinute(5)->by('password-reset:minute:ip:' . $request->ip())
                    ->response($tooManyFromHere),
                Limit::perHour(60)->by('password-reset:hour:ip:' . $request->ip())
                    ->response($tooManyFromHere),
                Limit::perHour(5)->by('password-reset:hour:email:' . $emailKey)
                    ->response($tooManyForAddress),
            ];
        });

        /*
         * Importing an archive of paper forms.
         *
         * The single-document upload is capped at three a minute, which is
         * right for a flow where a person reads each transcription before
         * continuing. An archive migration is the opposite case: the whole
         * point is that nobody is reading anything, and at three a minute six
         * hundred forms take three and a half hours of babysitting a browser
         * tab. Each request carries up to twenty documents, so this clears an
         * archive in a few minutes while still bounding the work one account
         * can put on the queue.
         */
        RateLimiter::for('ai-import-documents', function (Request $request) {
            return Limit::perMinute(12)->by($request->user()?->id ?: $request->ip());
        });

        /*
         * The no-signup converter. Every upload attempt counts against a short
         * burst limit per network, accepted or not: the daily per-device and
         * per-IP limits (GuestAiLimits) count only accepted conversions, and
         * this is what stops a script from hammering the CAPTCHA and the file
         * checks in between. Polling the result is its own, roomier budget.
         */
        RateLimiter::for('formy.guest-ai.generate', function (Request $request) {
            return Limit::perMinutes(
                max(1, (int) config('formy.guest_ai.burst_minutes', 10)),
                max(1, (int) config('formy.guest_ai.per_ip_burst', 3)),
            )
                ->by('guest-ai:burst:' . \App\Service\AI\Guest\GuestAiIdentity::ipKey((string) $request->ip()))
                ->response(fn (Request $request, array $headers) => response()->json([
                    'message' => trans('messages.guest_ai.burst'),
                    'reason' => 'burst_limit',
                ], 429, $headers));
        });

        RateLimiter::for('formy.guest-ai.read', function (Request $request) {
            return Limit::perMinute(60)
                ->by('guest-ai:read:' . \App\Service\AI\Guest\GuestAiIdentity::ipKey((string) $request->ip()));
        });

        RateLimiter::for('export-status', function (Request $request) {
            return Limit::perMinute(180)->by($request->user()?->id ?: $request->ip());
        });

        /*
         * Audit beacon. A single-page app fires one of these per navigation,
         * so the ceiling has to clear an operator clicking quickly through the
         * console while still capping a script. Keyed by user when we have
         * one, so a busy office behind one NAT cannot throttle itself.
         */
        RateLimiter::for('audit-tracking', function (Request $request) {
            $perMinute = max(1, (int) config('audit.tracking.rate_limit', 120));

            return Limit::perMinute($perMinute)
                ->by('audit-tracking:' . ($request->user()?->id ?: $request->ip()))
                // The beacon is fire-and-forget; a 429 body would be read by
                // nobody, and the client must not retry into the limit.
                ->response(fn () => response()->json(['ok' => true], 202));
        });

        RateLimiter::for('public-uploads', function (Request $request) {
            $identifier = $request->user()
                ? 'user:'.$request->user()->getAuthIdentifier()
                : 'ip:'.$request->ip();
            $route = $request->route()?->getName() ?? $request->path();
            $key = $route.':'.$identifier;

            return [
                Limit::perMinute(max(1, config('opnform.public_uploads.rate_limit.per_minute', 30)))
                    ->by('public-uploads:minute:'.$key),
                Limit::perHour(max(1, config('opnform.public_uploads.rate_limit.per_hour', 300)))
                    ->by('public-uploads:hour:'.$key),
            ];
        });

        RateLimiter::for('formy.mvp.forms.create', function (Request $request) {
            return Limit::perMinute((int) config('formy.mvp_throttle.forms.create_per_minute', 10))
                ->by($this->resolveMvpThrottleKey($request, 'forms.create'));
        });

        RateLimiter::for('formy.mvp.forms.update', function (Request $request) {
            return Limit::perMinute((int) config('formy.mvp_throttle.forms.update_per_minute', 120))
                ->by($this->resolveMvpThrottleKey($request, 'forms.update'));
        });

        RateLimiter::for('formy.mvp.forms.duplicate', function (Request $request) {
            return Limit::perMinute((int) config('formy.mvp_throttle.forms.duplicate_per_minute', 20))
                ->by($this->resolveMvpThrottleKey($request, 'forms.duplicate'));
        });

        RateLimiter::for('formy.mvp.forms.delete', function (Request $request) {
            return Limit::perMinute((int) config('formy.mvp_throttle.forms.delete_per_minute', 10))
                ->by($this->resolveMvpThrottleKey($request, 'forms.delete'));
        });

        RateLimiter::for('formy.mvp.forms.workspace.update', function (Request $request) {
            return Limit::perMinute((int) config('formy.mvp_throttle.forms.workspace_update_per_minute', 10))
                ->by($this->resolveMvpThrottleKey($request, 'forms.workspace.update'));
        });

        RateLimiter::for('formy.mvp.dashboard.write', function (Request $request) {
            return Limit::perMinute((int) config('formy.mvp_throttle.dashboard.write_per_minute', 60))
                ->by($this->resolveMvpThrottleKey($request, 'dashboard.write'));
        });

        // Phase 5b — workspace creation throttle.
        RateLimiter::for('formy.mvp.workspaces.create', function (Request $request) {
            return Limit::perMinute((int) config('formy.mvp_throttle.workspaces.create_per_minute', 10))
                ->by($this->resolveMvpThrottleKey($request, 'workspaces.create'));
        });

        // The mobile-editor nudge. The cooldown in the controller is what keeps
        // the mail down to one per form per day; this is the cheaper outer
        // bound, so a client stuck in a mount loop stops costing a cache round
        // trip and an authorization check per render.
        RateLimiter::for('formy.forms.mobile-editor-email', function (Request $request) {
            return Limit::perHour((int) config('formy.mobile_editor_email.per_hour', 20))
                ->by($this->resolveMvpThrottleKey($request, 'forms.mobile-editor-email'));
        });

        // Signer identity-verification OTP endpoints (request + confirm), per IP.
        RateLimiter::for('formy.signer.verification', function (Request $request) {
            return Limit::perMinute((int) config('signature.verification_throttle_per_minute', 10))
                ->by('signer.verification:' . $request->ip());
        });

        // "שמירה והמשך אחר כך": opening or cancelling an emailed resume link,
        // per IP. The token is long and random; this only stops guessing at
        // speed. Saving (which sends mail) has its own limits in
        // App\Service\Forms\SaveForLater\ResumeLinks.
        RateLimiter::for('formy.forms.resume', function (Request $request) {
            return Limit::perMinute(max(1, (int) config('formy.save_for_later.open_per_minute', 20)))
                ->by('forms.resume:' . $request->ip());
        });

        // Public signed-document evidence verification, per IP.
        RateLimiter::for('formy.signature.verify', function (Request $request) {
            return Limit::perMinute((int) config('signature.verify_throttle_per_minute', 30))
                    ->by('signature.verify:' . $request->ip());
        });

        // Participant signing links. Unauthenticated and reveals document
        // contents to whoever holds a valid token, so this is the brute-force
        // bound on guessing one — and the bound on a leaked link being used to
        // hammer the endpoint.
        // Employee-onboarding portal: a hire's link may upload a dozen photos
        // in a minute, so the budget is per token and per IP, not tiny. A
        // request whose token is not a usable link counts against the IP's
        // small miss budget too (EmployeePortalController), so guessing stays
        // pointless.
        RateLimiter::for('employees.portal', function (Request $request) {
            $perMinute = (int) config('employees.portal.rate_per_minute', 120);
            $token = (string) $request->route('token');

            return [
                Limit::perMinute($perMinute)->by('employees.portal.token:' . hash('sha256', $token)),
                Limit::perMinute($perMinute * 2)->by('employees.portal.ip:' . $request->ip()),
            ];
        });

        RateLimiter::for('formy.signing.participant', function (Request $request) {
            return Limit::perMinute((int) config('signing.throttle.per_ip_per_minute', 10))
                ->by('signing.participant:' . $request->ip());
        });

        // Owner-side signing controls. Every one of these can put mail in a
        // third party's inbox — a reminder, a re-send, a re-addressed step —
        // and the archive can start a headless browser per stage. The
        // per-participant cooldown bounds who gets mailed; this bounds how
        // fast the endpoints themselves can be driven.
        RateLimiter::for('formy.signing.manage', function (Request $request) {
            return Limit::perMinute((int) config('signing.throttle.manage_per_minute', 20))
                ->by($this->resolveMvpThrottleKey($request, 'signing.manage'));
        });

        // Morning (חשבונית ירוקה) credential endpoints. Deliberately tight:
        // every request carries or exercises a live accounting API secret, so
        // this doubles as a brute-force bound on credential testing.
        // Payment connections. Each write sends the business's API name to
        // Cardcom (connecting creates a page there), so this bounds both
        // credential guessing and the calls one workspace can make.
        RateLimiter::for('formy.payments.connections', function (Request $request) {
            $workspace = $request->route('workspace');
            $workspaceId = $workspace instanceof \App\Models\Workspace ? $workspace->id : (string) $workspace;

            return [
                Limit::perMinute((int) config('payments.cardcom.throttle.connections_per_minute', 10))
                    ->by($this->resolveMvpThrottleKey($request, 'payments.connections')),
                Limit::perHour((int) config('payments.cardcom.throttle.connections_per_hour_per_workspace', 30))
                    ->by('payments.connections.workspace:' . $workspaceId),
            ];
        });

        RateLimiter::for('formy.payments.status', function (Request $request) {
            return Limit::perMinute((int) config('payments.cardcom.throttle.status_per_minute', 60))
                ->by($this->resolveMvpThrottleKey($request, 'payments.status'));
        });

        // The payer's side. Opening a payment page creates one at Cardcom, so
        // it is bounded per token and per address; the attempt caps in
        // PaymentCheckout bound it per payment on top. Checking the result
        // asks Cardcom too, and the payment view polls it after a return.
        RateLimiter::for('formy.payments.respondent', function (Request $request) {
            return Limit::perMinute((int) config('payments.cardcom.throttle.status_per_minute', 60))
                ->by('payments.respondent:' . $request->ip());
        });

        RateLimiter::for('formy.payments.checkout', function (Request $request) {
            return [
                Limit::perMinute((int) config('payments.cardcom.throttle.checkout_per_minute', 10))
                    ->by('payments.checkout:' . hash('sha256', (string) $request->route('paymentToken'))),
                Limit::perHour((int) config('payments.cardcom.throttle.checkout_per_hour_per_ip', 60))
                    ->by('payments.checkout.ip:' . $request->ip()),
            ];
        });

        RateLimiter::for('formy.payments.verify', function (Request $request) {
            return Limit::perMinute((int) config('payments.cardcom.throttle.verify_per_minute', 20))
                ->by('payments.verify:' . hash('sha256', (string) $request->route('paymentToken')));
        });

        // Cardcom's calls arrive from its own addresses, for every business at
        // once, so this is generous; an unknown address costs one indexed read.
        RateLimiter::for('formy.payments.webhooks', function (Request $request) {
            return Limit::perMinute((int) config('payments.cardcom.throttle.webhook_per_minute_per_ip', 300))
                ->by('payments.webhooks:' . $request->ip());
        });

        // The owner's actions on a response's payment.
        RateLimiter::for('formy.payments.owner', function (Request $request) {
            return Limit::perMinute((int) config('payments.cardcom.throttle.owner_actions_per_minute', 30))
                ->by($this->resolveMvpThrottleKey($request, 'payments.owner'));
        });

        RateLimiter::for('formy.payments.owner-checks', function (Request $request) {
            return Limit::perMinute((int) config('payments.cardcom.throttle.owner_checks_per_minute', 10))
                ->by($this->resolveMvpThrottleKey($request, 'payments.owner-checks'));
        });

        RateLimiter::for('formy.morning.connections', function (Request $request) {
            return Limit::perMinute((int) config('morning.throttle.connections_per_minute', 20))
                ->by($this->resolveMvpThrottleKey($request, 'morning.connections'));
        });

        // Previews call the provider on every request, so an editor that
        // re-previews on each keystroke would both hammer Morning and burn
        // the customer's rate limit.
        RateLimiter::for('formy.morning.previews', function (Request $request) {
            return Limit::perMinute((int) config('morning.throttle.previews_per_minute', 30))
                ->by($this->resolveMvpThrottleKey($request, 'morning.previews'));
        });

        // Recovery actions reach the provider and can change a fiscal record's
        // state, so they are deliberately tighter than previews.
        RateLimiter::for('formy.morning.recovery', function (Request $request) {
            return Limit::perMinute((int) config('morning.throttle.recovery_per_minute', 10))
                ->by($this->resolveMvpThrottleKey($request, 'morning.recovery'));
        });

        // Asking Morning for a user's approval sends that user a real email
        // and spends one unit of Formy's daily partner-connection quota, which
        // every customer shares. Customers are bounded per person and per
        // workspace; staff get room for the scripted live test.
        RateLimiter::for('formy.morning.partner.requests', function (Request $request) {
            $user = $request->user();
            $workspace = $request->route('workspace');
            $workspaceKey = is_object($workspace) ? (string) $workspace->getKey() : (string) $workspace;

            if (app(\App\Service\Morning\Partner\MorningPartnerAccess::class)->isStaff($user)) {
                return Limit::perHour((int) config('morning.partner.throttle.staff_requests_per_hour', 60))
                    ->by('morning.partner.requests.staff:' . $user->id);
            }

            return [
                Limit::perHour((int) config('morning.partner.throttle.requests_per_hour', 6))
                    ->by($this->resolveMvpThrottleKey($request, 'morning.partner.requests')),
                Limit::perDay((int) config('morning.partner.throttle.requests_per_day_per_workspace', 20))
                    ->by('morning.partner.requests.workspace:' . $workspaceKey),
            ];
        });

        // The connect screen polls while an approval is pending.
        RateLimiter::for('formy.morning.partner.status', function (Request $request) {
            return Limit::perMinute((int) config('morning.partner.throttle.status_per_minute', 120))
                ->by($this->resolveMvpThrottleKey($request, 'morning.partner.status'));
        });

        // Morning's approval callbacks. Unauthenticated by necessity; each one
        // costs a token lookup and an HMAC before anything else happens.
        RateLimiter::for('formy.morning.partner.callback', function (Request $request) {
            return Limit::perMinute((int) config('morning.partner.throttle.callbacks_per_minute', 60))
                ->by('morning.partner.callback:' . $request->ip());
        });

        // CashCow settings page: trading a signed_request for a session costs a
        // decryption and, now and then, a call to CashCow. Per IP: nobody is
        // anybody yet.
        RateLimiter::for('formy.cashcow.launch', function (Request $request) {
            return Limit::perMinute((int) config('cashcow.throttle.launches_per_minute', 30))
                ->by('cashcow.launch:' . $request->ip());
        });

        // Everything the settings page does afterwards, per store session. A
        // merchant's whole team shares one store, so the key is the store, not
        // the network they happen to sit on.
        RateLimiter::for('formy.cashcow.app', function (Request $request) {
            $store = $request->attributes->get('cashcow_store');

            return Limit::perMinute((int) config('cashcow.throttle.app_requests_per_minute', 120))
                ->by('cashcow.app:' . ($store?->id ?? $request->ip()));
        });

        // The storefront loader's config: one request per store visitor per
        // minute at most (it is cached), so per IP generously.
        RateLimiter::for('formy.cashcow.storefront', function (Request $request) {
            return Limit::perMinute((int) config('cashcow.throttle.storefront_per_minute', 600))
                ->by('cashcow.storefront:' . $request->ip());
        });

        // CashCow's AppMarket events: CashCow's servers, not people. Generous,
        // because a busy sale day is many orders a minute across every store.
        RateLimiter::for('formy.cashcow.events', function (Request $request) {
            return Limit::perMinute((int) config('cashcow.throttle.events_per_minute', 600))
                ->by('cashcow.events:' . $request->ip());
        });

        // The popup's look at a link request and its approval. Each guess at a
        // state costs a hash lookup; each approval links a store.
        RateLimiter::for('formy.cashcow.link', function (Request $request) {
            return Limit::perMinute((int) config('cashcow.throttle.link_approvals_per_minute', 20))
                ->by('cashcow.link:' . ($request->user()?->id ?? $request->ip()));
        });

        // Formy for Fireberry, before sign-in: bootstrap, sign-in steps and
        // session refreshes. Per IP — nobody is anybody yet.
        RateLimiter::for('formy.fireberry.public', function (Request $request) {
            return Limit::perMinute((int) config('fireberry.throttle.public_per_minute', 60))
                ->by('fireberry.public:' . $request->ip());
        });

        // Every emailed code is a real email: bounded per network per hour,
        // on top of the per-address cooldown inside FireberryCodes.
        RateLimiter::for('formy.fireberry.code', function (Request $request) {
            return Limit::perHour((int) config('fireberry.throttle.codes_per_hour_per_ip', 20))
                ->by('fireberry.code:' . $request->ip());
        });

        // Timings from components; cheap, but anyone can call it.
        RateLimiter::for('formy.fireberry.beacon', function (Request $request) {
            return Limit::perMinute((int) config('fireberry.throttle.beacons_per_minute', 120))
                ->by('fireberry.beacon:' . $request->ip());
        });

        // Everything a signed-in component does, per person. A panel polls
        // while open, so this is generous.
        RateLimiter::for('formy.fireberry.app', function (Request $request) {
            $identity = $request->attributes->get('fireberry_identity');

            return Limit::perMinute((int) config('fireberry.throttle.app_requests_per_minute', 240))
                ->by('fireberry.app:' . ($identity?->id ?? $request->ip()));
        });

        // Social sign-in. Unauthenticated by necessity — nobody is logged in
        // yet — and every callback spends an outbound token-exchange request
        // against Google or Meta before it can decide the caller is bogus.
        // That makes it a cheap amplification vector and, since the callback
        // creates accounts, the brute-force bound on replaying a stolen
        // authorization code. Generous enough that a person double-clicking
        // the button, or several colleagues joining from one office IP, never
        // notices it.
        RateLimiter::for('formy.oauth', function (Request $request) {
            return Limit::perMinute((int) config('formy.throttle.oauth_per_minute', 30))
                ->by('oauth:' . $request->ip());
        });
    }

    private function resolveMvpThrottleKey(Request $request, string $scope): string
    {
        return $scope . ':' . ($request->user()?->id ?: $request->ip());
    }

    protected function registerGlobalRouteParamConstraints()
    {
        Route::pattern('workspaceId', '[0-9]+');
    }
}
