<?php

use App\Events\Forms\FormSubmitted;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\Forms\FormSubmission;
use App\Services\Signature\SignatureEvidenceVerifier;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;

/**
 * Secure electronic-signature evidence trail.
 *
 * When a submission carries a drawn signature the store job records an
 * evidence bundle in `meta.signature_evidence` (authoritative signing time,
 * signing context, and a content hash that binds the exact answers signed).
 * This is what gives the signature legal weight under the Israeli Electronic
 * Signature Law (5761-2001) and satisfies an insurer's outsourcing/cyber
 * review — so it must be captured reliably and never leak onto unsigned rows.
 */

$signatureForm = function ($test, array $extraProps = [], bool $partial = false) {
    $user = $test->actingAsUser($partial ? $test->createProUser() : null);
    $workspace = $test->createUserWorkspace($user);

    $sigId = 'sig_' . Str::uuid()->toString();
    $nameId = 'name_' . Str::uuid()->toString();

    $form = $test->createForm($user, $workspace, [
        'enable_partial_submissions' => $partial,
        'properties' => array_merge([
            ['id' => $nameId, 'type' => 'text', 'name' => 'Name'],
            ['id' => $sigId, 'type' => 'signature', 'name' => 'Signature'],
        ], $extraProps),
    ]);

    return [$form, $sigId, $nameId];
};

it('captures a secure signature evidence bundle for signed submissions', function () use ($signatureForm) {
    Event::fake([FormSubmitted::class]);

    [$form, $sigId, $nameId] = $signatureForm($this);

    $job = new StoreFormSubmissionJob($form, [
        $nameId => 'Jane Doe',
        $sigId => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'submitter_ip' => '203.0.113.7',
        'submitter_user_agent' => 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
    ]);
    $job->handle();

    $submission = FormSubmission::findOrFail($job->getSubmissionId());

    expect($submission->is_signed)->toBeTrue();

    $evidence = $submission->meta['signature_evidence'] ?? null;
    expect($evidence)->toBeArray();
    expect($evidence['hash_algorithm'])->toBe('sha256');
    expect($evidence['ip_address'])->toBe('203.0.113.7');
    expect($evidence['user_agent'])->toContain('iPhone');
    expect($evidence['signed_at'])->not->toBeNull();
    expect($evidence['document_hash'])->toMatch('/^[0-9a-f]{64}$/');

    // The hash binds the stored answers (tamper-evidence): recomputing it
    // from the persisted data reproduces the same digest.
    expect($evidence['document_hash'])
        ->toBe(FormSubmission::computeDocumentHash($submission->data));
});

it('does not attach signature evidence to unsigned submissions', function () {
    Event::fake([FormSubmitted::class]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $nameId = 'name_' . Str::uuid()->toString();
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => $nameId, 'type' => 'text', 'name' => 'Name'],
        ],
    ]);

    $job = new StoreFormSubmissionJob($form, [
        $nameId => 'Jane Doe',
        'submitter_ip' => '203.0.113.7',
        'submitter_user_agent' => 'Mozilla/5.0',
    ]);
    $job->handle();

    $submission = FormSubmission::findOrFail($job->getSubmissionId());
    expect($submission->is_signed)->toBeFalse();
    expect($submission->meta['signature_evidence'] ?? null)->toBeNull();
});

it('preserves the original signing time across re-saves', function () use ($signatureForm) {
    Event::fake([FormSubmitted::class]);

    [$form, $sigId] = $signatureForm($this);
    $sigValue = \Tests\Helpers\SignatureFixtures::png();

    $first = new StoreFormSubmissionJob($form, [
        $sigId => $sigValue,
        'submitter_ip' => '203.0.113.7',
        'submitter_user_agent' => 'UA-1',
    ]);
    $first->handle();
    $submissionId = $first->getSubmissionId();
    $reviewed = $first->committedSubmission();
    $firstSignedAt = $reviewed->meta['signature_evidence']['signed_at'];

    // A later edit (e.g. editable-submission update) must not reset the
    // authoritative signing instant.
    $this->travel(1)->hours();

    $second = StoreFormSubmissionJob::forOwner(
        $form->creator,
        $reviewed,
        $form->definition_revision,
        $reviewed->submission_revision,
        [
        $sigId => $sigValue,
        'submitter_ip' => '203.0.113.7',
        'submitter_user_agent' => 'UA-2',
    ]
    );
    $second->handle();

    $this->travelBack();

    $reSignedAt = FormSubmission::findOrFail($submissionId)->meta['signature_evidence']['signed_at'];
    expect($reSignedAt)->toBe($firstSignedAt);
});

