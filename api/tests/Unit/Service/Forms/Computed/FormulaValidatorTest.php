<?php

use App\Service\Forms\Computed\FormulaValidator;

function validateFormula(string $formula, array $allowed = ['a', 'b'], ?string $self = null): array
{
    return (new FormulaValidator())->validate($formula, $allowed, $self);
}

it('accepts a simple reference formula', function () {
    $result = validateFormula('{a} + {b}');

    expect($result['valid'])->toBeTrue()
        ->and($result['references'])->toEqual(['a', 'b']);
});

it('accepts numeric literals, decimals and unary minus', function () {
    expect(validateFormula('{a} * 1.18')['valid'])->toBeTrue();
    expect(validateFormula('-{a} + .5')['valid'])->toBeTrue();
    expect(validateFormula('({a} + {b}) / 2')['valid'])->toBeTrue();
});

it('rejects an empty formula', function () {
    expect(validateFormula('   ')['error'])->toBe(FormulaValidator::ERROR_EMPTY);
});

it('rejects function syntax the engine cannot evaluate', function () {
    // The prompt lists the six functions the engine implements; anything else
    // the model invents would resolve to null for every respondent, so it has
    // to be reported as an unknown token rather than a vague syntax error.
    expect(validateFormula('SUM({a},{b})')['error'])->toBe(FormulaValidator::ERROR_UNKNOWN_TOKEN);
    expect(validateFormula('IF({a},1,2)')['error'])->toBe(FormulaValidator::ERROR_UNKNOWN_TOKEN);
    expect(validateFormula('CONCAT({a},{b})')['error'])->toBe(FormulaValidator::ERROR_UNKNOWN_TOKEN);
    expect(validateFormula('AVG({a},{b})')['error'])->toBe(FormulaValidator::ERROR_UNKNOWN_TOKEN);
});

it('rejects comparisons and percent signs', function () {
    expect(validateFormula('{a} > {b}')['error'])->toBe(FormulaValidator::ERROR_UNKNOWN_TOKEN);
    expect(validateFormula('{a} * 18%')['error'])->toBe(FormulaValidator::ERROR_UNKNOWN_TOKEN);
});

it('rejects a reference to a field that is not in the form', function () {
    expect(validateFormula('{a} + {ghost}')['error'])->toBe(FormulaValidator::ERROR_UNKNOWN_REFERENCE);
});

it('rejects a formula that references the field being defined', function () {
    expect(validateFormula('{a} + {self}', ['a', 'self'], 'self')['error'])
        ->toBe(FormulaValidator::ERROR_SELF_REFERENCE);
});

it('rejects malformed arithmetic', function () {
    expect(validateFormula('{a} +')['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
    expect(validateFormula('({a} + {b}')['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
    expect(validateFormula('{a}) + {b}')['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
    expect(validateFormula('{a} {b}')['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
    expect(validateFormula('{a} * / {b}')['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
});

it('rejects a formula longer than the engine will evaluate', function () {
    $long = '{a}' . str_repeat(' + 1', 400);

    expect(validateFormula($long)['error'])->toBe(FormulaValidator::ERROR_TOO_LONG);
});

it('deduplicates repeated references', function () {
    expect(validateFormula('{a} + {a} + {b}')['references'])->toEqual(['a', 'b']);
});

// The validator is the gate between "the model returned a string" and
// "we write it into field.formula". A formula it accepts but the engine
// resolves to null is the exact failure this class exists to prevent, so the
// two must agree — without the gate becoming so eager it rejects good formulas.
it('rejects unary plus, which the engine has no operator for', function () {
    $result = (new FormulaValidator())->validate('{a} + +{b}', ['a', 'b']);

    expect($result['valid'])->toBeFalse()
        ->and($result['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
});

it('rejects a formula that is null for every respondent', function () {
    $result = (new FormulaValidator())->validate('{a} / 0', ['a']);

    expect($result['valid'])->toBeFalse()
        ->and($result['error'])->toBe(FormulaValidator::ERROR_NOT_EVALUABLE);
});

it('keeps a formula that is only null for some answers', function () {
    // Null when qty is 1, perfectly valid otherwise: the respondent's data
    // decides, so authoring time must not.
    expect((new FormulaValidator())->validate('{price} / ({qty} - 1)', ['price', 'qty'])['valid'])
        ->toBeTrue();
});

it('keeps a formula whose references would collide under a shared stand-in', function () {
    // Substituting the same value for both references would make the
    // denominator zero and condemn a formula that is fine whenever a != b.
    expect((new FormulaValidator())->validate('{a} / ({b} - {a})', ['a', 'b'])['valid'])
        ->toBeTrue();
});

it('does not mistake two sampled roots for a formula that is always null', function () {
    // The old probe-based check tried a=2 and a=23. This denominator is zero at
    // exactly those two values and valid everywhere else, so sampling rejected a
    // legitimate formula with complete confidence.
    $formula = '{a} / (({a} - 2) * ({a} - 23))';

    expect((new FormulaValidator())->validate($formula, ['a'])['valid'])->toBeTrue();
});

it('still proves nested null expressions without sampling respondent values', function () {
    expect((new FormulaValidator())->validate('ABS({a} / 0)', ['a'])['error'])
        ->toBe(FormulaValidator::ERROR_NOT_EVALUABLE);

    expect((new FormulaValidator())->validate('MIN({a} / ({b} - {b}), 1)', ['a', 'b'])['error'])
        ->toBe(FormulaValidator::ERROR_NOT_EVALUABLE);
});
