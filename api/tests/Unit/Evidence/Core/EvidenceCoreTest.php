<?php

declare(strict_types=1);

use App\Services\Evidence\Core\Base64Url;
use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Core\EcdsaDer;
use App\Services\Evidence\Core\EvidenceCoreException;
use App\Services\Evidence\Core\EvidenceSchema;
use App\Services\Evidence\Core\EvidenceTime;
use App\Services\Evidence\Core\JsonObject;
use App\Services\Evidence\Core\Jws;
use App\Services\Evidence\Core\Merkle;
use App\Services\Evidence\Core\P384;
use App\Services\Evidence\Core\SoftwareJwsSigner;
use App\Services\Evidence\Core\TrustBundle;

it('I-1 encodes canonical JSON with UTF-16 object key ordering', function () {
    $value = JsonObject::fromArray([
        'b' => 1,
        'a' => "quote\" slash/ עברית\n",
        '😀' => true,
        '𐀀' => null,
    ]);

    expect(CanonicalJson::encode($value))->toBe('{"a":"quote\" slash/ עברית\n","b":1,"𐀀":null,"😀":true}');
});

it('I-1 distinguishes empty arrays from empty objects', function () {
    expect(CanonicalJson::encode([]))->toBe('[]')
        ->and(CanonicalJson::encode(JsonObject::empty()))->toBe('{}');
});

it('I-1 rejects non canonical and unsafe JSON input', function (string $json) {
    CanonicalJson::decodeCanonical($json);
})->throws(EvidenceCoreException::class)->with([
    ['{"a":1,"a":2}'],
    ['{"a":01}'],
    ['{"a":1.0}'],
    ['{"a":9007199254740992}'],
    ['{"a":"\uD800"}'],
    ["{\"a\":\"bad\x01\"}"],
    [' {"a":1}'],
]);

it('validates digest and base64url helpers strictly', function () {
    expect(Digest::of('abc'))->toBe('sha-256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
        ->and(Digest::hexOf(Digest::of('abc')))->toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
        ->and(Base64Url::encode("\xff\xee"))->toBe('_-4')
        ->and(Base64Url::decode('_-4'))->toBe("\xff\xee");

    expect(fn () => Base64Url::decode('AA='))->toThrow(EvidenceCoreException::class)
        ->and(fn () => Base64Url::decode('A'))->toThrow(EvidenceCoreException::class)
        ->and(fn () => Base64Url::decode('AB'))->toThrow(EvidenceCoreException::class);
});

it('converts strict ECDSA DER and JOSE signatures', function () {
    $raw = str_repeat("\x00", 47) . "\x01" . str_repeat("\x00", 47) . "\x02";
    $der = EcdsaDer::joseToDer($raw);

    expect(EcdsaDer::derToJose($der, 48))->toBe($raw)
        ->and(fn () => EcdsaDer::derToJose("\x30\x06\x02\x02\x00\x01\x02\x00", 48))->toThrow(EvidenceCoreException::class);
});

it('pads P-384 coordinates that OpenSSL returns without leading zero bytes', function () {
    $pem = null;
    for ($attempt = 0; $attempt < 5000 && $pem === null; $attempt++) {
        $details = openssl_pkey_get_details(openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'secp384r1']));
        if (strlen($details['ec']['x']) < 48 || strlen($details['ec']['y']) < 48) {
            $pem = $details['key'];
        }
    }
    expect($pem)->not->toBeNull();

    $jwk = P384::pemToJwk($pem);
    $der = base64_decode(preg_replace('/-----[^-]+-----|\s+/', '', $pem), true);

    expect(strlen(Base64Url::decode($jwk['x'])))->toBe(48)
        ->and(strlen(Base64Url::decode($jwk['y'])))->toBe(48)
        ->and(P384::jwkToSpkiDer($jwk))->toBe($der);
});

