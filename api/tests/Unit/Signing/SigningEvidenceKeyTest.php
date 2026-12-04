<?php

use App\Services\Signing\SigningEvidenceKey;
use Illuminate\Config\Repository;
use Illuminate\Container\Container;

beforeEach(function () {
    $this->originalContainer = Container::getInstance();
    $container = new Container();
    $container->instance('config', new Repository([
        'app' => ['key' => 'base64:' . base64_encode(str_repeat('a', 32))],
        'signing' => [
            'evidence_secret' => 'base64:' . base64_encode(str_repeat('b', 32)),
            'evidence_previous_secrets' => [],
        ],
    ]));
    Container::setInstance($container);
});

afterEach(function () {
    Container::setInstance($this->originalContainer);
});

it('signs with a versioned key id bound to the mac', function () {
    $signed = SigningEvidenceKey::sign('submission:42:document');

    expect(array_keys($signed))->toBe(['key_id', 'mac'])
        ->and($signed['mac'])->toMatch('/\A[a-f0-9]{64}\z/')
        ->and($signed['key_id'])->toBe(SigningEvidenceKey::currentKeyId())->toStartWith('v2:')
        ->and(SigningEvidenceKey::verify('submission:42:document', $signed['key_id'], $signed['mac']))->toBeTrue()
        ->and(SigningEvidenceKey::verify('submission:43:document', $signed['key_id'], $signed['mac']))->toBeFalse()
        ->and(SigningEvidenceKey::verify('submission:42:document', 'v2:unknown', $signed['mac']))->toBeFalse()
        ->and(SigningEvidenceKey::verify('submission:42:document', null, $signed['mac']))->toBeFalse();
});

it('accepts raw secrets and decodes base64 secrets into the same key', function () {
    $signed = SigningEvidenceKey::sign('payload');
    config(['signing.evidence_secret' => str_repeat('b', 32)]);

    expect(SigningEvidenceKey::sign('payload'))->toBe($signed);
});

it('verifies versioned envelopes without allowing a legacy downgrade', function () {
    $signed = SigningEvidenceKey::sign('payload');
    $legacyTag = hash_hmac('sha256', 'payload', hash('sha256', 'formy-signing-evidence:' . config('app.key')));

    expect(SigningEvidenceKey::verify('payload', $signed))->toBeTrue()
        ->and(SigningEvidenceKey::verify('payload', ['mac' => $legacyTag]))->toBeFalse()
        ->and(SigningEvidenceKey::verify('payload', ['key_id' => null, 'mac' => $legacyTag]))->toBeFalse()
        ->and(SigningEvidenceKey::verify('payload', ['key_id' => [], 'mac' => $legacyTag]))->toBeFalse()
        ->and(SigningEvidenceKey::verify('payload', ['key_id' => $signed['key_id'], 'mac' => []]))->toBeFalse()
        ->and(SigningEvidenceKey::verify('payload', ['key_id' => $signed['key_id']]))->toBeFalse()
        ->and(SigningEvidenceKey::verify('payload', $signed['key_id']))->toBeFalse();
});

it('cannot reinterpret a versioned mac as legacy by moving its prefix into the payload', function () {
    config(['signing.evidence_secret' => str_repeat('b', 32)]);
    $signed = SigningEvidenceKey::sign('payload');

    expect(SigningEvidenceKey::verify(
        "formy-evidence\0" . $signed['key_id'] . "\0payload",
        null,
        $signed['mac']
    ))->toBeFalse();
});

it('verifies previous keys after rotation but signs only with the current key', function () {
    $oldSecret = config('signing.evidence_secret');
    $old = SigningEvidenceKey::sign('payload');
    config(['signing.evidence_secret' => str_repeat('c', 32)]);
    $new = SigningEvidenceKey::sign('payload');

    expect($old['key_id'])->not->toBe($new['key_id'])
        ->and(SigningEvidenceKey::verify('payload', $old['key_id'], $old['mac']))->toBeFalse();

    config(['signing.evidence_previous_secrets' => [$oldSecret]]);

    expect(SigningEvidenceKey::verify('payload', $old['key_id'], $old['mac']))->toBeTrue()
        ->and(SigningEvidenceKey::verify('payload', $new['key_id'], $new['mac']))->toBeTrue()
        ->and(SigningEvidenceKey::sign('payload'))->toBe($new);
});

