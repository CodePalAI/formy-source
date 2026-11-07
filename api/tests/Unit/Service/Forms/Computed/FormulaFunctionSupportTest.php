<?php

use App\Service\AI\Prompts\Form\FormFieldSchemas;
use App\Service\AI\Prompts\Form\GenerateFormulaPrompt;
use App\Service\Forms\Computed\ArithmeticExpressionEvaluator;
use App\Service\Forms\Computed\FormulaValidator;

/**
 * The evaluator grammar, the static validator and the text the AI model is
 * shown are three descriptions of one language. They drifted once already:
 * `FormFieldSchemas` advertised `SUM, IF, CONCAT, LEN, UPPER, LOWER` and
 * comparisons at a time when the engine implemented none of them, so a model
 * that followed its instructions produced a formula the validator then
 * rejected — the author saw "generation failed" for a formula the tool itself
 * had asked for.
 *
 * These tests pin all three to each other.
 */
function computedFormulaSchemaDescription(): string
{
    $description = FormFieldSchemas::FIELD_TYPE_DEFINITIONS['computedProperty']['properties']['formula']['description'] ?? null;

    if (!is_string($description)) {
        throw new RuntimeException(
            'The computed block schema no longer exposes a formula description. It is what tells the '
            . 'model which functions exist; update this guard rather than deleting it.'
        );
    }

    return $description;
}

function validateFunctionFormula(string $formula, array $allowed = ['a', 'b'], ?string $self = 'c'): array
{
    return (new FormulaValidator())->validate($formula, $allowed, $self);
}

describe('function support in the validator', function () {
    it('accepts every function the evaluator implements', function (string $name) {
        // One argument is legal for all six, so the same shape exercises each.
        $result = validateFunctionFormula("{$name}({a})");

        expect($result['valid'])->toBeTrue("{$name}({a}) should be a valid formula");
        expect($result['references'])->toBe(['a']);
    })->with(array_keys(ArithmeticExpressionEvaluator::FUNCTIONS));

    it('accepts a function called in lower and mixed case', function () {
        expect(validateFunctionFormula('round({a}, 2)')['valid'])->toBeTrue();
        expect(validateFunctionFormula('MiN({a}, {b})')['valid'])->toBeTrue();
        expect(validateFunctionFormula('abs({a})')['valid'])->toBeTrue();
    });

    it('accepts functions nested in each other and in arithmetic', function () {
        expect(validateFunctionFormula('MIN(MAX({a}, 0), 100)')['valid'])->toBeTrue();
        expect(validateFunctionFormula('ROUND({a} * 1.17, 2)')['valid'])->toBeTrue();
        expect(validateFunctionFormula('2 * ABS({a} - {b}) + 1')['valid'])->toBeTrue();
        expect(validateFunctionFormula('-MIN({a}, {b})')['valid'])->toBeTrue();
        expect(validateFunctionFormula('MIN(-{a}, {b})')['valid'])->toBeTrue();
        expect(validateFunctionFormula('MIN(({a}), {b})')['valid'])->toBeTrue();
    });

    it('collects references from inside a call', function () {
        expect(validateFunctionFormula('MAX({a}, {b})')['references'])->toBe(['a', 'b']);
    });

    it('still rejects a self reference inside a call', function () {
        expect(validateFunctionFormula('MIN({a}, {c})', ['a', 'c'], 'c')['error'])
            ->toBe(FormulaValidator::ERROR_SELF_REFERENCE);
    });

    it('still rejects an unknown reference inside a call', function () {
        expect(validateFunctionFormula('MIN({a}, {ghost})')['error'])
            ->toBe(FormulaValidator::ERROR_UNKNOWN_REFERENCE);
    });
});

