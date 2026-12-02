<?php

declare(strict_types=1);

use App\Services\Signature\SignatureEvidenceBuilder;
use App\Services\Signature\SignerIdentityTokenSigner;

/*
| Pure unit tests — no Laravel container, no DB, no HTTP (only the global
| `now()` helper, which Pest/Laravel provides). Verifies the consent record
| and the tamper-evident, hash-chained audit trail that strengthen the
| secure-signature evidence bundle toward eIDAS AdES / ESIGN-UETA.
*/

it('builds a consent record only when explicitly accepted', function (): void {
    expect(SignatureEvidenceBuilder::buildConsentRecord(null, '203.0.113.7', 'UA'))->toBeNull();
    expect(SignatureEvidenceBuilder::buildConsentRecord(['accepted' => false], '203.0.113.7', 'UA'))->toBeNull();
    expect(SignatureEvidenceBuilder::buildConsentRecord([], '203.0.113.7', 'UA'))->toBeNull();

    $record = SignatureEvidenceBuilder::buildConsentRecord([
        'accepted' => true,
        'disclosure_version' => 'he-v1',
        'disclosure_hash' => str_repeat('a', 64),
        'agreement_locale' => 'he',
        'accepted_at' => '2026-06-17T08:00:00Z',
    ], '203.0.113.7', 'Mozilla/5.0 (iPhone)');

    expect($record['accepted'])->toBeTrue();
    expect($record['disclosure_version'])->toBe('he-v1');
    expect($record['disclosure_hash'])->toBe(str_repeat('a', 64));
    expect($record['agreement_locale'])->toBe('he');
    expect($record['ip_address'])->toBe('203.0.113.7');
    expect($record['user_agent'])->toContain('iPhone');
    // Client clock kept as a claim; server stamps the authoritative instant.
    expect($record['accepted_at_client'])->not->toBeNull();
    expect($record['recorded_at'])->not->toBeNull();
});

it('accepts truthy consent flags and rejects a malformed disclosure hash', function (): void {
    foreach ([true, 1, '1', 'true', 'TRUE'] as $truthy) {
        expect(SignatureEvidenceBuilder::buildConsentRecord(['accepted' => $truthy], null, null))->not->toBeNull();
    }

    $record = SignatureEvidenceBuilder::buildConsentRecord([
        'accepted' => true,
        'disclosure_hash' => 'not-a-sha256',
    ], null, null);
    expect($record['disclosure_hash'])->toBeNull();
    expect($record['disclosure_version'])->toBe('unversioned');
});

it('builds a hash-chained audit trail that verifies', function (): void {
    $trail = SignatureEvidenceBuilder::buildAuditTrail([
        ['type' => 'form_opened', 'at' => '2026-06-17T08:00:00Z'],
        ['type' => 'disclosure_shown', 'at' => '2026-06-17T08:00:05Z'],
        ['type' => 'consent_accepted', 'at' => '2026-06-17T08:00:08Z'],
        ['type' => 'signature_drawn', 'at' => '2026-06-17T08:00:20Z'],
        ['type' => 'submission_confirmed', 'at' => '2026-06-17T08:00:25Z'],
    ]);

    expect($trail['algorithm'])->toBe('sha256');
    expect($trail['event_count'])->toBe(5);
    expect($trail['events'])->toHaveCount(5);
    expect($trail['events'][0]['seq'])->toBe(0);
    expect($trail['events'][0]['server_at'])->not->toBeNull();
    expect($trail['chain_tip'])->toMatch('/^[0-9a-f]{64}$/');

    expect(SignatureEvidenceBuilder::verifyAuditTrail($trail))->toBeTrue();
});

it('drops unknown event types and returns null when nothing recognised', function (): void {
    $trail = SignatureEvidenceBuilder::buildAuditTrail([
        ['type' => 'form_opened'],
        ['type' => 'totally_made_up_event'],
        ['type' => 'signature_drawn'],
        'not-an-array',
    ]);

    expect($trail['event_count'])->toBe(2);
    expect(collect($trail['events'])->pluck('type')->all())
        ->toBe(['form_opened', 'signature_drawn']);

    expect(SignatureEvidenceBuilder::buildAuditTrail([['type' => 'nope']]))->toBeNull();
    expect(SignatureEvidenceBuilder::buildAuditTrail([]))->toBeNull();
    expect(SignatureEvidenceBuilder::buildAuditTrail(null))->toBeNull();
});

