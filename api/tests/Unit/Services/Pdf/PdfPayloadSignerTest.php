<?php

declare(strict_types=1);

use App\Services\Pdf\InvalidPdfTokenException;
use App\Services\Pdf\PdfPayloadSigner;

/*
| Pure unit tests — no Laravel container, no DB, no HTTP. Verifies the
| symmetric HMAC contract that the Nuxt-side `pdfToken.ts` mirrors.
*/

function pdfSigner(int $ttl = 60): PdfPayloadSigner
{
    return new PdfPayloadSigner('test-secret-very-long-do-not-reuse', $ttl);
}

it('round-trips a submission token', function (): void {
    $signer = pdfSigner();
    $now = 1_700_000_000;

    $token = $signer->signSubmission(formId: 42, submissionId: 99, now: $now);
    $payload = $signer->verify($token, now: $now + 1);

    expect($payload['form_id'])->toBe(42);
    expect($payload['submission_id'])->toBe(99);
    expect($payload['kind'])->toBe(PdfPayloadSigner::KIND_SUBMISSION);
    expect($payload['iat'])->toBe($now);
    expect($payload['exp'])->toBe($now + 60);
});

it('round-trips a preview token without submission_id', function (): void {
    $signer = pdfSigner();
    $now = 1_700_000_000;

    $token = $signer->signPreview(formId: 7, now: $now);
    $payload = $signer->verify($token, now: $now + 1);

    expect($payload['submission_id'])->toBeNull();
    expect($payload['kind'])->toBe(PdfPayloadSigner::KIND_PREVIEW);
});

it('rejects an expired token', function (): void {
    $signer = pdfSigner(ttl: 60);
    $now = 1_700_000_000;
    $token = $signer->signSubmission(1, 1, $now);

    $signer->verify($token, now: $now + 60 + 1);
})->throws(InvalidPdfTokenException::class, 'expired');

it('rejects a tampered payload', function (): void {
    $signer = pdfSigner();
    $token = $signer->signSubmission(1, 1, 1_700_000_000);

    [$payload, $signature] = explode('.', $token);
    // Flip a single bit in the encoded payload.
    $tampered = substr($payload, 0, -1).(substr($payload, -1) === 'A' ? 'B' : 'A').'.'.$signature;

    $signer->verify($tampered, now: 1_700_000_010);
})->throws(InvalidPdfTokenException::class);

it('rejects a non-canonical signature encoding', function (): void {
    $signer = pdfSigner();
    $token = $signer->signSubmission(1, 1, 1_700_000_000);
    [$payload, $signature] = explode('.', $token);
    $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    $lastIndex = strpos($alphabet, $signature[-1]);
    expect($lastIndex)->not->toBeFalse();
    expect($lastIndex % 4)->toBe(0);

    $aliasSignature = substr($signature, 0, -1).$alphabet[$lastIndex + 1];
    $decode = static fn (string $value): string|false => base64_decode(strtr($value, '-_', '+/').'=', true);
    expect($decode($aliasSignature))->toBe($decode($signature));

    $signer->verify($payload.'.'.$aliasSignature, now: 1_700_000_010);
})->throws(InvalidPdfTokenException::class);

it('rejects a token signed with a different secret', function (): void {
    $alice = new PdfPayloadSigner('alice-secret-very-long-key', 60);
    $eve = new PdfPayloadSigner('eve-secret-very-long-key', 60);

    $token = $alice->signSubmission(1, 1, 1_700_000_000);

    $eve->verify($token, now: 1_700_000_010);
})->throws(InvalidPdfTokenException::class);

it('rejects malformed tokens', function (string $bad): void {
    pdfSigner()->verify($bad);
})->with([
    'no-dot' => ['this-has-no-separator'],
    'two-dots' => ['a.b.c'],
    'empty' => [''],
    'invalid-base64' => ['!@#.$%^'],
])->throws(InvalidPdfTokenException::class);

it('rejects a submission-kind token without a submission_id', function (): void {
    // Hand-craft a token where `kind=submission` but `submission_id=null`.
    $secret = 'test-secret-very-long-do-not-reuse';
    $payload = json_encode([
        'form_id' => 1,
        'submission_id' => null,
        'kind' => 'submission',
        'iat' => 1_700_000_000,
        'exp' => 1_700_000_999,
    ]);
    $signature = hash_hmac('sha256', $payload, $secret, true);
    $token = rtrim(strtr(base64_encode($payload), '+/', '-_'), '=').'.'.rtrim(strtr(base64_encode($signature), '+/', '-_'), '=');

    (new PdfPayloadSigner($secret, 60))->verify($token, now: 1_700_000_010);
})->throws(InvalidPdfTokenException::class, 'submission_id');

it('rejects construction with an empty secret', function (): void {
    new PdfPayloadSigner('', 60);
})->throws(InvalidArgumentException::class);

it('rejects construction with a non-positive TTL', function (): void {
    new PdfPayloadSigner('non-empty', 0);
})->throws(InvalidArgumentException::class);
