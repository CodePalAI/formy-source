<?php

use App\Integrations\Google\Sheets\SpreadsheetManager;

/**
 * Tab titles are chosen from form titles, which users write. Google rejects a
 * request outright when a title collides or carries an A1 metacharacter, and
 * that request is the one provisioning the integration — so these are the
 * failures that would leave someone with a Google Sheets card that never
 * finished setting up and no explanation.
 */
it('keeps a title that collides with nothing', function () {
    expect(SpreadsheetManager::uniqueSheetTitle('Registration', ['Sheet1', 'Notes']))
        ->toBe('Registration');
});

it('numbers a title two forms happen to share', function () {
    expect(SpreadsheetManager::uniqueSheetTitle('הרשמה', ['Sheet1', 'הרשמה']))
        ->toBe('הרשמה (2)');
});

it('keeps counting past the second collision', function () {
    expect(SpreadsheetManager::uniqueSheetTitle('הרשמה', ['הרשמה', 'הרשמה (2)', 'הרשמה (3)']))
        ->toBe('הרשמה (4)');
});

it('treats titles that differ only in case or padding as taken', function () {
    expect(SpreadsheetManager::uniqueSheetTitle('Registration', ['  registration ']))
        ->toBe('Registration (2)');
});

it('strips the characters A1 notation cannot express', function () {
    // [ ] : * ? / \ are rejected by Google in a sheet title.
    expect(SpreadsheetManager::uniqueSheetTitle('Q1: sales / marketing?', []))
        ->toBe('Q1 sales marketing');
});

it('falls back to a name when the form title survives as nothing', function () {
    expect(SpreadsheetManager::uniqueSheetTitle('///', []))->toBe('Form');
});

it('stays inside the length Google accepts', function () {
    $title = SpreadsheetManager::uniqueSheetTitle(str_repeat('a', 300), []);

    expect(mb_strlen($title))->toBeLessThanOrEqual(100);
});

it('quotes a title so a range stays parseable', function () {
    expect(SpreadsheetManager::quoteSheetTitle('Sheet1'))->toBe("'Sheet1'");
});

it('doubles an apostrophe inside a title', function () {
    // "Ali's answers" would otherwise close the quoted range early.
    expect(SpreadsheetManager::quoteSheetTitle("Ali's answers"))->toBe("'Ali''s answers'");
});