it('supports two-phase rotation while old and new workers coexist', function () {
    $oldSecret = config('signing.evidence_secret');
    $old = SigningEvidenceKey::sign('payload');
    $nextSecret = str_repeat('n', 32);
    config(['signing.evidence_secret' => $nextSecret]);
    $new = SigningEvidenceKey::sign('payload');

    config([
        'signing.evidence_secret' => $oldSecret,
        'signing.evidence_previous_secrets' => [$nextSecret],
    ]);
    expect(SigningEvidenceKey::verify('payload', $old))->toBeTrue()
        ->and(SigningEvidenceKey::verify('payload', $new))->toBeTrue()
        ->and(SigningEvidenceKey::sign('payload'))->toBe($old);

    config([
        'signing.evidence_secret' => $nextSecret,
        'signing.evidence_previous_secrets' => [$oldSecret],
    ]);
    expect(SigningEvidenceKey::verify('payload', $old))->toBeTrue()
        ->and(SigningEvidenceKey::verify('payload', $new))->toBeTrue()
        ->and(SigningEvidenceKey::sign('payload'))->toBe($new);
});

it('keeps previous evidence readable without a current signing key', function (mixed $current) {
    $oldSecret = config('signing.evidence_secret');
    $signed = SigningEvidenceKey::sign('payload');
    config([
        'signing.evidence_secret' => $current,
        'signing.evidence_previous_secrets' => [$oldSecret],
    ]);

    expect(SigningEvidenceKey::verify('payload', $signed['key_id'], $signed['mac']))->toBeTrue()
        ->and(fn () => SigningEvidenceKey::sign('new record'))->toThrow(RuntimeException::class)
        ->and(fn () => SigningEvidenceKey::currentKeyId())->toThrow(RuntimeException::class);
})->with([
    'absent' => [null],
    'empty' => [''],
    'short raw secret' => ['not-a-strong-secret'],
    'short base64 secret' => ['base64:' . base64_encode('too-short')],
    'malformed base64' => ['base64:' . str_repeat('!', 44)],
    'noncanonical base64' => ['base64:' . rtrim(base64_encode(str_repeat('b', 32)), '=')],
    'whitespace' => [' ' . str_repeat('b', 32)],
    'embedded comma' => [str_repeat('b', 32) . ',another-key'],
    'wrong type' => [false],
]);

it('reads legacy app-key-derived hmacs without allowing that key to mint new evidence', function () {
    $legacyKey = hash('sha256', 'formy-signing-evidence:' . config('app.key'));
    $tag = hash_hmac('sha256', 'payload', $legacyKey);
    config(['signing.evidence_secret' => null]);

    expect(SigningEvidenceKey::verify('payload', null, $tag))->toBeTrue()
        ->and(SigningEvidenceKey::verify('tampered', null, $tag))->toBeFalse()
        ->and(SigningEvidenceKey::verify('payload', 'v2:unknown', $tag))->toBeFalse()
        ->and(fn () => SigningEvidenceKey::sign('payload'))->toThrow(RuntimeException::class);
});

it('reads legacy explicit secrets literally including formerly accepted weak values', function (string $secret) {
    $tag = hash_hmac('sha256', 'payload', $secret);
    config(['signing.evidence_previous_secrets' => [$secret]]);

    expect(SigningEvidenceKey::verify('payload', null, $tag))->toBeTrue();
})->with(['short-old-secret', 'base64:' . base64_encode(str_repeat('z', 32))]);

it('retains legacy app-key-derived evidence through app key rotation using the previous keyring', function () {
    $legacyKey = hash('sha256', 'formy-signing-evidence:' . config('app.key'));
    $tag = hash_hmac('sha256', 'payload', $legacyKey);
    config([
        'app.key' => 'base64:' . base64_encode(str_repeat('z', 32)),
        'signing.evidence_previous_secrets' => [$legacyKey],
    ]);

    expect(SigningEvidenceKey::verify('payload', null, $tag))->toBeTrue();
});

it('never verifies the former public missing-key defaults', function (string $secret) {
    config([
        'app.key' => null,
        'signing.evidence_secret' => null,
        'signing.evidence_previous_secrets' => [$secret],
    ]);

    expect(SigningEvidenceKey::verify('payload', null, hash_hmac('sha256', 'payload', $secret)))->toBeFalse();
})->with([
    'signing-evidence-secret-missing',
    hash('sha256', 'formy-signing-evidence:app-key-missing'),
]);

it('fails closed on malformed tags and malformed verification configuration', function () {
    config([
        'signing.evidence_secret' => ['not-a-string'],
        'signing.evidence_previous_secrets' => ['base64:invalid!', false, null],
        'app.key' => null,
    ]);

    expect(SigningEvidenceKey::verify('payload', null, str_repeat('0', 64)))->toBeFalse()
        ->and(SigningEvidenceKey::verify('payload', 'v2:unknown', str_repeat('0', 64)))->toBeFalse()
        ->and(SigningEvidenceKey::verify('payload', null, 'invalid-tag'))->toBeFalse();
});