it('detects tampering with any audit event', function (): void {
    $trail = SignatureEvidenceBuilder::buildAuditTrail([
        ['type' => 'form_opened', 'at' => '2026-06-17T08:00:00Z'],
        ['type' => 'consent_accepted', 'at' => '2026-06-17T08:00:08Z'],
        ['type' => 'signature_drawn', 'at' => '2026-06-17T08:00:20Z'],
    ]);

    // Editing a recorded event's payload must break the chain.
    $tampered = $trail;
    $tampered['events'][1]['type'] = 'identity_verified';
    expect(SignatureEvidenceBuilder::verifyAuditTrail($tampered))->toBeFalse();

    // Removing an event must break the chain (tip no longer matches).
    $removed = $trail;
    array_splice($removed['events'], 1, 1);
    $removed['events'] = array_values($removed['events']);
    expect(SignatureEvidenceBuilder::verifyAuditTrail($removed))->toBeFalse();

    // Reordering must break the chain.
    $reordered = $trail;
    [$reordered['events'][0], $reordered['events'][1]] = [$reordered['events'][1], $reordered['events'][0]];
    expect(SignatureEvidenceBuilder::verifyAuditTrail($reordered))->toBeFalse();
});

it('caps the number of persisted audit events', function (): void {
    $raw = array_fill(0, SignatureEvidenceBuilder::MAX_AUDIT_EVENTS + 50, ['type' => 'page_viewed']);
    $trail = SignatureEvidenceBuilder::buildAuditTrail($raw);

    expect($trail['event_count'])->toBe(SignatureEvidenceBuilder::MAX_AUDIT_EVENTS);
    expect(SignatureEvidenceBuilder::verifyAuditTrail($trail))->toBeTrue();
});

it('sanitises event meta to bounded scalars', function (): void {
    $trail = SignatureEvidenceBuilder::buildAuditTrail([
        [
            'type' => 'field_completed',
            'meta' => [
                'field' => 'name',
                'count' => 3,
                'flag' => true,
                'nested' => ['dropped' => 'yes'],
                'long' => str_repeat('x', 5000),
            ],
        ],
    ]);

    $meta = $trail['events'][0]['meta'];
    expect($meta['field'])->toBe('name');
    expect($meta['count'])->toBe(3);
    expect($meta['flag'])->toBeTrue();
    expect($meta)->not->toHaveKey('nested');
    expect(strlen((string) $meta['long']))->toBeLessThanOrEqual(SignatureEvidenceBuilder::MAX_STRING_LENGTH);
});

it('builds a verified-identity record from a valid token', function (): void {
    $signer = new SignerIdentityTokenSigner('identity-secret-very-long-xyz', 1800);
    $token = $signer->sign(99, 'Signer@Example.com');

    $record = SignatureEvidenceBuilder::buildIdentityRecord(
        ['email' => '  signer@example.com ', 'token' => $token],
        $signer,
        99,
        '203.0.113.7',
        'Mozilla/5.0 (iPhone)'
    );

    expect($record['email'])->toBe('signer@example.com');
    expect($record['method'])->toBe('email_otp');
    expect($record['verified_at'])->not->toBeNull();
    expect($record['ip_address'])->toBe('203.0.113.7');
    expect($record['user_agent'])->toContain('iPhone');
});

it('returns null identity for a missing, mismatched, or invalid token', function (): void {
    $signer = new SignerIdentityTokenSigner('identity-secret-very-long-xyz', 1800);
    $token = $signer->sign(99, 'signer@example.com');

    // Missing payload.
    expect(SignatureEvidenceBuilder::buildIdentityRecord(null, $signer, 99, null, null))->toBeNull();
    expect(SignatureEvidenceBuilder::buildIdentityRecord(['email' => 'a@b.com'], $signer, 99, null, null))->toBeNull();

    // Token issued for a different form.
    expect(SignatureEvidenceBuilder::buildIdentityRecord(
        ['email' => 'signer@example.com', 'token' => $token],
        $signer,
        100,
        null,
        null
    ))->toBeNull();

    // Token issued for a different email than claimed.
    expect(SignatureEvidenceBuilder::buildIdentityRecord(
        ['email' => 'other@example.com', 'token' => $token],
        $signer,
        99,
        null,
        null
    ))->toBeNull();

    // Garbage token.
    expect(SignatureEvidenceBuilder::buildIdentityRecord(
        ['email' => 'signer@example.com', 'token' => 'not-a-token'],
        $signer,
        99,
        null,
        null
    ))->toBeNull();
});