describe('function arity in the validator', function () {
    it('rejects a call with no arguments', function (string $name) {
        expect(validateFunctionFormula("{$name}()")['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
    })->with(array_keys(ArithmeticExpressionEvaluator::FUNCTIONS));

    it('rejects a second argument for the single-argument functions', function (string $name) {
        expect(validateFunctionFormula("{$name}({a}, {b})")['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
    })->with(['ABS', 'CEIL', 'FLOOR']);

    it('rejects a third argument for ROUND', function () {
        expect(validateFunctionFormula('ROUND({a}, 2, 3)')['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
    });

    it('accepts one or two arguments for ROUND', function () {
        expect(validateFunctionFormula('ROUND({a})')['valid'])->toBeTrue();
        expect(validateFunctionFormula('ROUND({a}, 2)')['valid'])->toBeTrue();
    });

    it('accepts many arguments for the variadic functions', function (string $name) {
        expect(validateFunctionFormula("{$name}({a}, {b}, 1, 2, 3, 4, 5)")['valid'])->toBeTrue();
    })->with(['MIN', 'MAX']);
});

describe('malformed calls', function () {
    it('rejects a name that is not a function Formy implements', function (string $formula) {
        // Reported as an unknown *token*, not a syntax error: the author needs
        // to be told the name does not exist, not that their brackets are off.
        expect(validateFunctionFormula($formula)['error'])->toBe(FormulaValidator::ERROR_UNKNOWN_TOKEN);
    })->with([
        'SUM({a}, {b})',
        'IF({a}, 1, 2)',
        'CONCAT({a}, {b})',
        'AVG({a}, {b})',
        'LEN({a})',
        'UPPER({a})',
        'SQRT({a})',
        'POW({a}, 2)',
    ]);

    it('rejects a bare name with no call brackets', function () {
        expect(validateFunctionFormula('MIN')['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
        expect(validateFunctionFormula('MIN {a}')['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
        expect(validateFunctionFormula('{a} + MIN')['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
    });

    it('rejects a comma outside any call', function () {
        expect(validateFunctionFormula('({a}, {b})')['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
        expect(validateFunctionFormula('{a}, {b}')['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
    });

    it('rejects a missing argument around a comma', function () {
        expect(validateFunctionFormula('MIN(, {a})')['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
        expect(validateFunctionFormula('MIN({a}, )')['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
        expect(validateFunctionFormula('MIN({a},, {b})')['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
    });

    it('rejects unbalanced call brackets', function () {
        expect(validateFunctionFormula('MIN({a}, {b}')['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
        expect(validateFunctionFormula('MIN {a}, {b})')['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
    });

    it('rejects a call standing where an operator belongs', function () {
        // `{a} MIN({b})` is the adjacency the placeholder skeleton exists for:
        // substituting values would turn it into a single number.
        expect(validateFunctionFormula('{a} MIN({b})')['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
        expect(validateFunctionFormula('MIN({a}) MAX({b})')['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
        expect(validateFunctionFormula('MIN({a}) {b}')['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
    });

    it('rejects an operator with a missing operand around a call', function () {
        expect(validateFunctionFormula('MIN({a}) +')['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
        expect(validateFunctionFormula('* MIN({a})')['error'])->toBe(FormulaValidator::ERROR_SYNTAX);
    });

    it('requires a function name to be immediately followed by an opening parenthesis', function () {
        $evaluator = new ArithmeticExpressionEvaluator();

        expect($evaluator->evaluate('MIN 1'))->toBeNull()
            ->and($evaluator->evaluate('ROUND + 2'))->toBeNull()
            ->and($evaluator->evaluate('ABS'))->toBeNull();
    });

    it('never treats missing operators or operands as a numeric formula result', function (string $expression) {
        expect((new ArithmeticExpressionEvaluator())->evaluate($expression))->toBeNull()
            ->and((new FormulaValidator())->validate($expression, [])['valid'])->toBeFalse();
    })->with(['2(3)+', '(2)3+', '2.3.4+']);

    it('rejects non-finite numeric literals before converting them to integers', function () {
        $evaluator = new ArithmeticExpressionEvaluator();

        expect($evaluator->evaluate('1e309'))->toBeNull()
            ->and($evaluator->evaluate('-1e309'))->toBeNull();
    });

    it('fails closed on malformed encoded function tokens', function () {
        $evaluator = new ArithmeticExpressionEvaluator();
        $evaluateRpn = new ReflectionMethod($evaluator, 'evaluateReversePolishNotation');
        $evaluateRpn->setAccessible(true);

        expect($evaluateRpn->invoke($evaluator, ['FUNC:MIN:not-a-number']))->toBeNull()
            ->and($evaluateRpn->invoke($evaluator, ['FUNC::2']))->toBeNull()
            ->and($evaluateRpn->invoke($evaluator, ['FUNC:MIN:-1']))->toBeNull();
    });
});

describe('calls that can never produce a value', function () {
    it('rejects a ROUND precision that is always out of range', function () {
        // `10 ** 11` is past the point where the scaling stays exact, so the
        // engine returns null for every respondent.
        expect(validateFunctionFormula('ROUND({a}, 11)')['error'])
            ->toBe(FormulaValidator::ERROR_NOT_EVALUABLE);
    });

    it('rejects a division by zero wrapped in a call', function () {
        expect(validateFunctionFormula('ABS({a} / 0)')['error'])
            ->toBe(FormulaValidator::ERROR_NOT_EVALUABLE);
        expect(validateFunctionFormula('MIN({a} / ({b} - {b}), 1)')['error'])
            ->toBe(FormulaValidator::ERROR_NOT_EVALUABLE);
    });

    it('proves symbolic multiplication by zero cannot hide a zero denominator', function () {
        expect(validateFunctionFormula('1 / (0 * {a})')['error'])
            ->toBe(FormulaValidator::ERROR_NOT_EVALUABLE);
        expect(validateFunctionFormula('1 / ({a} * 0)')['error'])
            ->toBe(FormulaValidator::ERROR_NOT_EVALUABLE);
        expect(validateFunctionFormula('1 / (0 * ABS({a}))')['error'])
            ->toBe(FormulaValidator::ERROR_NOT_EVALUABLE);
    });

    it('keeps a formula whose precision comes from an answer', function () {
        // A respondent could legitimately answer 0-10; nulling only happens for
        // out-of-range answers, which is an answer-time outcome not an
        // authoring mistake.
        expect(validateFunctionFormula('ROUND({a}, {b})')['valid'])->toBeTrue();
    });
});

describe('the AI is told the truth about the grammar', function () {
    $promptText = function (): string {
        $reflection = new ReflectionClass(GenerateFormulaPrompt::class);
        $source = file_get_contents($reflection->getFileName());

        expect($source)->not->toBeFalse();

        return (string) $source;
    };

    it('lists every implemented function in the formula prompt', function () use ($promptText) {
        $source = $promptText();

        foreach (array_keys(ArithmeticExpressionEvaluator::FUNCTIONS) as $name) {
            expect($source)->toContain($name);
        }
    });

    it('does not advertise a function the engine cannot evaluate', function () use ($promptText) {
        $source = $promptText();
        $evaluator = new ArithmeticExpressionEvaluator();

        // Only the grammar block is checked, not the whole file: the class
        // docblock legitimately names `SUM({a},{b})` as an example of what to
        // reject, and a whole-file scan would read that as an advertisement.
        preg_match('/FORMULA GRAMMAR(.*?)RULES:/s', $source, $grammar);

        expect($grammar[1] ?? null)
            ->toBeString('The prompt no longer has a FORMULA GRAMMAR ... RULES: block to check.');

        // Everything before the "no other functions" sentence is the supported
        // list; anything shown in call position there must really exist.
        $supported = preg_split('/There are NO other functions/', $grammar[1])[0] ?? '';

        expect(strlen($supported))->toBeGreaterThan(80);

        preg_match_all('/\b([A-Z]{2,})\(/', $supported, $matches);

        expect($matches[1] ?? [])->not->toBeEmpty('The grammar block lists no functions at all.');

        foreach (array_unique($matches[1]) as $name) {
            expect(array_key_exists($name, ArithmeticExpressionEvaluator::FUNCTIONS))
                ->toBeTrue("The prompt shows {$name}(...) as supported but the engine does not implement it.");

            expect($evaluator->evaluate("{$name}(1)"))->not->toBeNull();
        }
    });

    it('names the unsupported functions as unsupported', function () use ($promptText) {
        $source = $promptText();

        // The model reaches for these by default; the prompt has to name them
        // explicitly rather than only listing what does exist.
        foreach (['SUM', 'IF', 'CONCAT'] as $name) {
            expect($source)->toContain($name);
        }
    });

    it('describes the same grammar in the form field schema', function () {
        $description = computedFormulaSchemaDescription();

        expect($description)->toBeString();

        foreach (array_keys(ArithmeticExpressionEvaluator::FUNCTIONS) as $name) {
            expect($description)->toContain($name);
        }
    });

    it('does not promise unsupported functions in the form field schema', function () {
        $description = computedFormulaSchemaDescription();

        // The regression this guards: the schema once listed all of these as
        // "supported functions", none of which the engine has ever had.
        foreach (['SUM(', 'IF(', 'CONCAT(', 'LEN(', 'UPPER(', 'LOWER('] as $call) {
            expect($description)->not->toContain($call);
        }

        expect($description)->not->toContain('and comparisons');
    });

    it('proves the schema check is live by finding the supported list', function () {
        $description = computedFormulaSchemaDescription();

        expect($description)->toContain('ROUND(');
        expect(strlen($description))->toBeGreaterThan(100);
    });
});
