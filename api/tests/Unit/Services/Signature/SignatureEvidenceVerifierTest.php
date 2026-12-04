<?php

declare(strict_types=1);

use App\Models\Forms\FormSubmission;
use App\Services\Signature\SignatureEvidenceBuilder;
use App\Services\Signature\SignatureEvidenceVerifier;

/*
| Verifies the public evidence re-check: recompute the document hash, re-derive
| the audit-trail chain, and report consent/identity presence with a masked
| email. Uses an unsaved model with a preset public_id so no DB/Hashids is hit.
*/

function signedSubmission(array $data, array $evidenceExtra = []): FormSubmission
{
    $submission = new FormSubmission();
    $submission->public_id = 'ref-0000';
    $submission->is_signed = true;
    $submission->data = $data;
    $submission->meta = [
        'signature_evidence' => array_merge([
            'signed_at' => '2026-06-17T08:00:00+00:00',
            'hash_algorithm' => 'sha256',
            'document_hash' => FormSubmission::computeDocumentHash($data),
        ], $evidenceExtra),
    ];
    // Pin the relation so the pure-unit test never touches the database.
    $submission->setRelation('form', null);

    return $submission;
}

it('verifies an intact signed submission', function () {
    $data = ['name' => 'Jane', 'sig' => 'data:image/png;base64,AAAA'];
    $submission = signedSubmission($data, [
        'consent' => ['accepted' => true, 'disclosure_version' => 'he-v1'],
        'audit_trail' => SignatureEvidenceBuilder::buildAuditTrail([
            ['type' => 'form_opened'],
            ['type' => 'signature_drawn'],
        ]),
        'identity' => ['email' => 'jane@example.com', 'method' => 'email_otp', 'verified_at' => '2026-06-17T07:59:00+00:00'],
    ]);

    $result = SignatureEvidenceVerifier::verify($submission);

    expect($result['found'])->toBeTrue();
    expect($result['is_signed'])->toBeTrue();
    expect($result['valid'])->toBeTrue();
    expect($result['verification_scope'])->toBe('stored_record_consistency_only');
    expect($result['checks']['document_integrity'])->toBe('verified');
    expect($result['checks']['audit_trail'])->toBe('verified');
    expect($result['consent']['present'])->toBeTrue();
    expect($result['consent']['version'])->toBe('he-v1');
    expect($result['identity']['present'])->toBeTrue();
    expect($result['identity']['scope'])->toBe('email_access_only');
    expect($result['identity']['email'])->toBe('j***@example.com');
    expect($result['audit_event_count'])->toBe(2);
    // No provider seal is recorded; ordinary electronic signing is unchanged.
    expect($result['seal']['status'])->toBe('unsealed');
    // Raw signing context (IP / user agent) is never exposed publicly.
    expect($result)->not->toHaveKey('ip_address');
    expect($result)->not->toHaveKey('user_agent');
});

it('flags tampered answers as a document-integrity failure', function () {
    $submission = signedSubmission(['name' => 'Jane']);
    // Mutate the stored answers after the hash was bound.
    $submission->data = ['name' => 'Mallory'];

    $result = SignatureEvidenceVerifier::verify($submission);

    expect($result['valid'])->toBeFalse();
    expect($result['checks']['document_integrity'])->toBe('failed');
});

it('flags a tampered audit trail', function () {
    $trail = SignatureEvidenceBuilder::buildAuditTrail([
        ['type' => 'form_opened'],
        ['type' => 'consent_accepted'],
        ['type' => 'signature_drawn'],
    ]);
    $trail['events'][1]['type'] = 'identity_verified';

    $submission = signedSubmission(['name' => 'Jane'], ['audit_trail' => $trail]);

    $result = SignatureEvidenceVerifier::verify($submission);

    expect($result['valid'])->toBeFalse();
    expect($result['checks']['audit_trail'])->toBe('failed');
});

it('treats an absent audit trail as valid when the document binds', function () {
    $submission = signedSubmission(['name' => 'Jane']);

    $result = SignatureEvidenceVerifier::verify($submission);

    expect($result['valid'])->toBeTrue();
    expect($result['checks']['audit_trail'])->toBe('absent');
    expect($result['identity']['present'])->toBeFalse();
});

it('reports an unsigned submission as not signed', function () {
    $submission = new FormSubmission();
    $submission->public_id = 'ref-unsigned';
    $submission->is_signed = false;
    $submission->data = ['name' => 'Jane'];
    $submission->setRelation('form', null);

    $result = SignatureEvidenceVerifier::verify($submission);

    expect($result['is_signed'])->toBeFalse();
    expect($result['valid'])->toBeFalse();
    expect($result['checks']['document_integrity'])->toBe('unavailable');
});
