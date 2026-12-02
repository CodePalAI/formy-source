<?php

declare(strict_types=1);

use App\Services\Signature\InvalidSignerIdentityTokenException;
use App\Services\Signature\SignerIdentityTokenSigner;

/*
| Pure unit tests for the signer-identity HMAC token — no container, DB, or
| HTTP. The token binds a verified email to a specific form so it cannot be
| replayed elsewhere.
*/

function identitySigner(int $ttl = 1800): SignerIdentityTokenSigner
{
    return new SignerIdentityTokenSigner('identity-secret-very-long-do-not-reuse', $ttl);
}

it('round-trips a signer identity token', function (): void {
    $signer = identitySigner();
    $now = 1_700_000_000;

    $token = $signer->sign(42, 'Signer@Example.com', $now);
    $payload = $signer->verify($token, $now + 1);

    expect($payload['form_id'])->toBe(42);
    // Email is normalised (trimmed + lowercased) at signing time.
    expect($payload['email'])->toBe('signer@example.com');
    expect($payload['kind'])->toBe(SignerIdentityTokenSigner::KIND);
    expect($payload['iat'])->toBe($now);
    expect($payload['exp'])->toBe($now + 1800);
});

it('verifyFor accepts a matching form and email and returns the normalised email', function (): void {
    $signer = identitySigner();
    $token = $signer->sign(7, 'jane@example.com');

    expect($signer->verifyFor($token, 7, '  JANE@example.com '))->toBe('jane@example.com');
});

it('rejects a token presented for a different form', function (): void {
    $signer = identitySigner();
    $token = $signer->sign(7, 'jane@example.com');

    expect(fn () => $signer->verifyFor($token, 8, 'jane@example.com'))
        ->toThrow(InvalidSignerIdentityTokenException::class);
});

it('rejects a token presented for a different email', function (): void {
    $signer = identitySigner();
    $token = $signer->sign(7, 'jane@example.com');

    expect(fn () => $signer->verifyFor($token, 7, 'john@example.com'))
        ->toThrow(InvalidSignerIdentityTokenException::class);
});

it('rejects an expired token', function (): void {
    $signer = identitySigner(60);
    $now = 1_700_000_000;
    $token = $signer->sign(7, 'jane@example.com', $now);

    expect(fn () => $signer->verify($token, $now + 61))
        ->toThrow(InvalidSignerIdentityTokenException::class);
});

it('rejects a tampered token signature', function (): void {
    $signer = identitySigner();
    $token = $signer->sign(7, 'jane@example.com');
    [$payload, $signature] = explode('.', $token);
    $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    $lastIndex = strpos($alphabet, $signature[-1]);
    expect($lastIndex)->not->toBeFalse();
    expect($lastIndex % 4)->toBe(0);

    $aliasSignature = substr($signature, 0, -1).$alphabet[$lastIndex + 1];
    $decode = static fn (string $value): string|false => base64_decode(strtr($value, '-_', '+/').'=', true);
    expect($decode($aliasSignature))->toBe($decode($signature));

    $tampered = $payload.'.'.$aliasSignature;

    expect(fn () => $signer->verify($tampered))
        ->toThrow(InvalidSignerIdentityTokenException::class);
});

it('rejects a token signed with a different secret', function (): void {
    $a = new SignerIdentityTokenSigner('secret-one-very-long-aaaaaaaaaa', 1800);
    $b = new SignerIdentityTokenSigner('secret-two-very-long-bbbbbbbbbb', 1800);
    $token = $a->sign(7, 'jane@example.com');

    expect(fn () => $b->verify($token))
        ->toThrow(InvalidSignerIdentityTokenException::class);
});

it('rejects malformed tokens', function (): void {
    $signer = identitySigner();

    expect(fn () => $signer->verify('not-a-token'))->toThrow(InvalidSignerIdentityTokenException::class);
    expect(fn () => $signer->verify('a.b.c'))->toThrow(InvalidSignerIdentityTokenException::class);
    expect(fn () => $signer->verify('!!!.???'))->toThrow(InvalidSignerIdentityTokenException::class);
});
