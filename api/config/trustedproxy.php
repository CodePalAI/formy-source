<?php

return [
    /*
    |--------------------------------------------------------------------------
    | Trusted Reverse Proxies
    |--------------------------------------------------------------------------
    |
    | Comma-separated IP addresses or CIDR ranges for reverse proxies in front
    | of OpnForm. Laravel only accepts X-Forwarded-* headers when the direct
    | caller is in this list, so clients cannot spoof their IP address.
    |
    | Leave this empty when users connect directly to the Docker ingress.
    |
    */
    'proxies' => env('TRUSTED_PROXIES'),

    /*
    |--------------------------------------------------------------------------
    | Edge Proxy In Front Of The Load Balancer
    |--------------------------------------------------------------------------
    |
    | A CDN that sits in front of the load balancer, such as Formy's CloudFront
    | site distribution in production (infra/terraform/site_cdn.tf). A request
    | through it reaches Laravel with X-Forwarded-For "<visitor>, <edge>", and
    | App\Http\Middleware\TrustProxies trusts that one edge entry only when the
    | request carries `edge_secret` in the X-Formy-Edge-Secret header (which the
    | distribution adds to every origin request) and the entry falls inside
    | `edge_proxies`, comma-separated CIDR ranges (CloudFront's origin-facing
    | ranges in production). Leave both empty when clients reach the load
    | balancer directly.
    |
    */
    'edge_proxies' => array_values(array_filter(
        array_map('trim', explode(',', (string) env('FORMY_EDGE_PROXY_CIDRS', ''))),
        static fn (string $range): bool => $range !== '',
    )),

    'edge_secret' => env('FORMY_EDGE_PROXY_SECRET'),
];
