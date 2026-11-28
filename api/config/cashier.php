<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Paddle Keys
    |--------------------------------------------------------------------------
    |
    | The Paddle seller ID and API key are used to authenticate against the
    | Paddle Billing (v2) API. The "client-side token" is exposed to the
    | frontend so Paddle.js can render the inline checkout overlay.
    |
    */

    'seller_id' => env('PADDLE_SELLER_ID'),

    'api_key' => env('PADDLE_API_KEY'),

    'client_side_token' => env('PADDLE_CLIENT_SIDE_TOKEN'),

    'retain_key' => env('PADDLE_RETAIN_KEY'),

    /*
    |--------------------------------------------------------------------------
    | Paddle Sandbox
    |--------------------------------------------------------------------------
    |
    | When this option is enabled, Cashier uses the Paddle Sandbox environment.
    | Disable this in production so real payments go through Paddle's live
    | environment.
    |
    */

    'sandbox' => env('PADDLE_SANDBOX', false),

    /*
    |--------------------------------------------------------------------------
    | Cashier Path
    |--------------------------------------------------------------------------
    |
    | This is the base URI path where Cashier's Paddle controllers (webhook,
    | inline pay link generator, etc.) will be available from.
    |
    */

    'path' => env('CASHIER_PATH', 'paddle'),

    /*
    |--------------------------------------------------------------------------
    | Paddle Webhook Secret
    |--------------------------------------------------------------------------
    |
    | The webhook secret is used to verify HMAC signatures on inbound Paddle
    | webhook requests. Set this to the secret printed by Paddle when you
    | created the webhook destination. Cashier-Paddle reads this value via
    | config('cashier.webhook_secret') inside VerifyWebhookSignature, so the
    | key here must be `webhook_secret` (not `webhook`) or signature checks
    | will silently fall through and accept unverified payloads.
    |
    */

    'webhook_secret' => env('PADDLE_WEBHOOK_SECRET'),

    /*
    |--------------------------------------------------------------------------
    | Currency
    |--------------------------------------------------------------------------
    |
    | Default presentation currency. Paddle resolves the actual charge
    | currency per buyer based on Price configuration; this value is used
    | for formatting.
    |
    */

    'currency' => env('CASHIER_CURRENCY', 'ILS'),

    'currency_locale' => env('CASHIER_CURRENCY_LOCALE', 'he'),

    /*
    |--------------------------------------------------------------------------
    | Payment Confirmation Notification
    |--------------------------------------------------------------------------
    |
    | Cashier-Paddle will dispatch this notification when a customer's
    | subscription payment fails (after Paddle's automatic dunning retries).
    |
    */

    'payment_notification' => env('CASHIER_PAYMENT_NOTIFICATION', \App\Notifications\Subscription\FailedPaymentNotification::class),

    /*
    |--------------------------------------------------------------------------
    | Cashier Logger
    |--------------------------------------------------------------------------
    */

    'logger' => env('CASHIER_LOGGER'),

];
