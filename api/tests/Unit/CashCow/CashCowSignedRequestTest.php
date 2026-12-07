<?php

use App\Service\CashCow\CashCowDates;
use App\Service\CashCow\CashCowSignedRequest;
use App\Service\CashCow\InvalidSignedRequestException;
use Carbon\CarbonImmutable;

/*
|--------------------------------------------------------------------------
| CashCow's signed_request
|--------------------------------------------------------------------------
|
| The fixtures are built the way CashCow's own C# builds them (TripleDES ECB
| PKCS7 under MD5(app token), Base64, then .NET UrlTokenEncode), so these tests
| pin the algorithm on the wire, not just a round trip through our own code.
|
*/

const CASHCOW_TEST_APP_TOKEN = 'formy-test-app-token-7f3a';

function cashcowSigner(?int $appId = 8, int $maxAge = 900): CashCowSignedRequest
{
    return new CashCowSignedRequest(CASHCOW_TEST_APP_TOKEN, $appId, $maxAge, 4096);
}

/** Exactly what CashCow's Encrypt() + UrlTokenEncode would send. */
function cashcowWireRequest(string $plaintext, string $appToken = CASHCOW_TEST_APP_TOKEN): string
{
    $key = md5($appToken, true);
    $ciphertext = openssl_encrypt($plaintext, 'des-ede3-ecb', $key.substr($key, 0, 8), OPENSSL_RAW_DATA);

    return CashCowSignedRequest::urlTokenEncode(base64_encode($ciphertext));
}

function cashcowPayload(CarbonImmutable $issuedAt, array $overrides = []): string
{
    $fields = array_merge([
        'app' => '8',
        'account_token' => '"test-account-token"',
        'device' => '"desktop"',
        'date' => '"'.CashCowDates::toTicks($issuedAt).'"',
        'perms' => '"info,orders,customers,products,store_users"',
    ], $overrides);

    return '{'.implode(',', array_map(fn ($k, $v) => "{$k}:{$v}", array_keys($fields), $fields)).'}';
}

it('decodes the documented payload shape, unquoted keys and all', function () {
    $now = CarbonImmutable::parse('2026-10-16 09:00:00', 'UTC');

    $payload = cashcowSigner()->decode(cashcowWireRequest(cashcowPayload($now)), $now);

    expect($payload->appId)->toBe(8)
        ->and($payload->accountToken)->toBe('test-account-token')
        ->and($payload->device)->toBe('desktop')
        ->and($payload->permissions)->toBe(['info', 'orders', 'customers', 'products', 'store_users'])
        ->and($payload->issuedAt->equalTo($now))->toBeTrue();
});

it('round-trips through its own encoder, which the dev command relies on', function () {
    $now = CarbonImmutable::now();
    $signer = cashcowSigner();

    expect($signer->decode($signer->encode(cashcowPayload($now)), $now)->appId)->toBe(8);
});

it('decodes whichever UrlToken padding digit the length produces', function (int $length) {
    $now = CarbonImmutable::now();
    $token = 'XX-'.str_repeat('a', $length).'==';
    $request = cashcowWireRequest(cashcowPayload($now, ['account_token' => '"'.$token.'"']));

    expect(cashcowSigner()->decode($request, $now)->accountToken)->toBe($token);
})->with([1, 20, 44, 63]);

it('covers all three padding counts across those tokens', function () {
    $now = CarbonImmutable::now();
    $digits = collect(range(1, 64))
        ->map(fn ($length) => substr(cashcowWireRequest(cashcowPayload($now, ['account_token' => '"'.str_repeat('a', $length).'"'])), -1))
        ->unique()->sort()->values()->all();

    expect($digits)->toBe(['0', '1', '2']);
});

it('accepts the 2015 format without the UrlToken step', function () {
    $now = CarbonImmutable::now();
    $key = md5(CASHCOW_TEST_APP_TOKEN, true);
    $plainBase64 = base64_encode(openssl_encrypt(cashcowPayload($now), 'des-ede3-ecb', $key.substr($key, 0, 8), OPENSSL_RAW_DATA));

    expect(cashcowSigner()->decode($plainBase64, $now)->appId)->toBe(8)
        // A query string turns `+` into a space on the way in.
        ->and(cashcowSigner()->decode(str_replace('+', ' ', $plainBase64), $now)->appId)->toBe(8);
});

