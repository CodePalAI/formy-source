<?php

if (!function_exists('front_url')) {
    function front_url($path = '')
    {
        $baseUrl = config('app.front_url') ?? config('app.url');
        if (! $baseUrl) {
            return $path;
        }

        // Ensure baseUrl has a protocol (defaults to https for security)
        if (! preg_match('~^https?://~i', $baseUrl)) {
            $baseUrl = 'https://' . $baseUrl;
        }

        // Validate URL format
        if (filter_var($baseUrl, FILTER_VALIDATE_URL) === false) {
            return $path;
        }

        // Remove trailing slash from base URL
        $cleanBaseUrl = rtrim($baseUrl, '/');

        // Return base URL if no path provided
        if (! $path) {
            return $cleanBaseUrl;
        }

        // Combine base URL with path, ensuring single forward slash
        return $cleanBaseUrl . '/' . ltrim($path, '/');
    }
}

if (!function_exists('pricing_enabled')) {
    function pricing_enabled(): bool
    {
        // Billing is handled by Paddle (Merchant of Record). Configured
        // Paddle credentials are the single, authoritative signal that
        // pricing should be live — this is independent of the
        // `SELF_HOSTED` flag, which only governs setup/registration UX.
        //
        // Self-hosters who never configure Paddle keep pricing disabled
        // (the default `PADDLE_API_KEY` is null) and keep the "everyone
        // is Pro" fallback. Anyone (cloud or self-hosted) who deliberately
        // sets `PADDLE_API_KEY` opts into the paywall.
        //
        // An explicit `PRICING_ENABLED` env var still wins so operators
        // can force-disable billing even with credentials present (useful
        // for staging clones of prod that share the prod .env).
        $override = config('formy.pricing_enabled');
        if ($override !== null) {
            return filter_var($override, FILTER_VALIDATE_BOOLEAN);
        }

        return !is_null(config('cashier.api_key'));
    }
}

if (!function_exists('stripe_connect_enabled')) {
    /**
     * Whether the form payment block is actually usable on this deployment.
     *
     * This is Stripe Connect — a form owner collecting money from respondents
     * through their own Stripe account — and is unrelated to `pricing_enabled()`,
     * which governs Paddle billing for Formy's own subscriptions. The two share
     * a vendor category and nothing else.
     *
     * All four credentials are required because the flow spans two parties and
     * fails at a different point without each one: the Connect client id and
     * secret run the OAuth handshake that links the owner's account, the
     * publishable key renders Stripe Elements in the respondent's browser, and
     * the secret key creates the PaymentIntent server-side. A partial set gets
     * further into the flow before breaking, which is worse than not starting:
     * a respondent who has already typed a card number is the wrong person to
     * discover the deployment was never configured.
     *
     * Self-hosted installs are excluded outright, matching the existing
     * refusal in PaymentPropertyValidator.
     */
    function stripe_connect_enabled(): bool
    {
        if (config('app.self_hosted')) {
            return false;
        }

        foreach (['client_id', 'client_secret', 'key', 'secret'] as $credential) {
            if (empty(config("services.stripe.{$credential}"))) {
                return false;
            }
        }

        return true;
    }
}
