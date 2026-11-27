<?php

use App\Service\Forms\ExternalLinkSanitizer;

/**
 * These cases are written destination-first: the question every assertion asks
 * is "if the form owner clicks this, where do they land?" — not "does the string
 * look like a URL?". That framing is what separates this from the
 * `filter_var(..., FILTER_VALIDATE_URL)` check it replaced, which answered the
 * second question and let the first go unexamined.
 */
describe('ExternalLinkSanitizer', function () {
    beforeEach(function () {
        $this->sanitizer = new ExternalLinkSanitizer();
    });

    describe('scheme handling', function () {
        it('accepts http and https', function () {
            expect($this->sanitizer->url('http://example.com'))->toBe('http://example.com');
            expect($this->sanitizer->url('https://example.com'))->toBe('https://example.com');
        });

        it('rejects javascript: URLs', function () {
            // FILTER_VALIDATE_URL considers every one of these well-formed.
            expect($this->sanitizer->url('javascript:alert(1)'))->toBeNull();
            expect($this->sanitizer->url('javascript://example.com/%0Aalert(1)'))->toBeNull();
        });

        it('rejects javascript: regardless of casing', function () {
            expect($this->sanitizer->url('JavaScript:alert(1)'))->toBeNull();
            expect($this->sanitizer->url('JAVASCRIPT:alert(1)'))->toBeNull();
            expect($this->sanitizer->url('jAvAsCrIpT:alert(1)'))->toBeNull();
        });

        it('rejects data: URLs', function () {
            expect($this->sanitizer->url('data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=='))->toBeNull();
            expect($this->sanitizer->url('data:text/plain,hello'))->toBeNull();
        });

        it('rejects file: URLs that would expose local paths', function () {
            expect($this->sanitizer->url('file:///etc/passwd'))->toBeNull();
            expect($this->sanitizer->url('file://C:/Windows/System32'))->toBeNull();
        });

        it('rejects other exotic schemes', function () {
            expect($this->sanitizer->url('vbscript:msgbox(1)'))->toBeNull();
            expect($this->sanitizer->url('ftp://example.com/file.txt'))->toBeNull();
            expect($this->sanitizer->url('tel:+972501234567'))->toBeNull();
            expect($this->sanitizer->url('mailto:someone@example.com'))->toBeNull();
        });

        it('normalizes an uppercase scheme to lowercase', function () {
            expect($this->sanitizer->url('HTTPS://example.com'))->toBe('https://example.com');
            expect($this->sanitizer->url('Http://example.com'))->toBe('http://example.com');
        });
    });

    describe('credential-based spoofing', function () {
        it('rejects a URL whose userinfo mimics a trusted host', function () {
            // Reads as formy.co.il, resolves to evil.com.
            expect($this->sanitizer->url('https://formy.co.il@evil.com'))->toBeNull();
        });

        it('rejects userinfo with an explicit password', function () {
            expect($this->sanitizer->url('https://user:pass@evil.com/path'))->toBeNull();
        });

        it('rejects scheme-less userinfo spoofing', function () {
            // Must survive the https:// upgrade path too, not just the explicit
            // scheme path.
            expect($this->sanitizer->url('formy.co.il@evil.com'))->toBeNull();
        });

        it('keeps an at-sign in the path, which is harmless', function () {
            expect($this->sanitizer->url('https://example.com/@handle'))
                ->toBe('https://example.com/@handle');
        });
    });

    describe('control and format characters', function () {
        it('rejects embedded newlines and tabs', function () {
            expect($this->sanitizer->url("https://example.com/\nevil"))->toBeNull();
            expect($this->sanitizer->url("https://example.com/\tevil"))->toBeNull();
            expect($this->sanitizer->url("java\nscript:alert(1)"))->toBeNull();
        });

        it('rejects null bytes', function () {
            expect($this->sanitizer->url("https://example.com\0.evil.com"))->toBeNull();
        });

        it('rejects bidi override characters used to disguise the destination', function () {
            // U+202E flips the rendering of everything after it, so a hostile
            // host can be made to read like a friendly one.
            expect($this->sanitizer->url("https://example.com/\u{202E}gnp.exe"))->toBeNull();
            expect($this->sanitizer->url("https://\u{202D}evil.com"))->toBeNull();
        });

        it('rejects non-breaking and other unicode spaces', function () {
            expect($this->sanitizer->url("https://example\u{00A0}.com"))->toBeNull();
            expect($this->sanitizer->url("https://example\u{2003}.com"))->toBeNull();
        });

        it('trims ordinary surrounding whitespace before judging', function () {
            expect($this->sanitizer->url('  https://example.com  '))->toBe('https://example.com');
            expect($this->sanitizer->url("\n https://example.com \t"))->toBe('https://example.com');
        });

        it('rejects an interior space', function () {
            expect($this->sanitizer->url('https://exa mple.com'))->toBeNull();
        });
    });

    describe('scheme-less input', function () {
        it('upgrades a bare hostname to https', function () {
            expect($this->sanitizer->url('example.com'))->toBe('https://example.com');
            expect($this->sanitizer->url('www.example.co.il/form'))->toBe('https://www.example.co.il/form');
        });

        it('does not upgrade a protocol-relative reference', function () {
            // Ambiguous in an email: there is no page scheme to inherit.
            expect($this->sanitizer->url('//evil.com'))->toBeNull();
        });

        it('does not turn ordinary prose into a link', function () {
            expect($this->sanitizer->url('not a url'))->toBeNull();
            expect($this->sanitizer->url('hello'))->toBeNull();
            expect($this->sanitizer->url('12345'))->toBeNull();
            expect($this->sanitizer->url('/just/a/path'))->toBeNull();
            expect($this->sanitizer->url('?query=only'))->toBeNull();
        });
    });

    describe('hebrew and internationalized URLs', function () {
        it('links a Hebrew path, which the previous validator silently dropped', function () {
            expect($this->sanitizer->url('https://example.co.il/טופס-הרשמה'))
                ->toBe('https://example.co.il/טופס-הרשמה');
        });

        it('links a Hebrew hostname', function () {
            expect($this->sanitizer->url('https://דוגמה.co.il'))->toBe('https://דוגמה.co.il');
        });

        it('links the punycode form of the same host', function () {
            expect($this->sanitizer->url('https://xn--4dbrk0ce.co.il'))
                ->toBe('https://xn--4dbrk0ce.co.il');
        });

        it('links other non-Latin scripts', function () {
            expect($this->sanitizer->url('https://例え.jp/ページ'))->toBe('https://例え.jp/ページ');
            expect($this->sanitizer->url('https://пример.рф'))->toBe('https://пример.рф');
        });

        it('preserves a Hebrew query string', function () {
            expect($this->sanitizer->url('https://example.co.il/search?q=טופס'))
                ->toBe('https://example.co.il/search?q=טופס');
        });
    });

    describe('host validation', function () {
        it('accepts a bracketed IPv6 literal', function () {
            expect($this->sanitizer->url('https://[::1]/path'))->toBe('https://[::1]/path');
            expect($this->sanitizer->url('https://[2001:db8::1]:8443/x'))
                ->toBe('https://[2001:db8::1]:8443/x');
        });

        it('rejects bracketed text that only resembles IPv6', function () {
            expect($this->sanitizer->url('https://[:::]/path'))->toBeNull();
            expect($this->sanitizer->url('https://[1.2.3.4]/path'))->toBeNull();
            expect($this->sanitizer->url('https://[2001:db8::xyz]/path'))->toBeNull();
        });

        it('accepts an IPv4 host', function () {
            expect($this->sanitizer->url('http://192.168.1.1:3000/admin'))
                ->toBe('http://192.168.1.1:3000/admin');
        });

        it('rejects empty labels and stray separators', function () {
            expect($this->sanitizer->url('https://example..com'))->toBeNull();
            expect($this->sanitizer->url('https://.example.com'))->toBeNull();
            expect($this->sanitizer->url('https://-example.com'))->toBeNull();
            expect($this->sanitizer->url('https://example.com-'))->toBeNull();
        });

        it('rejects a missing host', function () {
            expect($this->sanitizer->url('https://'))->toBeNull();
            expect($this->sanitizer->url('https:///path'))->toBeNull();
        });

        it('lowercases the host so two spellings cannot look like two places', function () {
            expect($this->sanitizer->url('https://ExAmPlE.COM/KeepCase'))
                ->toBe('https://example.com/KeepCase');
        });

        it('rejects an out-of-range port', function () {
            expect($this->sanitizer->url('https://example.com:99999'))->toBeNull();
            expect($this->sanitizer->url('https://example.com:0'))->toBeNull();
        });
    });

    describe('length and type limits', function () {
        it('rejects a URL beyond the length ceiling', function () {
            $long = 'https://example.com/' . str_repeat('a', ExternalLinkSanitizer::MAX_URL_LENGTH);
            expect($this->sanitizer->url($long))->toBeNull();
        });

        it('accepts a URL right at the ceiling', function () {
            $prefix = 'https://example.com/';
            $atLimit = $prefix . str_repeat('a', ExternalLinkSanitizer::MAX_URL_LENGTH - strlen($prefix));
            expect(mb_strlen($atLimit))->toBe(ExternalLinkSanitizer::MAX_URL_LENGTH);
            expect($this->sanitizer->url($atLimit))->toBe($atLimit);
        });

        it('rejects non-scalar and empty input', function () {
            expect($this->sanitizer->url(null))->toBeNull();
            expect($this->sanitizer->url([]))->toBeNull();
            expect($this->sanitizer->url(['https://example.com']))->toBeNull();
            expect($this->sanitizer->url(''))->toBeNull();
            expect($this->sanitizer->url('   '))->toBeNull();
        });
    });

    describe('structure preservation', function () {
        it('keeps path, query and fragment intact', function () {
            $url = 'https://example.com/a/b?x=1&y=2#section';
            expect($this->sanitizer->url($url))->toBe($url);
        });

        it('does not invent a trailing slash', function () {
            expect($this->sanitizer->url('https://example.com'))->toBe('https://example.com');
        });

        it('keeps an explicit non-default port', function () {
            expect($this->sanitizer->url('https://example.com:8443/x'))->toBe('https://example.com:8443/x');
        });
    });

    describe('email addresses', function () {
        it('accepts an ordinary address', function () {
            expect($this->sanitizer->email('someone@example.com'))->toBe('someone@example.com');
            expect($this->sanitizer->email('  someone@example.com '))->toBe('someone@example.com');
        });

        it('rejects mailto parameter injection', function () {
            // Would let a respondent add a bcc to a message the owner composes.
            expect($this->sanitizer->email('victim@example.com?bcc=attacker@evil.com'))->toBeNull();
            expect($this->sanitizer->email('victim@example.com?subject=urgent&body=pay'))->toBeNull();
        });

        it('rejects header injection attempts', function () {
            expect($this->sanitizer->email("victim@example.com\r\nBcc: attacker@evil.com"))->toBeNull();
            expect($this->sanitizer->email("victim@example.com\nX-Header: x"))->toBeNull();
        });

        it('rejects malformed addresses', function () {
            expect($this->sanitizer->email('not-an-email'))->toBeNull();
            expect($this->sanitizer->email('@example.com'))->toBeNull();
            expect($this->sanitizer->email('someone@'))->toBeNull();
            expect($this->sanitizer->email('someone@@example.com'))->toBeNull();
        });

        it('rejects an address beyond the RFC length ceiling', function () {
            $long = str_repeat('a', ExternalLinkSanitizer::MAX_EMAIL_LENGTH) . '@example.com';
            expect($this->sanitizer->email($long))->toBeNull();
        });

        it('rejects non-scalar and empty input', function () {
            expect($this->sanitizer->email(null))->toBeNull();
            expect($this->sanitizer->email([]))->toBeNull();
            expect($this->sanitizer->email(''))->toBeNull();
        });
    });

    describe('malformed encoding', function () {
        it('rejects invalid UTF-8 byte sequences', function () {
            // Every check after this point uses the `u` modifier, and
            // preg_match returns false rather than throwing on invalid UTF-8 —
            // which reads as "no match" and would wave the value through.
            expect($this->sanitizer->url("https://example.com/\xC3\x28"))->toBeNull();
            expect($this->sanitizer->url("https://exa\xFFmple.com"))->toBeNull();
            expect($this->sanitizer->url("https://example.com/\x80\x80"))->toBeNull();
        });

        it('rejects a truncated multi-byte sequence', function () {
            // A Hebrew character's lead byte with its continuation byte removed.
            expect($this->sanitizer->url("https://example.com/\xD7"))->toBeNull();
        });

        it('rejects invalid UTF-8 in an email address', function () {
            expect($this->sanitizer->email("someone\xC3\x28@example.com"))->toBeNull();
        });
    });

    describe('authority parsing', function () {
        it('rejects an unclosed IPv6 bracket', function () {
            expect($this->sanitizer->url('https://[::1/path'))->toBeNull();
        });

        it('rejects trailing garbage after an IPv6 bracket', function () {
            expect($this->sanitizer->url('https://[::1]x/path'))->toBeNull();
        });

        it('rejects a non-numeric port', function () {
            expect($this->sanitizer->url('https://example.com:abc/'))->toBeNull();
            expect($this->sanitizer->url('https://example.com:80x/'))->toBeNull();
        });

        it('rejects an empty port', function () {
            expect($this->sanitizer->url('https://example.com:/path'))->toBeNull();
        });

        it('rejects a bare IPv6 address written without brackets', function () {
            expect($this->sanitizer->url('https://::1/'))->toBeNull();
        });

        it('rejects a scheme with no authority', function () {
            expect($this->sanitizer->url('https:example.com'))->toBeNull();
            expect($this->sanitizer->url('http:/example.com'))->toBeNull();
        });

        it('keeps a colon that appears in the path rather than the authority', function () {
            expect($this->sanitizer->url('https://example.com/a:b'))->toBe('https://example.com/a:b');
        });

        it('keeps a question mark inside the fragment', function () {
            expect($this->sanitizer->url('https://example.com/p#a?b'))->toBe('https://example.com/p#a?b');
        });

        it('does not confuse a query-string at-sign with userinfo', function () {
            expect($this->sanitizer->url('https://example.com/p?to=a@b.com'))
                ->toBe('https://example.com/p?to=a@b.com');
        });
    });
});