it('I-11 signs and verifies ES384 JWS with purpose, time and environment checks', function () {
    $key = openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'secp384r1']);
    openssl_pkey_export($key, $privatePem);
    $details = openssl_pkey_get_details($key);
    $jwk = P384::pemToJwk($details['key']);
    $kid = TrustBundle::computeKid('test', 'completion', '2026-09', P384::jwkToSpkiDer($jwk));
    $bundle = TrustBundle::fromValue(JsonObject::fromArray([
        'type' => 'formy.evidence.trust-bundle/v1',
        'environment' => 'test',
        'issued_at' => '2026-09-23T00:00:00.000Z',
        'keys' => [[
            'kid' => $kid,
            'purposes' => ['completion'],
            'jwk' => $jwk,
            'not_before' => '2026-09-01T00:00:00.000Z',
            'retired_at' => null,
            'revoked_at' => null,
        ]],
    ]));
    $payload = JsonObject::fromArray(['type' => 'formy.evidence.delivery/v1', 'environment' => 'test', 'completion_id' => '0192abcd-abcd-7abc-8abc-abcdefabcdef', 'completion' => Digest::of('c'), 'objects' => [['role' => 'completion-certificate', 'media_type' => 'application/pdf', 'bytes' => 1, 'digest' => Digest::of('pdf')]], 'created_at' => '2026-09-23T00:00:00.000Z']);
    $jws = Jws::sign('formy-evidence-delivery+jws', $payload, new SoftwareJwsSigner($kid, $privatePem), '2026-09-23T00:00:00.000Z');
    $verified = Jws::verify($jws, $bundle, 'formy-evidence-delivery+jws', 'test');

    expect($verified->header['kid'])->toBe($kid)
        ->and($verified->payloadBytes)->toBe(CanonicalJson::encode($payload));

    expect(fn () => Jws::verify($jws, $bundle, 'formy-evidence-manifest+jws'))->toThrow(EvidenceCoreException::class);
});

it('draws the low-S line at (n-1)/2 of P-384', function () {
    $half = (string) hex2bin('7fffffffffffffffffffffffffffffffffffffffffffffffe3b1a6c0fa1b96efac0d06d9245853bd76760cb5666294b9');
    $r = str_repeat("\x07", 48);
    $aboveHalf = substr($half, 0, 47) . chr(ord($half[47]) + 1);

    expect(Jws::isLowS($r . $half))->toBeTrue()
        ->and(Jws::isLowS($r . $aboveHalf))->toBeFalse()
        ->and(Jws::isLowS($r . str_repeat("\0", 48)))->toBeFalse()
        ->and(Jws::complementS(Jws::complementS($r . $half)))->toBe($r . $half)
        ->and(Jws::complementS($r . $half))->toBe($r . $aboveHalf)
        ->and(Jws::toLowS($r . $aboveHalf))->toBe($r . $half);
});

