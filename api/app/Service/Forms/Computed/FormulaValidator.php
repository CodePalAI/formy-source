<?php

namespace App\Service\Forms\Computed;

/**
 * Validates a computed-field formula *statically*, without evaluating it.
 *
 * The AI generator needs a hard gate between "the model returned a string" and
 * "we hand that string to the editor": a model can hallucinate a reference to a
 * field that does not exist, invent syntax Formy does not support (`SUM(...)`,
 * `IF(...)`, `{a} > {b}`), call a supported function with the wrong number of
 * arguments, or reference the very field being defined and create a cycle.
 * Shipping any of those straight into `field.formula` would produce a computed
 * field that silently resolves to null for every respondent.
 *
 * Validation is intentionally structural rather than by evaluation: the
 * evaluator needs concrete answer values, which do not exist at authoring time.
 * Substituting `1` for each reference would also mask a division by a field
 * that happens to be zero-valued in production.
 */
class FormulaValidator
{
    public const ERROR_EMPTY = 'empty';
    public const ERROR_TOO_LONG = 'too_long';
    public const ERROR_UNKNOWN_TOKEN = 'unknown_token';
    public const ERROR_UNKNOWN_REFERENCE = 'unknown_reference';
    public const ERROR_SELF_REFERENCE = 'self_reference';
    public const ERROR_SYNTAX = 'syntax';
    public const ERROR_NOT_EVALUABLE = 'not_evaluable';

    private const REFERENCE_PATTERN = '/\{([a-zA-Z0-9_-]+)\}/';

    /**
     * Stand-in for a field reference while the expression shape is checked.
     * Must be a single character that cannot appear in a formula, so that two
     * adjacent references stay two distinct operands.
     */
    private const REFERENCE_PLACEHOLDER = '#';

    /**
     * @param  array<int, string>  $allowedReferences  Ids the formula may reference.
     * @param  string|null  $selfReference  Id of the field the formula belongs to.
     * @return array{valid: bool, error: string|null, references: array<int, string>}
     */
    public function validate(string $formula, array $allowedReferences, ?string $selfReference = null): array
    {
        $trimmed = trim($formula);

        if ($trimmed === '') {
            return $this->failure(self::ERROR_EMPTY);
        }

        if (mb_strlen($trimmed) > ComputedFieldResolver::MAX_FORMULA_LENGTH) {
            return $this->failure(self::ERROR_TOO_LONG);
        }

        preg_match_all(self::REFERENCE_PATTERN, $trimmed, $matches);
        $references = array_values(array_unique($matches[1] ?? []));

        foreach ($references as $reference) {
            if ($selfReference !== null && $reference === $selfReference) {
                return $this->failure(self::ERROR_SELF_REFERENCE, $references);
            }

            if (!in_array($reference, $allowedReferences, true)) {
                return $this->failure(self::ERROR_UNKNOWN_REFERENCE, $references);
            }
        }

        // Replace every reference with a single placeholder character so the
        // remainder can be checked as pure arithmetic. A one-character marker
        // is used rather than a literal like `1` because `{a} {b}` would
        // otherwise become `1 1` and, once whitespace is dropped, the single
        // number `11` — silently accepting a formula with a missing operator.
        $skeleton = preg_replace(self::REFERENCE_PATTERN, self::REFERENCE_PLACEHOLDER, $trimmed);

        if (!is_string($skeleton) || trim($skeleton) === '') {
            return $this->failure(self::ERROR_SYNTAX, $references);
        }

        // Anything that is not a digit, an operator, a dot, a bracket, a comma,
        // a function name or whitespace at this point is a construct Formy has
        // no grammar for — a comparison, a string, a stray identifier.
        if (preg_match('/[^0-9.+\-*\/(),A-Za-z\s' . preg_quote(self::REFERENCE_PLACEHOLDER, '/') . ']/', $skeleton)) {
            return $this->failure(self::ERROR_UNKNOWN_TOKEN, $references);
        }

        // Letters are only ever a function name. Checking them here rather than
        // in the shape pass means `SUM({a})` is reported as an unknown token —
        // which is what it is, and what tells the author to use `+` — instead of
        // the useless "syntax error".
        preg_match_all('/[A-Za-z]+/', $skeleton, $nameMatches);

        foreach ($nameMatches[0] ?? [] as $name) {
            if (!array_key_exists(strtoupper($name), ArithmeticExpressionEvaluator::FUNCTIONS)) {
                return $this->failure(self::ERROR_UNKNOWN_TOKEN, $references);
            }
        }

        if (!$this->isWellFormed($skeleton)) {
            return $this->failure(self::ERROR_SYNTAX, $references);
        }

        if ((new DefiniteNullFormulaAnalyzer())->isDefinitelyNull($trimmed)) {
            return $this->failure(self::ERROR_NOT_EVALUABLE, $references);
        }

        return [
            'valid' => true,
            'error' => null,
            'references' => $references,
        ];
    }