/**
 * The vectors the client's port (`externalLinkUrl()`, `externalLinkEmail()`) is
 * held to as well: the owner's submissions screen links exactly what their
 * notification email does.
 *
 * @see client/test/fixtures/external-link-vectors.json
 * @see client/test/unit/external-link-url.test.ts
 */
function externalLinkVectors(string $kind): array
{
    // Relative to this file: Pest unit tests do not boot the application.
    $path = __DIR__ . '/../../../../../client/test/fixtures/external-link-vectors.json';

    if (! is_file($path)) {
        throw new RuntimeException("External link fixture not found at {$path}.");
    }

    $vectors = json_decode((string) file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);

    return collect($vectors[$kind])
        ->mapWithKeys(fn (array $case) => [$case['name'] => [$case]])
        ->all();
}

it('links exactly the urls the client links', function (array $case) {
    expect((new ExternalLinkSanitizer())->url($case['input']))->toBe($case['expected']);
})->with(externalLinkVectors('url'));

it('links exactly the email addresses the client links', function (array $case) {
    expect((new ExternalLinkSanitizer())->email($case['input']))->toBe($case['expected']);
})->with(externalLinkVectors('email'));

it('reads the escaped invisible characters in the vectors', function () {
    $inputs = collect(externalLinkVectors('url'))->map(fn (array $case) => $case[0]['input']);

    expect($inputs['a right-to-left override in the label'])->toBe("https://example.com/\u{202E}gnp.exe")
        ->and($inputs['a zero-width space'])->toBe("https://example.com/\u{200B}x");
});
