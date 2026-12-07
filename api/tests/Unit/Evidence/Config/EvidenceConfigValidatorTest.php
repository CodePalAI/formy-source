<?php

use App\Services\Evidence\EvidenceConfigValidator;
use App\Services\Evidence\Core\CanonicalJson;

uses(Tests\TestCase::class);

it('returns no problems when evidence is disabled', function () {
    config(['evidence.enabled' => false, 'evidence.plane_driver' => 'bogus']);

    expect(app(EvidenceConfigValidator::class)->problems())->toBe([]);
});

it('validates driver in every enabled environment', function () {
    config(['evidence.enabled' => true, 'evidence.environment' => 'development', 'evidence.plane_driver' => 'memory']);

    expect(app(EvidenceConfigValidator::class)->problems())->sequence(
        fn ($problem) => $problem->key->toBe('evidence.plane_driver')
    );
});

it('enforces production configuration invariant I-15', function () {
    config([
        'evidence.enabled' => true,
        'evidence.environment' => 'production',
        'evidence.plane_driver' => 'fake',
        'evidence.plane_url' => '',
        'evidence.plane_region' => '',
        'evidence.plane_capture_role_arn' => '',
        'evidence.plane_control_role_arn' => '',
        'evidence.binding.secret' => 'short',
        'evidence.alert_emails' => [],
    ]);

    $keys = collect(app(EvidenceConfigValidator::class)->problems())->pluck('key')->all();

    expect($keys)->toContain(
        'evidence.plane_driver',
        'evidence.plane_url',
        'evidence.plane_region',
        'evidence.plane_capture_role_arn',
        'evidence.plane_control_role_arn',
        'evidence.binding.secret',
        'evidence.alert_emails',
    );
});

it('accepts base64 binding secrets of at least 32 bytes', function () {
    $trustPath = storage_path('framework/testing/evidence-config-trust');
    if (! is_dir($trustPath)) {
        mkdir($trustPath, 0775, true);
    }
    file_put_contents($trustPath . '/production.json', CanonicalJson::encode([
        'type' => 'formy.evidence.trust-bundle/v1',
        'environment' => 'production',
        'issued_at' => '2026-09-23T00:00:00.000Z',
        'keys' => [],
    ]));

    config([
        'evidence.enabled' => true,
        'evidence.environment' => 'production',
        'evidence.plane_driver' => 'http',
        'evidence.plane_url' => 'https://plane.example.test/v1',
        'evidence.plane_region' => 'il-central-1',
        'evidence.plane_capture_role_arn' => 'arn:aws:iam::123456789012:role/capture',
        'evidence.plane_control_role_arn' => 'arn:aws:iam::123456789012:role/control',
        'evidence.binding.secret' => 'base64:' . base64_encode(random_bytes(32)),
        'evidence.alert_emails' => ['ops@example.test'],
        'evidence.trust.path' => $trustPath,
    ]);

    expect(app(EvidenceConfigValidator::class)->problems())->toBe([]);
});

it('throws with a readable problem list', function () {
    config(['evidence.enabled' => true, 'evidence.environment' => 'development', 'evidence.plane_driver' => 'bad']);

    app(EvidenceConfigValidator::class)->assertValid();
})->throws(RuntimeException::class, 'evidence.plane_driver');