    /**
     * Shift-reduce style well-formedness check over the placeholder skeleton.
     *
     * Mirrors the client-side parser so the editor and the API agree on what a
     * valid formula is; a formula accepted here but rejected in the browser
     * would look like the AI produced garbage.
     *
     * Whitespace is significant only as a separator: it is skipped, but two
     * operands separated by nothing but whitespace are still two operands, and
     * therefore a missing operator.
     */
    private function isWellFormed(string $skeleton): bool
    {
        $depth = 0;
        $expectOperand = true;
        $length = strlen($skeleton);
        $offset = 0;
        // One entry per open bracket: the call it opened, or null for plain
        // grouping. `,` and `)` both need to know which of the two they close.
        $callStack = [];
        // A function name that has been read and is still waiting for its `(`.
        $pendingFunction = null;

        while ($offset < $length) {
            $character = $skeleton[$offset];

            if (ctype_space($character)) {
                $offset++;

                continue;
            }

            // `MIN {a}` is a name followed by an operand, not a call.
            if ($pendingFunction !== null && $character !== '(') {
                return false;
            }

            if ($character === self::REFERENCE_PLACEHOLDER) {
                if (!$expectOperand) {
                    return false;
                }
                $expectOperand = false;
                $offset++;

                continue;
            }

            if ($character === '(') {
                if (!$expectOperand) {
                    return false;
                }
                $callStack[] = $pendingFunction === null
                    ? null
                    : ['name' => $pendingFunction, 'arguments' => 1];
                $pendingFunction = null;
                $depth++;
                $offset++;

                continue;
            }

            if ($character === ',') {
                // `MIN(,2)` and `MIN(1,,2)` both count an argument that is not
                // there, and `(1,2)` is a separator outside any call.
                if ($expectOperand || $callStack === [] || end($callStack) === null) {
                    return false;
                }

                $callStack[array_key_last($callStack)]['arguments']++;
                $expectOperand = true;
                $offset++;

                continue;
            }

            if ($character === ')') {
                // An operand is still expected inside `(1+)`, `()` or `MIN()`.
                if ($expectOperand || $depth === 0) {
                    return false;
                }

                $call = array_pop($callStack);

                if ($call !== null) {
                    [$minimum, $maximum] = ArithmeticExpressionEvaluator::FUNCTIONS[$call['name']];

                    if ($call['arguments'] < $minimum || $call['arguments'] > $maximum) {
                        return false;
                    }
                }

                $depth--;
                $offset++;

                continue;
            }

            if ($character === '+' || $character === '-') {
                // Unary sign is legal exactly where an operand is expected —
                // but only minus. ArithmeticExpressionEvaluator implements `u-`
                // and has no `u+`, so accepting `{a} + +{b}` here would hand the
                // editor a formula the engine resolves to null for everyone.
                if ($character === '+' && $expectOperand) {
                    return false;
                }

                $offset++;
                $expectOperand = true;

                continue;
            }

            if ($character === '*' || $character === '/') {
                if ($expectOperand) {
                    return false;
                }
                $expectOperand = true;
                $offset++;

                continue;
            }

            if (preg_match('/\G([A-Za-z]+)/A', $skeleton, $matches, 0, $offset)) {
                $name = strtoupper($matches[1]);

                // A call is an operand, so it may only stand where one is
                // expected, and the name must be one Formy implements.
                if (!$expectOperand || !array_key_exists($name, ArithmeticExpressionEvaluator::FUNCTIONS)) {
                    return false;
                }

                $pendingFunction = $name;
                $offset += strlen($matches[1]);

                continue;
            }

            if (!preg_match('/\G(\d+(?:\.\d+)?|\.\d+)/A', $skeleton, $matches, 0, $offset)) {
                return false;
            }

            if (!$expectOperand) {
                // Two operands in a row, e.g. `1 1`.
                return false;
            }

            $expectOperand = false;
            $offset += strlen($matches[1]);
        }

        return $depth === 0 && !$expectOperand && $pendingFunction === null;
    }

    /**
     * @param  array<int, string>  $references
     * @return array{valid: bool, error: string, references: array<int, string>}
     */
    private function failure(string $error, array $references = []): array
    {
        return [
            'valid' => false,
            'error' => $error,
            'references' => $references,
        ];
    }
}