it('accepts strict JSON too, in case CashCow fixes its serializer', function () {
    $now = CarbonImmutable::now();
    $json = json_encode([
        'app' => 8,
        'account_token' => 'XX-json',
        'device' => 'mobile',
        'date' => CashCowDates::toTicks($now),
        'perms' => 'info,orders',
    ]);

    expect(cashcowSigner()->decode(cashcowWireRequest($json), $now)->device)->toBe('mobile');
});

it('refuses a request made with another app token', function () {
    $now = CarbonImmutable::now();

    cashcowSigner()->decode(cashcowWireRequest(cashcowPayload($now), 'someone-elses-token'), $now);
})->throws(InvalidSignedRequestException::class);

it('refuses a request for another app', function () {
    $now = CarbonImmutable::now();

    try {
        cashcowSigner(appId: 9)->decode(cashcowWireRequest(cashcowPayload($now)), $now);
        $this->fail('expected a refusal');
    } catch (InvalidSignedRequestException $e) {
        expect($e->reason)->toBe(InvalidSignedRequestException::WRONG_APP);
    }
});

it('refuses tampered ciphertext', function () {
    $now = CarbonImmutable::now();
    $request = cashcowWireRequest(cashcowPayload($now));
    $tampered = substr($request, 0, 10).($request[10] === 'A' ? 'B' : 'A').substr($request, 11);

    expect(fn () => cashcowSigner()->decode($tampered, $now))->toThrow(InvalidSignedRequestException::class);
});

it('refuses garbage, empty and oversized input without decrypting anything useful', function (string $input) {
    expect(fn () => cashcowSigner()->decode($input, CarbonImmutable::now()))
        ->toThrow(InvalidSignedRequestException::class);
})->with([
    'empty' => [''],
    'not base64' => ['!!!not-a-request!!!'],
    'base64 of nothing useful' => [CashCowSignedRequest::urlTokenEncode(base64_encode('hello'))],
    'oversized' => [str_repeat('A', 5000).'0'],
]);

it('refuses a payload without an account token', function () {
    $now = CarbonImmutable::now();

    try {
        cashcowSigner()->decode(cashcowWireRequest(cashcowPayload($now, ['account_token' => '""'])), $now);
        $this->fail('expected a refusal');
    } catch (InvalidSignedRequestException $e) {
        expect($e->reason)->toBe(InvalidSignedRequestException::MISSING_TOKEN);
    }
});

it('refuses a stale request and one from the future', function (string $offset) {
    $now = CarbonImmutable::parse('2026-10-16 09:00:00', 'UTC');
    $issued = $now->modify($offset);

    try {
        cashcowSigner(maxAge: 900)->decode(cashcowWireRequest(cashcowPayload($issued)), $now);
        $this->fail('expected a refusal');
    } catch (InvalidSignedRequestException $e) {
        expect($e->reason)->toBe(InvalidSignedRequestException::STALE);
    }
})->with([
    'an hour old' => ['-1 hour'],
    'a day old' => ['-1 day'],
    'ten minutes ahead' => ['+10 minutes'],
]);

it('accepts ticks written as Israel wall-clock time', function () {
    // CashCow does not say which zone its ticks are in. Israel is UTC+3 in
    // October, so local-time ticks read as UTC look three hours in the future.
    $now = CarbonImmutable::parse('2026-10-16 09:00:00', 'UTC');
    $israelWallClock = CarbonImmutable::parse($now->setTimezone('Asia/Jerusalem')->format('Y-m-d H:i:s'), 'UTC');

    $payload = cashcowSigner()->decode(cashcowWireRequest(cashcowPayload($israelWallClock)), $now);

    expect($payload->issuedAt->equalTo($now))->toBeTrue();
});

it('refuses decoding when no app token is configured', function () {
    $signer = new CashCowSignedRequest('', 8, 900, 4096);

    try {
        $signer->decode('anything0');
        $this->fail('expected a refusal');
    } catch (InvalidSignedRequestException $e) {
        expect($e->reason)->toBe(InvalidSignedRequestException::NOT_CONFIGURED);
    }
});

it('never prints the account token when dumped', function () {
    $now = CarbonImmutable::now();
    $payload = cashcowSigner()->decode(cashcowWireRequest(cashcowPayload($now)), $now);

    expect(print_r($payload, true))->not->toContain('JB0Vj61dbBm01');
});