it('signs low-S with the flag, refuses its high-S twin and keeps unflagged signatures valid', function () {
    $key = openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'secp384r1']);
    openssl_pkey_export($key, $privatePem);
    $jwk = P384::pemToJwk(openssl_pkey_get_details($key)['key']);
    $kid = TrustBundle::computeKid('test', 'completion', '2026-09', P384::jwkToSpkiDer($jwk));
    $bundle = TrustBundle::fromValue(JsonObject::fromArray([
        'type' => 'formy.evidence.trust-bundle/v1',
        'environment' => 'test',
        'issued_at' => '2026-09-23T00:00:00.000Z',
        'keys' => [['kid' => $kid, 'purposes' => ['completion'], 'jwk' => $jwk, 'not_before' => '2026-09-01T00:00:00.000Z', 'retired_at' => null, 'revoked_at' => null]],
    ]));
    $signer = new SoftwareJwsSigner($kid, $privatePem);
    $typ = 'formy-evidence-completion+jws';
    $signedAt = '2026-09-23T00:00:00.000Z';
    $twin = function (string $jws): string {
        [$header, $payload, $signature] = explode('.', $jws);

        return $header . '.' . $payload . '.' . Base64Url::encode(Jws::complementS(Base64Url::decode($signature)));
    };
    $unflagged = function (array $extra, bool $high) use ($kid, $typ, $signedAt, $signer): string {
        $header = Base64Url::encode(CanonicalJson::encode(JsonObject::fromArray(['alg' => 'ES384', 'kid' => $kid, 'typ' => $typ, 'formy_signed_at' => $signedAt, ...$extra])));
        $payload = Base64Url::encode(CanonicalJson::encode(JsonObject::fromArray(['n' => 1])));
        $signature = Jws::toLowS(EcdsaDer::derToJose($signer->signInput($header . '.' . $payload), 48));

        return $header . '.' . $payload . '.' . Base64Url::encode($high ? Jws::complementS($signature) : $signature);
    };

    for ($i = 0; $i < 8; $i++) {
        $jws = Jws::sign($typ, JsonObject::fromArray(['n' => $i]), $signer, $signedAt);
        $verified = Jws::verify($jws, $bundle, $typ, 'test');

        expect($verified->header['formy_low_s'])->toBeTrue()
            ->and(Jws::isLowS(Base64Url::decode(explode('.', $jws)[2])))->toBeTrue()
            ->and(fn () => Jws::verify($twin($jws), $bundle, $typ, 'test'))->toThrow(EvidenceCoreException::class, 'invalid_jws');
    }

    expect(Jws::verify($unflagged([], false), $bundle, $typ, 'test')->header)->not->toHaveKey('formy_low_s')
        ->and(Jws::verify($unflagged([], true), $bundle, $typ, 'test')->header)->not->toHaveKey('formy_low_s')
        ->and(fn () => Jws::verify($unflagged(['formy_low_s' => true], true), $bundle, $typ, 'test'))->toThrow(EvidenceCoreException::class, 'invalid_jws')
        ->and(fn () => Jws::verify($unflagged(['formy_low_s' => 'true'], false), $bundle, $typ, 'test'))->toThrow(EvidenceCoreException::class, 'invalid_jws')
        ->and(fn () => Jws::sign($typ, JsonObject::fromArray([]), $signer, $signedAt, ['formy_low_s' => false]))->toThrow(EvidenceCoreException::class, 'forbidden_header');
});

it('I-12 computes and verifies RFC 9162 Merkle proofs', function () {
    $leaves = ['a', 'b', 'c', 'd', 'e'];
    $root = Merkle::root($leaves);

    foreach ($leaves as $index => $leaf) {
        $proof = Merkle::inclusionProof($leaves, $index);
        expect(Merkle::verifyInclusion($leaf, $index, count($leaves), $proof, $root))->toBeTrue();
    }

    expect(bin2hex(Merkle::root([])))->toBe(hash('sha256', ''))
        ->and(Merkle::verifyInclusion('x', 0, 1, [], Merkle::leafHash('y')))->toBeFalse();
});

it('validates schema formats and sorted manifest objects', function () {
    $manifest = JsonObject::fromArray([
        'type' => 'formy.evidence.manifest/v1',
        'environment' => 'test',
        'profile' => 'formy.s1.ordinary/v1',
        'request_id' => '0192abcd-abcd-7abc-8abc-abcdefabcdef',
        'manifest_id' => '0192abcd-abcd-7abc-8abc-abcdefabcdea',
        'workspace_id' => '7',
        'approval_input' => Digest::of('p'),
        'consent_events' => [Digest::of('a')],
        'allowlist_version' => 'allowlist/v1',
        'objects' => [
            ['role' => 'approval-input', 'media_type' => 'application/json', 'bytes' => 1, 'digest' => Digest::of('p')],
            ['role' => 'rendition', 'media_type' => 'application/pdf', 'bytes' => 2, 'digest' => Digest::of('d')],
        ],
        'created_at' => '2026-09-23T00:00:00.000Z',
    ]);

    expect(EvidenceSchema::validate($manifest))->toBe('formy.evidence.manifest/v1')
        ->and(EvidenceTime::format(EvidenceTime::parse('2026-09-23T00:00:00.123Z')))->toBe('2026-09-23T00:00:00.123Z');

    $bad = $manifest->toArray();
    $bad['objects'] = array_reverse($bad['objects']);
    expect(fn () => EvidenceSchema::validate($bad))->toThrow(EvidenceCoreException::class);
});
