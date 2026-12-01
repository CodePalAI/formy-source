<?php

use App\Services\Signing\InvalidParticipantTokenException;
use App\Services\Signing\ParticipantTokenSigner;

/*
|--------------------------------------------------------------------------
| Participant signing links
|--------------------------------------------------------------------------
|
| This token is the only credential a participant ever holds — they have no
| account and no password — so it is the whole authentication surface of the
| feature. Everything here pins one of the ways a bearer credential goes
| wrong: forgery, replay against a different document, replay against a later
| revision of the same document, survival past its expiry, or leaking out of
| a database dump in a usable form.
|
*/

function participantSigner(int $ttl = 1209600): ParticipantTokenSigner
{
    return new ParticipantTokenSigner('test-secret-for-participants', $ttl);
}

it('mints a token that verifies and carries its binding', function () {
    $minted = participantSigner()->mint(participantId: 7, submissionId: 42, revision: 2);

    $payload = participantSigner()->verify($minted['token']);

    expect($payload['pid'])->toBe(7)
        ->and($payload['sid'])->toBe(42)
        ->and($payload['rev'])->toBe(2)
        ->and($payload['kind'])->toBe(ParticipantTokenSigner::KIND);
});

it('never repeats a token for the same participant', function () {
    // Two invitations to the same person for the same document must not
    // collide, or revoking one would revoke the other.
    $a = participantSigner()->mint(1, 1, 0);
    $b = participantSigner()->mint(1, 1, 0);

    expect($a['token'])->not->toBe($b['token'])
        ->and($a['hash'])->not->toBe($b['hash']);
});

it('stores only a hash, and one that cannot be reversed to the link', function () {
    $minted = participantSigner()->mint(1, 1, 0);

    expect($minted['hash'])->toBe(hash('sha256', $minted['token']))
        ->and($minted['hash'])->toHaveLength(64)
        ->and($minted['token'])->not->toContain($minted['hash']);
});

it('rejects a token signed with a different secret', function () {
    $minted = participantSigner()->mint(1, 1, 0);
    $attacker = new ParticipantTokenSigner('a-different-secret', 1209600);

    expect(fn () => $attacker->verify($minted['token']))
        ->toThrow(InvalidParticipantTokenException::class);
});

it('rejects a token whose payload was edited after signing', function () {
    // The interesting forgery: swap the participant id to open someone
    // else's step while keeping a signature that was valid for your own.
    $minted = participantSigner()->mint(participantId: 1, submissionId: 1, revision: 0);
    [$payload, $signature] = explode('.', $minted['token']);

    $decoded = json_decode(base64_decode(strtr($payload, '-_', '+/') . '=='), true);
    $decoded['pid'] = 999;
    $forgedPayload = rtrim(strtr(base64_encode(json_encode(
        $decoded,
        JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE
    )), '+/', '-_'), '=');

    expect(fn () => participantSigner()->verify($forgedPayload . '.' . $signature))
        ->toThrow(InvalidParticipantTokenException::class, 'Token signature does not verify.');
});

it('reports expiry distinctly from forgery', function () {
    // The participant page offers "send me a new link" on expiry and must
    // not offer it on a forgery, so these cannot collapse into one error.
    $minted = participantSigner(ttl: 60)->mint(1, 1, 0, now: 1_000_000);

    try {
        participantSigner(ttl: 60)->verify($minted['token'], now: 1_000_061);
        throw new Exception('Expected the token to be rejected.');
    } catch (InvalidParticipantTokenException $e) {
        expect($e->reason)->toBe(InvalidParticipantTokenException::REASON_EXPIRED);
    }

    try {
        participantSigner()->verify('not-a-token');
        throw new Exception('Expected the token to be rejected.');
    } catch (InvalidParticipantTokenException $e) {
        expect($e->reason)->toBe(InvalidParticipantTokenException::REASON_MALFORMED);
    }
});

it('honours a per-step ttl override', function () {
    $minted = participantSigner(ttl: 1209600)->mint(1, 1, 0, ttlSeconds: 3600, now: 1_000_000);

    expect($minted['expires_at'])->toBe(1_003_600);
});

it('rejects structurally invalid tokens rather than guessing', function () {
    $cases = ['', 'no-separator', 'too.many.separators', 'not-base64!.not-base64!', '.'];

    foreach ($cases as $case) {
        expect(fn () => participantSigner()->verify($case))
            ->toThrow(InvalidParticipantTokenException::class);
    }
});

it('survives the url rewriting a corporate mail scanner performs', function () {
    // Safe Links and friends re-encode every link they forward. A token
    // containing '+', '/' or '=' would come back mangled and the manager
    // would see "invalid link" through no fault of their own.
    $minted = participantSigner()->mint(123, 456, 1);

    expect($minted['token'])->toMatch('/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/');

    $roundTripped = urldecode(urlencode($minted['token']));
    expect(participantSigner()->verify($roundTripped)['pid'])->toBe(123);
});

it('refuses to mint against nonsensical identifiers', function () {
    expect(fn () => participantSigner()->mint(0, 1, 0))->toThrow(InvalidArgumentException::class)
        ->and(fn () => participantSigner()->mint(1, 0, 0))->toThrow(InvalidArgumentException::class)
        ->and(fn () => participantSigner()->mint(1, 1, -1))->toThrow(InvalidArgumentException::class)
        ->and(fn () => participantSigner()->mint(1, 1, 0, ttlSeconds: 0))->toThrow(InvalidArgumentException::class);
});

it('refuses to construct without a secret', function () {
    expect(fn () => new ParticipantTokenSigner('', 60))->toThrow(InvalidArgumentException::class)
        ->and(fn () => new ParticipantTokenSigner('secret', 0))->toThrow(InvalidArgumentException::class);
});

it('does not accept a signer identity token as a signing link', function () {
    // Both formats are `base64url(json).base64url(hmac)`. If the secrets or
    // the `kind` check were shared, verifying an email for one form would
    // mint a credential that opens someone else's signing step.
    $identity = new \App\Services\Signature\SignerIdentityTokenSigner('test-secret-for-participants', 1800);
    $token = $identity->sign(1, 'someone@example.com');

    expect(fn () => participantSigner()->verify($token))
        ->toThrow(InvalidParticipantTokenException::class);
});
