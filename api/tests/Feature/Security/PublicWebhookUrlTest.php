<?php

use App\Service\Security\PublicWebhookUrl;

afterEach(function () {
    PublicWebhookUrl::resolveHostsUsing(null);
});

it('pins the validated destination ip and disables redirects', function () {
    config(['opnform.webhooks.allow_private_urls' => false]);

    $options = PublicWebhookUrl::requestOptions('https://93.184.216.34/webhook');

    expect($options['allow_redirects'])->toBeFalse()
        ->and($options['curl'][CURLOPT_RESOLVE])->toBe(['93.184.216.34:443:93.184.216.34']);
});

it('allows private destinations only through the explicit self-hosted override', function () {
    config(['opnform.webhooks.allow_private_urls' => true]);

    expect(PublicWebhookUrl::requestOptions('https://127.0.0.1/webhook'))
        ->toBe(['allow_redirects' => false]);
});

it('rejects unsafe webhook url shapes and destinations', function (string $url, string $messageKey) {
    config(['opnform.webhooks.allow_private_urls' => false]);

    expect(PublicWebhookUrl::validate($url))->toBe(trans($messageKey));
})->with([
    'plain HTTP' => ['http://93.184.216.34/webhook', 'validation.custom.webhook_url.https_only'],
    'embedded credentials' => ['https://user:secret@93.184.216.34/webhook', 'validation.custom.webhook_url.credentials'],
    'loopback' => ['https://127.0.0.1/webhook', 'validation.custom.webhook_url.public_only'],
    'private network' => ['https://10.0.0.5/webhook', 'validation.custom.webhook_url.public_only'],
    'cloud metadata' => ['https://169.254.169.254/latest/meta-data/', 'validation.custom.webhook_url.public_only'],
    'localhost' => ['https://localhost/webhook', 'validation.custom.webhook_url.public_only'],
]);

it('keeps public-only validation strict when the private override is enabled', function () {
    config(['opnform.webhooks.allow_private_urls' => true]);

    expect(fn () => PublicWebhookUrl::requestOptionsPublicOnly('https://127.0.0.1/webhook'))
        ->toThrow(InvalidArgumentException::class, trans('validation.custom.webhook_url.public_only'));
});

it('refuses addresses that are not globally routable, including the ranges the private and reserved flags miss', function (string $ip) {
    config(['opnform.webhooks.allow_private_urls' => false]);

    expect(PublicWebhookUrl::validate('https://'.(str_contains($ip, ':') ? "[{$ip}]" : $ip).'/webhook'))
        ->toBe(trans('validation.custom.webhook_url.public_only'));
})->with([
    'shared address space (CGNAT)' => ['100.64.0.1'],
    'benchmarking' => ['198.18.0.1'],
    'IETF protocol assignments' => ['192.0.0.8'],
    'documentation' => ['192.0.2.1'],
    'Teredo' => ['2001:0::1'],
    '6to4' => ['2002:c000:201::1'],
    '6to4 relay anycast' => ['192.88.99.1'],
    'NAT64 well-known prefix' => ['64:ff9b::a00:1'],
    'NAT64 local-use prefix' => ['64:ff9b:1::a00:1'],
    'IPv4 multicast' => ['224.0.0.1'],
    'IPv6 multicast' => ['ff02::1'],
    'IPv4-mapped private' => ['::ffff:10.0.0.1'],
    'IPv4-mapped shared address space' => ['::ffff:100.64.0.1'],
    'discard-only' => ['100::1'],
    'IPv4-compatible cloud metadata' => ['::a9fe:a9fe'],
    'IPv4-compatible loopback' => ['::7f00:1'],
    'IPv4-compatible private' => ['::a00:1'],
    'IPv6 documentation (3fff::/20)' => ['3fff::1'],
    'deprecated IPv6 site-local' => ['fec0::1'],
    'retired 6bone (3ffe::/16)' => ['3ffe:b00::1'],
    'retired 6bone (5f00::/8)' => ['5f00::1'],
    'retired 6bone, top of 5f00::/8' => ['5fff:ffff::1'],
]);

it('still accepts ordinary public addresses', function (string $ip) {
    config(['opnform.webhooks.allow_private_urls' => false]);

    expect(PublicWebhookUrl::validate('https://'.(str_contains($ip, ':') ? "[{$ip}]" : $ip).'/webhook'))->toBeNull();
})->with([
    ['93.184.216.34'],
    ['8.8.8.8'],
    ['2606:4700:4700::1111'],
]);

it('refuses a host when any one of its addresses is not public', function () {
    config(['opnform.webhooks.allow_private_urls' => false]);
    PublicWebhookUrl::resolveHostsUsing(fn (string $host) => ['93.184.216.34', '64:ff9b::a9fe:a9fe']);

    try {
        expect(PublicWebhookUrl::validate('https://hooks.example/webhook'))
            ->toBe(trans('validation.custom.webhook_url.public_only'));
    } finally {
        PublicWebhookUrl::resolveHostsUsing(null);
    }
});

it('pins the host exactly as the request names it, trailing dot and case included', function () {
    config(['opnform.webhooks.allow_private_urls' => false]);
    $asked = [];
    PublicWebhookUrl::resolveHostsUsing(function (string $host) use (&$asked) {
        $asked[] = $host;

        return ['93.184.216.34'];
    });

    try {
        $url = 'https://Hooks.Example.:8443/webhook';
        $options = PublicWebhookUrl::requestOptions($url);

        // curl matches CURLOPT_RESOLVE against the URL's host as written, so
        // the pin must use the same bytes; normalizing one side only would
        // let curl resolve the name again.
        expect($asked)->toBe([parse_url($url, PHP_URL_HOST)])
            ->and($options['curl'][CURLOPT_RESOLVE])->toBe([parse_url($url, PHP_URL_HOST).':8443:93.184.216.34']);
    } finally {
        PublicWebhookUrl::resolveHostsUsing(null);
    }
});

it('lets only tests replace the DNS lookup', function () {
    $environment = app()['env'];
    app()['env'] = 'production';

    try {
        expect(fn () => PublicWebhookUrl::resolveHostsUsing(fn (string $host) => ['93.184.216.34']))
            ->toThrow(LogicException::class);
        // Restoring the real lookup stays allowed anywhere.
        PublicWebhookUrl::resolveHostsUsing(null);
    } finally {
        app()['env'] = $environment;
    }
});
