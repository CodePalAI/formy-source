<?php

use App\Service\Auth\UserAgentFingerprint;

function ua(string $key): string
{
    return [
        'chrome_mac_131' => 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'chrome_mac_142' => 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_4_1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
        'firefox_mac' => 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0',
        'chrome_windows' => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'safari_ios_17' => 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1',
        'safari_ios_18' => 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1',
    ][$key];
}

it('ignores browser and platform version bumps', function (string $before, string $after) {
    expect(UserAgentFingerprint::normalize($before))
        ->toBe(UserAgentFingerprint::normalize($after));
})->with([
    'chrome major version + macOS upgrade' => [ua('chrome_mac_131'), ua('chrome_mac_142')],
    'ios point release' => [ua('safari_ios_17'), ua('safari_ios_18')],
]);

it('still distinguishes different browsers and platforms', function (string $a, string $b) {
    expect(UserAgentFingerprint::normalize($a))
        ->not->toBe(UserAgentFingerprint::normalize($b));
})->with([
    'chrome vs firefox' => [ua('chrome_mac_131'), ua('firefox_mac')],
    'mac vs windows' => [ua('chrome_mac_131'), ua('chrome_windows')],
    'desktop vs mobile' => [ua('chrome_mac_131'), ua('safari_ios_17')],
]);

it('matches a hash produced from a different version of the same browser', function () {
    expect(UserAgentFingerprint::matches(ua('chrome_mac_142'), UserAgentFingerprint::hash(ua('chrome_mac_131'))))
        ->toBeTrue();
});

it('matches legacy claims that hashed the raw user agent', function () {
    // Tokens minted before normalization must survive the deploy.
    expect(UserAgentFingerprint::matches(ua('chrome_mac_131'), Illuminate\Support\Facades\Hash::make(ua('chrome_mac_131'))))
        ->toBeTrue();
});

it('rejects a genuinely different client', function () {
    expect(UserAgentFingerprint::matches(ua('firefox_mac'), UserAgentFingerprint::hash(ua('chrome_mac_131'))))
        ->toBeFalse();
});

it('treats a missing claim as nothing to verify', function () {
    expect(UserAgentFingerprint::matches(ua('chrome_mac_131'), null))->toBeTrue()
        ->and(UserAgentFingerprint::matches(ua('chrome_mac_131'), ''))->toBeTrue();
});

it('normalizes a missing user agent to an empty string', function () {
    expect(UserAgentFingerprint::normalize(null))->toBe('');
});
