<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Cross-Origin Resource Sharing (CORS) Configuration
    |--------------------------------------------------------------------------
    |
    | Here you may configure your settings for cross-origin resource sharing
    | or "CORS". This determines what cross-origin operations may execute
    | in web browsers. You are free to adjust these settings as needed.
    |
    | To learn more: https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS
    |
    */

    'paths' => ['*'],

    'allowed_methods' => ['*'],

    'allowed_origins' => ['*'],

    'allowed_origins_patterns' => [],

    'allowed_headers' => ['*'],

    // Downloads are fetched as blobs by the client (an anchor `href` would
    // navigate the whole SPA away when the server answers with an error
    // instead of a file). Reading the server-chosen filename back out of
    // the response needs this header exposed cross-origin.
    // Cooldowns must use the server's remaining window, including cross-origin forms.
    'exposed_headers' => ['ETag', 'Content-Disposition', 'Retry-After', 'X-RateLimit-Limit', 'X-RateLimit-Remaining', 'X-RateLimit-Reset'],

    'max_age' => 0,

    'supports_credentials' => false,

];
