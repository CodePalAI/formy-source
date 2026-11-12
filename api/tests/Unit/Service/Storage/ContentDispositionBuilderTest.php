<?php

use App\Service\Storage\ContentDispositionBuilder;

it('keeps the header ASCII-only for Hebrew filenames', function () {
    $header = ContentDispositionBuilder::attachment('tvps-dvkh-shyrvt-hjcqus-תגובה-173.pdf');

    expect($header)->toBe(mb_convert_encoding($header, 'ISO-8859-1', 'UTF-8'))
        ->and(preg_match('/[^\x20-\x7e]/', $header))->toBe(0)
        ->and($header)->toContain("filename*=utf-8''")
        ->and($header)->toContain('%D7%AA%D7%92%D7%95%D7%91%D7%94');
});

it('provides a usable ASCII fallback name', function () {
    $header = ContentDispositionBuilder::attachment('tvps-dvkh-shyrvt-hjcqus-תגובה-173.pdf');

    expect($header)->toStartWith('attachment; filename=tvps-dvkh-shyrvt-hjcqus-173.pdf;');
});

it('falls back to a generic name when nothing ASCII remains', function () {
    $header = ContentDispositionBuilder::attachment('קובץ');

    expect($header)->toStartWith('attachment; filename=download;');
});

// The case between the two above, and the common one for a Hebrew-language
// product: a name that is entirely non-Latin *except* for its extension.
// `Str::ascii()` leaves `.pdf` behind, which is not an empty string, so the
// old empty-check passed it through and clients that ignore `filename*` saved
// a file called `.pdf` — hidden on macOS and Linux, nameless elsewhere.
it('keeps the extension but not a bare dotfile when only it survives', function () {
    $header = ContentDispositionBuilder::attachment('טופס בקשה.pdf');

    expect($header)->toStartWith('attachment; filename=download.pdf;')
        ->and($header)->toContain("filename*=utf-8''")
        ->and(preg_match('/[^\x20-\x7e]/', $header))->toBe(0);
});

it('leaves plain ASCII filenames intact', function () {
    expect(ContentDispositionBuilder::attachment('report.pdf'))
        ->toBe('attachment; filename=report.pdf');
});
