<?php

use App\Service\Forms\BidiIsolate;
use App\Service\Forms\FormSubmissionFormatter;

/**
 * A `url` or `email` answer is free text typed by whoever filled in the form,
 * and the notification email that renders it is read by the form owner — the
 * one person with a standing reason to trust anything their own form produces.
 * That makes a submitted link an unusually effective phishing carrier, so these
 * cases assert on the rendered markup rather than on the sanitizer in
 * isolation: what matters is what actually reaches the inbox.
 *
 * Both of the formatter's output methods are covered. `getFieldsWithValue()` is
 * the live email path; `getCleanKeyValue()` had no link-enabling caller, and
 * that is exactly why its unescaped `<a href>` interpolation survived as long as
 * it did. The tests below pin both so a future caller cannot reintroduce the
 * sink by enabling a flag.
 */
function linkForm($test, string $type = 'url')
{
    $user = $test->actingAsUser();
    $workspace = $test->createUserWorkspace($user);

    return $test->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'contact',
                'name' => 'Contact',
                'type' => $type,
            ],
        ],
    ]);
}

function renderedLink($form, $value): string
{
    $fields = (new FormSubmissionFormatter($form, ['contact' => $value]))
        ->outputStringsOnly()
        ->createLinks()
        ->getFieldsWithValue();

    return $fields[0]['value'];
}

function renderedCleanLink($form, $value): string
{
    $clean = (new FormSubmissionFormatter($form, ['contact' => $value]))
        ->outputStringsOnly()
        ->createLinks()
        ->getCleanKeyValue();

    // This method suffixes every key with the field id to avoid name clashes,
    // so the single entry is read positionally rather than by a hardcoded key.
    return (string) reset($clean);
}

describe('dangerous schemes', function () {
    it('does not render a javascript: answer as a clickable link', function () {
        $markup = renderedLink(linkForm($this), 'javascript:alert(1)');

        expect($markup)->not->toContain('<a ')
            ->and($markup)->not->toContain('href')
            ->and($markup)->toContain('javascript:alert(1)');
    });

    it('does not render a data: answer as a clickable link', function () {
        $markup = renderedLink(linkForm($this), 'data:text/html;base64,PHNjcmlwdD4=');

        expect($markup)->not->toContain('<a ')
            ->and($markup)->not->toContain('href');
    });

    it('does not render a file: answer as a clickable link', function () {
        expect(renderedLink(linkForm($this), 'file:///etc/passwd'))->not->toContain('<a ');
    });

    it('closes the same hole on the getCleanKeyValue path', function () {
        // This path used to interpolate the raw answer straight into an href.
        $markup = renderedCleanLink(linkForm($this), 'javascript:alert(1)');

        expect($markup)->not->toContain('<a ')
            ->and($markup)->not->toContain('href');
    });
});

describe('markup injection', function () {
    it('escapes an answer that tries to close the anchor and open a script', function () {
        $markup = renderedLink(linkForm($this), '"><script>alert(1)</script>');

        expect($markup)->not->toContain('<script')
            ->and($markup)->toContain('&lt;script');
    });

    it('escapes an injected event handler', function () {
        $markup = renderedLink(linkForm($this), '" onmouseover="alert(1)');

        expect($markup)->not->toContain('onmouseover="alert(1)"');
    });

    it('escapes injection on the getCleanKeyValue path too', function () {
        $markup = renderedCleanLink(linkForm($this), '"><img src=x onerror=alert(1)>');

        expect($markup)->not->toContain('<img')
            ->and($markup)->toContain('&lt;img');
    });

    it('escapes an injected mailto attribute break', function () {
        $markup = renderedLink(linkForm($this, 'email'), '"><script>alert(1)</script>@x.com');

        expect($markup)->not->toContain('<script');
    });
});

describe('look-alike destinations', function () {
    it('refuses to link a userinfo-spoofed host', function () {
        $markup = renderedLink(linkForm($this), 'https://formy.co.il@evil.com');

        expect($markup)->not->toContain('<a ')
            ->and($markup)->not->toContain('evil.com"');
    });

    it('shows the true destination as the label', function () {
        // Label and href must agree; a divergence between them is the whole
        // mechanism behind a disguised link.
        $markup = renderedLink(linkForm($this), 'HTTPS://ExAmPlE.com/Path');

        expect($markup)->toContain('href="https://example.com/Path"')
            ->and($markup)->toContain('>https://example.com/Path<');
    });
});

