<?php

use App\Service\Forms\SpreadsheetFormulaGuard;

it('neutralizes formula prefixes hidden behind spreadsheet whitespace or controls', function (string $value) {
    expect(SpreadsheetFormulaGuard::escape($value))->toBe("'".$value);
})->with([
    '=1+1', '+SUM(1,2)', '-SUM(1,2)', '@SUM(1,2)', "\tname", "\rname", "\nname",
    " \t=1+1", "\u{feff}=1+1", "\u{200f}@SUM(1,2)", "\u{00a0}+SUM(1,2)", "\0=1+1",
]);

it('preserves ordinary literal content and the explicit legacy numeric contract', function () {
    foreach (['', 'ordinary', ' whitespace', "two\nlines", '00123', "'=literal"] as $value) {
        expect(SpreadsheetFormulaGuard::escape($value))->toBe($value);
    }
    expect(SpreadsheetFormulaGuard::escape('-5'))->toBe("'-5")
        ->and(SpreadsheetFormulaGuard::escape('-5', preserveNumeric: true))->toBe('-5')
        ->and(SpreadsheetFormulaGuard::escape('+972501234567', preserveNumeric: true))->toBe('+972501234567');
    expect(fn () => SpreadsheetFormulaGuard::escape("\xff"))->toThrow(InvalidArgumentException::class);
});
