<?php

use App\Service\Security\PublicWebhookUrl;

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