describe('legitimate links still work', function () {
    it('links an ordinary https URL', function () {
        $markup = renderedLink(linkForm($this), 'https://example.com/page');

        expect($markup)->toContain('href="https://example.com/page"');
    });

    it('links a scheme-less host by upgrading it to https', function () {
        expect(renderedLink(linkForm($this), 'example.co.il'))
            ->toContain('href="https://example.co.il"');
    });

    it('links a Hebrew URL that the old validator silently dropped', function () {
        // FILTER_VALIDATE_URL rejects every non-ASCII URL, so an Israeli
        // respondent's link used to arrive as inert text while the ASCII
        // equivalent became clickable.
        $markup = renderedLink(linkForm($this), 'https://example.co.il/טופס-הרשמה');

        expect($markup)->toContain('href="https://example.co.il/טופס-הרשמה"');
    });

    it('links an email address', function () {
        expect(renderedLink(linkForm($this, 'email'), 'someone@example.com'))
            ->toContain('href="mailto:someone@example.com"');
    });

    it('URI-encodes the mailto recipient without changing the visible address', function () {
        $markup = renderedLink(linkForm($this, 'email'), 'forms+vip@example.com');

        expect($markup)->toContain('href="mailto:forms%2Bvip@example.com"')
            ->and($markup)->toContain('>forms+vip@example.com<');
    });

    it('leaves a rejected answer visible as plain text rather than dropping it', function () {
        // The owner should still be able to read what was submitted and judge
        // it; silently blanking the field would hide the attempt.
        expect(renderedLink(linkForm($this), 'not a url'))->toContain('not a url');
    });
});

describe('bidi isolation of links', function () {
    it('isolates a link when the consumer asks for display output', function () {
        $form = linkForm($this);

        $fields = (new FormSubmissionFormatter($form, ['contact' => 'https://example.com/page']))
            ->outputStringsOnly()
            ->createLinks()
            ->isolateRtlUnsafeValues()
            ->getFieldsWithValue();

        $value = $fields[0]['value'];

        expect($value)->toStartWith(BidiIsolate::LRI)
            ->and($value)->toEndWith(BidiIsolate::PDI)
            ->and(BidiIsolate::strip($value))->toContain('href="https://example.com/page"');
    });

    it('isolates an email link as well', function () {
        $form = linkForm($this, 'email');

        $fields = (new FormSubmissionFormatter($form, ['contact' => 'someone@example.com']))
            ->outputStringsOnly()
            ->createLinks()
            ->isolateRtlUnsafeValues()
            ->getFieldsWithValue();

        expect($fields[0]['value'])->toStartWith(BidiIsolate::LRI);
    });

    it('isolates a rejected value too, since it is still Latin text in a Hebrew body', function () {
        $form = linkForm($this);

        $fields = (new FormSubmissionFormatter($form, ['contact' => 'javascript:alert(1)']))
            ->outputStringsOnly()
            ->createLinks()
            ->isolateRtlUnsafeValues()
            ->getFieldsWithValue();

        expect($fields[0]['value'])->toStartWith(BidiIsolate::LRI);
    });

    it('leaves links free of control characters for exports and webhooks', function () {
        // Exports and webhook payloads are data. A stray U+2066 in a CSV cell or
        // a JSON string is a corruption, not a formatting nicety.
        $markup = renderedLink(linkForm($this), 'https://example.com/page');

        expect($markup)->not->toContain(BidiIsolate::LRI)
            ->and($markup)->not->toContain(BidiIsolate::PDI);
    });
});

/**
 * These links only ever reach an email body, but a webmail client renders that
 * body in a browser — so the ordinary anchor hardening still applies. The
 * destination is a string a stranger typed into a public form, which is the
 * definition of an untrusted link.
 */
describe('anchor hardening', function () {
    it('marks an external link noopener and noreferrer', function () {
        $markup = renderedLink(linkForm($this), 'https://example.com/page');

        expect($markup)->toContain('rel="noopener noreferrer"');
    });

    it('puts the rel on the same anchor as the href', function () {
        $markup = renderedLink(linkForm($this), 'https://example.com/page');

        expect($markup)->toMatch('/<a href="[^"]+" rel="noopener noreferrer">/');
    });

    it('hardens the getCleanKeyValue path as well', function () {
        expect(renderedCleanLink(linkForm($this), 'https://example.com'))
            ->toContain('rel="noopener noreferrer"');
    });

    it('hardens a scheme-less host once it is upgraded', function () {
        expect(renderedLink(linkForm($this), 'example.co.il'))
            ->toContain('rel="noopener noreferrer"');
    });

    it('leaves a mailto link undecorated', function () {
        $markup = renderedLink(linkForm($this, 'email'), 'someone@example.com');

        // `rel` has no meaning on a mail client handoff; emitting it anyway
        // would be cargo cult, and it is the kind of noise spam heuristics read.
        expect($markup)->toContain('href="mailto:someone@example.com"');
        expect($markup)->not->toContain('rel=');
    });

    it('never emits a target that would open a tab we do not control', function () {
        // A `target` is the client's decision in email. Setting it here would
        // only matter in webmail, where it is exactly the tabnabbing surface.
        expect(renderedLink(linkForm($this), 'https://example.com'))
            ->not->toContain('target=');
    });

    it('does not decorate a value it refused to link', function () {
        $markup = renderedLink(linkForm($this), 'javascript:alert(1)');

        expect($markup)->not->toContain('<a ');
        expect($markup)->not->toContain('rel=');
    });

    it('emits exactly one rel per anchor', function () {
        $markup = renderedLink(linkForm($this), 'https://example.com');

        expect(substr_count($markup, 'rel='))->toBe(1);
        expect(substr_count($markup, '<a '))->toBe(1);
    });
});
