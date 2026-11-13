<?php

use Illuminate\Support\Facades\Storage;

/*
 * Regression coverage for Sentry FORMY-PHP-6.
 *
 * Formy runs on ECS with an IAM task role, so the static
 * AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY env vars the upstream Laravel Vapor
 * controller demands are absent from $_ENV — credentials resolve through the
 * AWS SDK's default provider chain. The upstream
 * `ensureEnvironmentVariablesAreAvailable()` does an `array_diff_key(..., $_ENV)`
 * key-presence check and therefore threw
 * "Unable to issue signed URL. Missing environment variables: AWS_ACCESS_KEY_ID,
 * AWS_SECRET_ACCESS_KEY" on every upload. The override must presign through the
 * app's `s3` disk client instead.
 */

beforeEach(function () {
    // Faithfully reproduce the production environment: the static AWS credential
    // env vars are genuinely absent from $_ENV (the upstream key-presence check
    // is what threw). Capture and restore so the broader suite stays hermetic.
    $this->savedEnv = [
        'AWS_ACCESS_KEY_ID' => $_ENV['AWS_ACCESS_KEY_ID'] ?? null,
        'AWS_SECRET_ACCESS_KEY' => $_ENV['AWS_SECRET_ACCESS_KEY'] ?? null,
    ];
    unset($_ENV['AWS_ACCESS_KEY_ID'], $_ENV['AWS_SECRET_ACCESS_KEY']);

    // Mirror the production filesystem disk: the AWS SDK resolves credentials
    // through its provider chain (the IAM task role in prod). Here we feed the
    // disk dummy static credentials so presigning stays fully offline and never
    // reaches the EC2 metadata endpoint, while the static credential env vars
    // the upstream controller checked remain absent — exactly the condition
    // that produced FORMY-PHP-6.
    config([
        'filesystems.default' => 's3',
        'filesystems.disks.s3.driver' => 's3',
        'filesystems.disks.s3.key' => 'testing-key',
        'filesystems.disks.s3.secret' => 'testing-secret',
        'filesystems.disks.s3.region' => 'us-east-1',
        'filesystems.disks.s3.bucket' => 'formy-uploads-test',
        'filesystems.disks.s3.url' => null,
        'filesystems.disks.s3.endpoint' => null,
        'filesystems.disks.s3.use_post_uploads' => null,
        'filesystems.disks.s3.use_path_style_endpoint' => true,
    ]);

    Storage::forgetDisk('s3');
});

afterEach(function () {
    foreach ($this->savedEnv as $key => $value) {
        if ($value === null) {
            unset($_ENV[$key]);
        } else {
            $_ENV[$key] = $value;
        }
    }
});

it('issues a signed upload URL without the Vapor static AWS env vars', function () {
    // Prove the precondition that used to throw: the static AWS credential env
    // vars the upstream controller required are genuinely absent from $_ENV.
    expect(array_key_exists('AWS_ACCESS_KEY_ID', $_ENV))->toBeFalse();
    expect(array_key_exists('AWS_SECRET_ACCESS_KEY', $_ENV))->toBeFalse();

    $response = $this->postJson('/vapor/signed-storage-url', [
        'file_name' => 'image.png',
        'file_size' => 100,
        'content_type' => 'image/png',
    ]);

    $response->assertCreated()
        ->assertJsonStructure(['uuid', 'bucket', 'key', 'url', 'headers']);

    expect($response->json('bucket'))->toBe('formy-uploads-test');
    expect($response->json('key'))->toStartWith('tmp/');
    expect($response->json('url'))->toContain('formy-uploads-test');
});

it('uses an ACL-free POST policy that cannot change the bucket key or byte length', function () {
    $upload = $this->postJson('/vapor/signed-storage-url', [
        'file_name' => 'image.png', 'file_size' => 5_000_000,
    ])->assertCreated()->json();
    $policy = json_decode(base64_decode($upload['inputs']['Policy']), true);

    expect($upload['method'])->toBe('POST')
        ->and($upload['headers'])->toBeEmpty()
        ->and($upload['inputs'])->not->toHaveKey('acl')
        ->and($policy['conditions'])
        ->toContain(['bucket' => 'formy-uploads-test'])
        ->toContain(['key' => $upload['key']])
        ->toContain(['content-length-range', 5_000_000, 5_000_000]);
});

it('rejects foreign buckets and public object visibility', function (array $override) {
    $this->postJson('/vapor/signed-storage-url', [
        'file_name' => 'image.png', 'file_size' => 100, ...$override,
    ])->assertUnprocessable();
})->with([
    [['bucket' => 'another-bucket']],
    [['visibility' => 'public']],
]);

it('rejects missing or malformed signed-upload size declarations', function (array $data) {
    $this->postJson('/vapor/signed-storage-url', [
        'file_name' => 'image.png', ...$data,
    ])->assertUnprocessable()->assertJsonValidationErrors('file_size');
})->with([
    [[]], [['file_size' => 0]], [['file_size' => -1]], [['file_size' => 'large']], [['file_size' => []]],
]);
