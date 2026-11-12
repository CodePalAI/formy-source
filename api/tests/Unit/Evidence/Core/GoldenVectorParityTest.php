<?php

declare(strict_types=1);

use App\Services\Evidence\Core\Base64Url;
use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Core\EcdsaDer;
use App\Services\Evidence\Core\EvidenceCoreException;
use App\Services\Evidence\Core\EvidenceSchema;
use App\Services\Evidence\Core\Jws;
use App\Services\Evidence\Core\Merkle;
use App\Services\Evidence\Core\TrustBundle;

function evidence_vector_root(): string
{
    return dirname(__DIR__, 5) . '/services/evidence-plane/test-vectors';
}

/** @param list<string> $relativeFiles */
function evidence_vectors_or_skip(array $relativeFiles): string
{
    $root = evidence_vector_root();
    $missing = ! is_dir($root);
    foreach ($relativeFiles as $file) {
        $missing = $missing || ! is_file($root . '/' . $file);
    }
    if ($missing) {
        if (getenv('CI')) {
            throw new RuntimeException('golden vectors missing');
        }
        test()->markTestSkipped('golden vectors missing');
    }

    return $root;
}

/** @return mixed */
function evidence_vector_json(string $relativeFile): mixed
{
    $path = evidence_vector_root() . '/' . $relativeFile;
    $json = file_get_contents($path);
    if ($json === false) {
        throw new RuntimeException('golden vectors missing');
    }

    return json_decode($json, true, 512, JSON_THROW_ON_ERROR);
}

function evidence_vector_b64(string $value): string
{
    $decoded = base64_decode($value, true);
    if ($decoded === false) {
        throw new RuntimeException('invalid vector base64');
    }

    return $decoded;
}

it('I-1 matches canonical valid vectors', function () {
    evidence_vectors_or_skip(['canonical/valid.json']);
    foreach (evidence_vector_json('canonical/valid.json') as $vector) {
        $value = CanonicalJson::decode(evidence_vector_b64($vector['input_b64']));
        $canonical = evidence_vector_b64($vector['canonical_b64']);
        expect(CanonicalJson::encode($value))->toBe($canonical, $vector['name'])
            ->and(Digest::of($canonical))->toBe($vector['digest'], $vector['name']);
    }
});

it('I-1 rejects canonical invalid vectors', function () {
    evidence_vectors_or_skip(['canonical/invalid.json']);
    foreach (evidence_vector_json('canonical/invalid.json') as $vector) {
        expect(fn () => CanonicalJson::decode(evidence_vector_b64($vector['input_b64'])))->toThrow(EvidenceCoreException::class, message: $vector['name']);
    }
});

it('I-1 enforces strict canonical vectors', function () {
    evidence_vectors_or_skip(['canonical/strict.json']);
    foreach (evidence_vector_json('canonical/strict.json') as $vector) {
        $input = evidence_vector_b64($vector['input_b64']);
        if ($vector['accept']) {
            expect(fn () => CanonicalJson::decodeCanonical($input))->not->toThrow(EvidenceCoreException::class, message: $vector['name']);
        } else {
            expect(fn () => CanonicalJson::decodeCanonical($input))->toThrow(EvidenceCoreException::class, message: $vector['name']);
        }
    }
});

it('I-1 matches base64url vectors', function () {
    evidence_vectors_or_skip(['base64url.json']);
    foreach (evidence_vector_json('base64url.json') as $vector) {
        if ($vector['valid']) {
            $bytes = evidence_vector_b64($vector['bytes_b64']);
            expect(Base64Url::encode($bytes))->toBe($vector['encoded'], $vector['name'])
                ->and(Base64Url::decode($vector['encoded']))->toBe($bytes, $vector['name']);
        } else {
            expect(fn () => Base64Url::decode($vector['encoded']))->toThrow(EvidenceCoreException::class, message: $vector['name']);
        }
    }
});

it('I-1 matches ECDSA DER vectors', function () {
    evidence_vectors_or_skip(['ecdsa/der.json']);
    foreach (evidence_vector_json('ecdsa/der.json') as $vector) {
        $der = hex2bin($vector['der_hex']);
        $jose = hex2bin($vector['jose_hex']);
        expect($der)->not->toBeFalse()
            ->and($jose)->not->toBeFalse();
        expect(EcdsaDer::derToJose($der, 48))->toBe($jose, $vector['name'])
            ->and(EcdsaDer::joseToDer($jose))->toBe($der, $vector['name']);
    }
});

it('I-11 verifies valid JWS vectors', function () {
    evidence_vectors_or_skip(['jws/trust-bundle.json', 'jws/valid.json']);
    $bundle = TrustBundle::fromValue(CanonicalJson::decode(file_get_contents(evidence_vector_root() . '/jws/trust-bundle.json')));
    foreach (evidence_vector_json('jws/valid.json') as $vector) {
        $verified = Jws::verify($vector['jws'], $bundle, $vector['typ'], 'test');
        expect($verified->header['kid'])->toBe($vector['kid'], $vector['name'])
            ->and($verified->payloadBytes)->toBe(evidence_vector_b64($vector['payload_b64']), $vector['name']);
    }
});

it('I-11 rejects invalid JWS vectors', function () {
    evidence_vectors_or_skip(['jws/trust-bundle.json', 'jws/invalid.json']);
    $bundle = TrustBundle::fromValue(CanonicalJson::decode(file_get_contents(evidence_vector_root() . '/jws/trust-bundle.json')));
    $types = ['formy-evidence-manifest+jws', 'formy-evidence-completion+jws', 'formy-evidence-delivery+jws', 'formy-evidence-root+jws', 'formy-evidence-legacy-root+jws'];
    foreach (evidence_vector_json('jws/invalid.json') as $vector) {
        expect(fn () => Jws::verify($vector['jws'], $bundle, $types, 'test'))->toThrow(EvidenceCoreException::class, message: $vector['name']);
    }
});

it('I-12 matches Merkle tree vectors', function () {
    evidence_vectors_or_skip(['merkle/trees.json']);
    foreach (evidence_vector_json('merkle/trees.json') as $tree) {
        $leaves = array_map(evidence_vector_b64(...), $tree['leaves_b64']);
        $root = hex2bin($tree['root_hex']);
        expect($root)->not->toBeFalse();
        expect(Merkle::root($leaves))->toBe($root, $tree['name']);
        foreach ($tree['proofs'] as $proof) {
            $path = array_map(hex2bin(...), $proof['audit_path_hex']);
            expect(Merkle::verifyInclusion($leaves[$proof['leaf_index']], $proof['leaf_index'], count($leaves), $path, $root))->toBeTrue($tree['name'] . ':' . $proof['leaf_index']);
        }
    }
});

it('validates object schema vectors', function () {
    evidence_vectors_or_skip(['objects/valid.json', 'objects/invalid.json']);
    foreach (evidence_vector_json('objects/valid.json') as $vector) {
        $object = CanonicalJson::decodeCanonical(evidence_vector_b64($vector['object_b64']));
        expect(EvidenceSchema::validate($object))->toBe($vector['type'], $vector['name']);
    }
    foreach (evidence_vector_json('objects/invalid.json') as $vector) {
        expect(function () use ($vector) {
            $object = CanonicalJson::decode(evidence_vector_b64($vector['object_b64']));
            EvidenceSchema::validate($object);
        })->toThrow(EvidenceCoreException::class, message: $vector['name']);
    }
});