it('invalidates integrity instead of rebinding evidence when signed answers are edited', function () use ($signatureForm) {
    Event::fake([FormSubmitted::class]);

    [$form, $sigId, $nameId] = $signatureForm($this);
    $sigValue = \Tests\Helpers\SignatureFixtures::png();

    $first = new StoreFormSubmissionJob($form, [
        $nameId => 'Jane Doe',
        $sigId => $sigValue,
    ]);
    $first->handle();

    $submission = FormSubmission::findOrFail($first->getSubmissionId());
    $meta = $submission->meta;
    $meta['signature_evidence']['seal'] = [
        'status' => 'sealed',
        'provider' => 'test-provider',
        'sealed_at' => now()->toIso8601String(),
    ];
    $submission->meta = $meta;
    $submission->save();
    $originalEvidence = $submission->fresh()->meta['signature_evidence'];

    $edit = StoreFormSubmissionJob::forOwner(
        $form->creator,
        $submission,
        $form->definition_revision,
        $submission->submission_revision,
        [
        $nameId => 'Changed after signing',
        $sigId => $sigValue,
        'submitter_ip' => '198.51.100.9',
        'submitter_user_agent' => 'Amendment editor',
    ]
    );
    $edit->handle();

    $updated = $submission->fresh()->setRelation('form', $form);
    $verification = SignatureEvidenceVerifier::verify($updated);

    expect($updated->meta['signature_evidence'])->toBe($originalEvidence);
    expect($updated->meta['signature_evidence']['document_hash'])
        ->not->toBe(FormSubmission::computeDocumentHash($updated->data));
    expect($verification['valid'])->toBeFalse();
    expect($verification['checks']['document_integrity'])->toBe('failed');
});

it('retains historical evidence when an amendment removes the signature', function () use ($signatureForm) {
    Event::fake([FormSubmitted::class]);

    [$form, $sigId, $nameId] = $signatureForm($this);

    $first = new StoreFormSubmissionJob($form, [
        $nameId => 'Jane Doe',
        $sigId => \Tests\Helpers\SignatureFixtures::png(),
    ]);
    $first->handle();

    $submission = FormSubmission::findOrFail($first->getSubmissionId());
    $originalEvidence = $submission->meta['signature_evidence'];

    $edit = StoreFormSubmissionJob::forOwner(
        $form->creator,
        $submission,
        $form->definition_revision,
        $submission->submission_revision,
        [
        $nameId => 'Changed after signing',
        $sigId => null,
    ]
    );
    $edit->handle();

    $updated = $submission->fresh()->setRelation('form', $form);
    $verification = SignatureEvidenceVerifier::verify($updated);

    expect($updated->is_signed)->toBeTrue();
    expect($updated->data[$sigId])->toBeNull();
    expect($updated->meta['signature_evidence'])->toBe($originalEvidence);
    expect($verification['valid'])->toBeFalse();
    expect($verification['checks']['document_integrity'])->toBe('failed');
});

it('binds final answers when a signed partial submission is completed', function () use ($signatureForm) {
    Event::fake([FormSubmitted::class]);

    [$form, $sigId, $nameId] = $signatureForm($this, partial: true);
    $sigValue = \Tests\Helpers\SignatureFixtures::png();

    $partial = new StoreFormSubmissionJob($form, [
        $nameId => 'Draft answer',
        $sigId => $sigValue,
        'is_partial' => true,
    ]);
    $partial->handle();

    $reviewed = $partial->committedSubmission();
    $complete = StoreFormSubmissionJob::forOwner(
        $form->creator,
        $reviewed,
        $form->definition_revision,
        $reviewed->submission_revision,
        [
        $nameId => 'Final answer',
        $sigId => $sigValue,
    ]
    );
    $complete->handle();

    $submission = FormSubmission::findOrFail($complete->getSubmissionId())->setRelation('form', $form);
    $verification = SignatureEvidenceVerifier::verify($submission);

    expect($submission->status)->toBe(FormSubmission::STATUS_COMPLETED);
    expect($submission->meta['signature_evidence']['document_hash'])
        ->toBe(FormSubmission::computeDocumentHash($submission->data));
    expect($verification['valid'])->toBeTrue();
    expect($verification['checks']['document_integrity'])->toBe('verified');
});

it('computes a deterministic, key-order-independent document hash', function () {
    $a = FormSubmission::computeDocumentHash(['b' => '2', 'a' => '1', 'c' => ['y' => 2, 'x' => 1]]);
    $b = FormSubmission::computeDocumentHash(['a' => '1', 'c' => ['x' => 1, 'y' => 2], 'b' => '2']);
    expect($a)->toBe($b);

    // Different content yields a different digest.
    $c = FormSubmission::computeDocumentHash(['a' => '1', 'b' => 'changed', 'c' => ['x' => 1, 'y' => 2]]);
    expect($c)->not->toBe($a);

    // List order is content and is preserved (not sorted away).
    $listA = FormSubmission::computeDocumentHash(['a' => ['one', 'two']]);
    $listB = FormSubmission::computeDocumentHash(['a' => ['two', 'one']]);
    expect($listA)->not->toBe($listB);
});

