<?php

use App\Service\Forms\FormRegex;

it('matches an Israeli date pattern that the old hardcoded slash delimiter broke', function () {
    // ^\d{2}/\d{2}/\d{4}$ is the pattern a form owner here writes first, and
    // wrapping it in /.../ made PCRE reject it outright -- so the condition
    // answered "no match" for every value, forever, while the builder preview
    // (JavaScript, no delimiters) showed it working.
    $pattern = '^\d{2}/\d{2}/\d{4}$';

    expect(FormRegex::matches($pattern, '07/03/2026'))->toBeTrue();
    expect(FormRegex::matches($pattern, '2026-03-07'))->toBeFalse();
    expect(FormRegex::isValid($pattern))->toBeTrue();
});

it('handles patterns containing several would-be delimiters', function () {
    expect(FormRegex::matches('^a/b~c$', 'a/b~c'))->toBeTrue();
    expect(FormRegex::matches('^https?://', 'https://formy.co.il'))->toBeTrue();
    expect(FormRegex::matches('^\d+%$', '50%'))->toBeTrue();
    expect(FormRegex::matches('^#\w+$', '#tag'))->toBeTrue();
});

it('compiles patterns without slashes exactly as before', function () {
    expect(FormRegex::compile('^\d{9}$'))->toBe('/^\d{9}$/u');
});

it('counts Hebrew characters rather than bytes', function () {
    // Four characters, eight bytes. Without the u modifier PCRE says no and
    // the browser says yes, and the form rejects a valid Hebrew answer.
    expect(FormRegex::matches('^.{4}$', 'שלום'))->toBeTrue();
    expect(FormRegex::matches('^.{8}$', 'שלום'))->toBeFalse();
});

it('matches Hebrew text against Hebrew character ranges', function () {
    expect(FormRegex::matches('^[א-ת\s]+$', 'תומר גל'))->toBeTrue();
    expect(FormRegex::matches('^[א-ת\s]+$', 'Tomer Gal'))->toBeFalse();
});

it('returns null for a pattern that cannot compile', function () {
    expect(FormRegex::matches('^[a-', 'anything'))->toBeNull();
    expect(FormRegex::matches('(((', 'anything'))->toBeNull();
    expect(FormRegex::isValid('^[a-'))->toBeFalse();
});

it('refuses patterns long enough to make PCRE do exponential work', function () {
    $long = str_repeat('a', FormRegex::MAX_PATTERN_LENGTH + 1);

    expect(FormRegex::compile($long))->toBeNull();
    expect(FormRegex::isValid($long))->toBeFalse();
    expect(FormRegex::isValid(str_repeat('a', FormRegex::MAX_PATTERN_LENGTH)))->toBeTrue();
});

it('refuses a pattern that occupies every delimiter', function () {
    expect(FormRegex::compile('/~#%!@;`='))->toBeNull();
});

it('treats an empty or missing pattern as unusable rather than matching everything', function () {
    expect(FormRegex::matches(null, 'x'))->toBeNull();
    expect(FormRegex::matches('', 'x'))->toBeNull();
    expect(FormRegex::isValid(null))->toBeFalse();
});

it('does not hang on a catastrophically backtracking pattern', function () {
    $start = microtime(true);

    // Classic exponential blowup. PCRE hits its backtrack limit and gives up,
    // which must surface as null rather than as a false "did not match".
    $result = FormRegex::matches('^(a+)+$', str_repeat('a', 40) . 'b');

    expect(microtime(true) - $start)->toBeLessThan(2.0);
    expect($result)->not->toBeTrue();
});

it('survives invalid UTF-8 in the submitted value', function () {
    // A malformed byte makes preg_match return false, which is not the same
    // answer as "did not match" and must not be reported as one.
    expect(FormRegex::matches('^.+$', "\xB1\x31"))->toBeNull();
});
