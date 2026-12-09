<?php

declare(strict_types=1);

use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\FakeEvidencePlane;
use App\Services\Evidence\Plane\PlaneException;
use App\Services\Evidence\Trust\PinnedTrust;
use App\Services\Evidence\Trust\TrustNotPinned;
use App\Services\Evidence\EvidenceConfigValidator;

beforeEach(function () {
    config(['evidence.enabled' => true, 'evidence.environment' => 'test', 'evidence.fake_plane.state_path' => null]);
});

it('loads a canonical pinned bundle and refuses wrong environment or non-canonical bytes', function () {
    $plane = new FakeEvidencePlane();
    $dir = storage_path('framework/testing/evidence-trust-h2a');
    if (! is_dir($dir)) {
        mkdir($dir, 0775, true);
    }
    config(['evidence.trust.path' => $dir]);
    file_put_contents($dir . '/test.json', CanonicalJson::encode($plane->trustBundle()));
    expect((new PinnedTrust($plane))->bundleArray()['environment'])->toBe('test');

    file_put_contents($dir . '/test.json', json_encode($plane->trustBundle(), JSON_PRETTY_PRINT));
    expect(fn () => (new PinnedTrust($plane))->bundleArray())->toThrow(TrustNotPinned::class);

    $bundle = $plane->trustBundle();
    $bundle['environment'] = 'development';
    file_put_contents($dir . '/test.json', CanonicalJson::encode($bundle));
    expect(fn () => (new PinnedTrust($plane))->bundleArray())->toThrow(TrustNotPinned::class);
});

it('falls back to the fake plane bundle when no pin exists outside production', function () {
    config(['evidence.trust.path' => storage_path('framework/testing/evidence-missing-h2a')]);
    $plane = new FakeEvidencePlane();
    expect((new PinnedTrust($plane))->bundleArray())->toBe($plane->trustBundle());
});

it('detects missing unexpected and changed key drift and plane unreachable', function () {
    $plane = new FakeEvidencePlane();
    $dir = storage_path('framework/testing/evidence-drift-h2a');
    if (! is_dir($dir)) {
        mkdir($dir, 0775, true);
    }
    config(['evidence.trust.path' => $dir]);
    $bundle = $plane->trustBundle();
    $pinned = $bundle;
    array_pop($pinned['keys']);
    $pinned['keys'][0]['purposes'] = ['completion'];
    $pinned['keys'][] = ['kid' => 'unexpected', 'purposes' => ['manifest'], 'jwk' => $bundle['keys'][0]['jwk'], 'not_before' => $bundle['keys'][0]['not_before'], 'retired_at' => null, 'revoked_at' => null];
    file_put_contents($dir . '/test.json', CanonicalJson::encode($pinned));
    $drift = (new PinnedTrust($plane))->drift();
    expect($drift['ok'])->toBeFalse()
        ->and($drift['missing'])->not->toBeEmpty()
        ->and($drift['unexpected'])->toContain('unexpected')
        ->and($drift['changed'])->not->toBeEmpty();

    $unreachable = Mockery::mock(EvidencePlane::class);
    $unreachable->shouldReceive('trustBundle')->andThrow(PlaneException::unavailable('down'));
    expect((new PinnedTrust($unreachable))->drift())->toHaveKey('error', 'plane_unreachable');
});

it('production validator reports a missing pinned trust file', function () {
    config(['evidence.enabled' => true, 'evidence.environment' => 'production', 'evidence.plane_driver' => 'http', 'evidence.plane_url' => 'https://example.test/v1', 'evidence.plane_region' => 'il-central-1', 'evidence.plane_capture_role_arn' => 'arn:aws:iam::123:role/capture', 'evidence.plane_control_role_arn' => 'arn:aws:iam::123:role/control', 'evidence.binding.secret' => str_repeat('a', 32), 'evidence.alert_emails' => ['ops@example.test'], 'evidence.trust.path' => storage_path('framework/testing/no-such-trust-h2a')]);
    $keys = array_column((new EvidenceConfigValidator())->problems(), 'key');
    expect($keys)->toContain('evidence.trust.path');
});

it('refuses missing pins in production and refuses fake fallback when evidence environment is production', function () {
    config(['evidence.environment' => 'production', 'evidence.trust.path' => storage_path('framework/testing/missing-prod-pin-h2a')]);
    expect(fn () => new FakeEvidencePlane())->toThrow(RuntimeException::class);

    $plane = Mockery::mock(EvidencePlane::class);
    expect(fn () => (new PinnedTrust($plane))->bundleArray())->toThrow(TrustNotPinned::class);
});

it('reports no drift when the plane sends the pinned keys with members in another order', function () {
    $plane = new FakeEvidencePlane();
    $dir = storage_path('framework/testing/evidence-drift-order-h2a');
    if (! is_dir($dir)) {
        mkdir($dir, 0775, true);
    }
    config(['evidence.trust.path' => $dir]);
    $bundle = $plane->trustBundle();
    file_put_contents($dir . '/test.json', CanonicalJson::encode($bundle));

    // The production plane sends {"kty","crv","x","y"} and {"kid","purposes","jwk",...};
    // the pinned file holds the same members sorted.
    $reordered = array_reverse($bundle, true);
    $reordered['keys'] = array_map(function (array $key): array {
        $key['jwk'] = array_reverse($key['jwk'], true);

        return array_reverse($key, true);
    }, $bundle['keys']);
    $pinnedJwk = (new PinnedTrust($plane))->bundleArray()['keys'][0]['jwk'];
    expect($pinnedJwk === $reordered['keys'][0]['jwk'])->toBeFalse()
        ->and($pinnedJwk == $reordered['keys'][0]['jwk'])->toBeTrue();

    $live = Mockery::mock(EvidencePlane::class);
    $live->shouldReceive('trustBundle')->andReturn($reordered);
    expect((new PinnedTrust($live))->drift())->toBe(['ok' => true, 'missing' => [], 'unexpected' => [], 'changed' => []]);

    $reordered['keys'][0]['jwk']['x'] = $bundle['keys'][1]['jwk']['x'];
    $live = Mockery::mock(EvidencePlane::class);
    $live->shouldReceive('trustBundle')->andReturn($reordered);
    expect((new PinnedTrust($live))->drift()['changed'])->toBe([$bundle['keys'][0]['kid']]);
});

it('reports drift for jwk purposes and revoked_at changes', function () {
    $plane = new FakeEvidencePlane();
    $dir = storage_path('framework/testing/evidence-drift-changed-h2a');
    if (! is_dir($dir)) {
        mkdir($dir, 0775, true);
    }
    config(['evidence.trust.path' => $dir]);
    $bundle = $plane->trustBundle();
    $pinned = $bundle;
    $pinned['keys'][0]['purposes'] = ['completion'];
    $pinned['keys'][1]['revoked_at'] = '2026-09-23T00:00:00.000Z';
    $pinned['keys'][2]['jwk'] = $pinned['keys'][0]['jwk'];
    file_put_contents($dir . '/test.json', CanonicalJson::encode($pinned));

    $changed = (new PinnedTrust($plane))->drift()['changed'];
    expect($changed)->toContain($bundle['keys'][0]['kid'])
        ->and($changed)->toContain($bundle['keys'][1]['kid'])
        ->and($changed)->toContain($bundle['keys'][2]['kid']);
});