it('captures the intent-to-sign consent record and signing-journey audit trail', function () use ($signatureForm) {
    Event::fake([FormSubmitted::class]);

    [$form, $sigId, $nameId] = $signatureForm($this);

    $job = new StoreFormSubmissionJob($form, [
        $nameId => 'Jane Doe',
        $sigId => \Tests\Helpers\SignatureFixtures::png(),
        'submitter_ip' => '203.0.113.7',
        'submitter_user_agent' => 'Mozilla/5.0 (iPhone)',
        'signature_consent' => [
            'accepted' => true,
            'disclosure_version' => 'he-v1',
            'disclosure_hash' => str_repeat('a', 64),
            'agreement_locale' => 'he',
            'accepted_at' => '2026-06-17T08:00:08Z',
        ],
        'signature_audit_trail' => [
            ['type' => 'form_opened', 'at' => '2026-06-17T08:00:00Z'],
            ['type' => 'disclosure_shown', 'at' => '2026-06-17T08:00:05Z'],
            ['type' => 'consent_accepted', 'at' => '2026-06-17T08:00:08Z'],
            ['type' => 'signature_drawn', 'at' => '2026-06-17T08:00:20Z'],
            ['type' => 'submission_confirmed', 'at' => '2026-06-17T08:00:25Z'],
        ],
    ]);
    $job->handle();

    $evidence = FormSubmission::findOrFail($job->getSubmissionId())->meta['signature_evidence'];

    expect($evidence['consent']['accepted'])->toBeTrue();
    expect($evidence['consent']['disclosure_version'])->toBe('he-v1');
    expect($evidence['consent']['ip_address'])->toBe('203.0.113.7');
    expect($evidence['consent']['recorded_at'])->not->toBeNull();

    expect($evidence['audit_trail']['event_count'])->toBe(5);
    expect($evidence['audit_trail']['chain_tip'])->toMatch('/^[0-9a-f]{64}$/');
    expect(\App\Services\Signature\SignatureEvidenceBuilder::verifyAuditTrail($evidence['audit_trail']))
        ->toBeTrue();
});

it('does not fabricate consent or an audit trail when the signer sent none', function () use ($signatureForm) {
    Event::fake([FormSubmitted::class]);

    [$form, $sigId] = $signatureForm($this);

    $job = new StoreFormSubmissionJob($form, [
        $sigId => \Tests\Helpers\SignatureFixtures::png(),
        'submitter_ip' => '203.0.113.7',
        'submitter_user_agent' => 'UA',
    ]);
    $job->handle();

    $evidence = FormSubmission::findOrFail($job->getSubmissionId())->meta['signature_evidence'];

    expect($evidence['document_hash'])->toMatch('/^[0-9a-f]{64}$/');
    expect($evidence)->not->toHaveKey('consent');
    expect($evidence)->not->toHaveKey('audit_trail');
});

it('preserves the original consent and audit trail across re-saves', function () use ($signatureForm) {
    Event::fake([FormSubmitted::class]);

    [$form, $sigId] = $signatureForm($this);
    $sigValue = \Tests\Helpers\SignatureFixtures::png();

    $first = new StoreFormSubmissionJob($form, [
        $sigId => $sigValue,
        'submitter_ip' => '203.0.113.7',
        'submitter_user_agent' => 'UA-1',
        'signature_consent' => ['accepted' => true, 'disclosure_version' => 'he-v1'],
        'signature_audit_trail' => [
            ['type' => 'form_opened', 'at' => '2026-06-17T08:00:00Z'],
            ['type' => 'signature_drawn', 'at' => '2026-06-17T08:00:20Z'],
        ],
    ]);
    $first->handle();
    $submissionId = $first->getSubmissionId();
    $reviewed = $first->committedSubmission();
    $original = $reviewed->meta['signature_evidence'];

    // A later edit that tries to inject a different consent/trail must not
    // overwrite the original signer's recorded ceremony.
    $second = StoreFormSubmissionJob::forOwner(
        $form->creator,
        $reviewed,
        $form->definition_revision,
        $reviewed->submission_revision,
        [
        $sigId => $sigValue,
        'submitter_ip' => '203.0.113.7',
        'submitter_user_agent' => 'UA-2',
        'signature_consent' => ['accepted' => true, 'disclosure_version' => 'tampered-v2'],
        'signature_audit_trail' => [
            ['type' => 'identity_verified', 'at' => '2026-06-17T09:00:00Z'],
        ],
    ]
    );
    $second->handle();

    $reSaved = FormSubmission::findOrFail($submissionId)->meta['signature_evidence'];
    expect($reSaved['consent'])->toBe($original['consent']);
    expect($reSaved['audit_trail'])->toBe($original['audit_trail']);
    expect($reSaved['consent']['disclosure_version'])->toBe('he-v1');
});
