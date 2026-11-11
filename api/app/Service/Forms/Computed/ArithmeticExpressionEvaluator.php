<?php

namespace App\Service\Forms\Computed;

class ArithmeticExpressionEvaluator
{
    private const PRECEDENCE = [
        'u-' => 3,
        '*' => 2,
        '/' => 2,
        '+' => 1,
        '-' => 1,
    ];

    private const RIGHT_ASSOCIATIVE = ['u-'];

    /**
     * Callable functions, as `NAME => [min arity, max arity]`.
     *
     * `PHP_INT_MAX` marks the variadic ones. The set is deliberately small and
     * arithmetic-only: every entry is a pure numeric transform with no notion of
     * text, dates or conditionals, so it cannot turn the formula language into
     * something that needs its own type system.
     *
     * ROUND is the one that answers a real complaint rather than a wish. VAT at
     * 18% on a quote produces values like 331.99999999999994, and until now an
     * author had no way to say "two decimal places" — the field showed the
     * artefact to the customer.
     */
    public const FUNCTIONS = [
        'ABS' => [1, 1],
        'CEIL' => [1, 1],
        'FLOOR' => [1, 1],
        'ROUND' => [1, 2],
        'MIN' => [1, PHP_INT_MAX],
        'MAX' => [1, PHP_INT_MAX],
        'MONTH' => [1, 1],
        'YEAR' => [1, 1],
        'DAY' => [1, 1],
    ];

    /**
     * Cap on ROUND's second argument.
     *
     * `10 ** $precision` stops being exactly representable well before this, and
     * a negative precision would round to tens and hundreds — a different
     * feature, and one nobody asked for.
     */
    private const MAX_ROUND_PRECISION = 10;

    public function evaluate(string $expression): ?float
    {
        $normalizedExpression = preg_replace('/\s+/', '', $expression);
        if (!is_string($normalizedExpression) || $normalizedExpression === '') {
            return null;
        }

        $tokens = $this->tokenize($normalizedExpression);
        if ($tokens === null || count($tokens) === 0) {
            return null;
        }

        $rpn = $this->toReversePolishNotation($tokens);
        if ($rpn === null || count($rpn) === 0) {
            return null;
        }

        $result = $this->evaluateReversePolishNotation($rpn);

        // Normalise only representation noise: `-0.0` must not render as "-0",
        // and money-scale decimal arithmetic like 0.1 + 0.2 must not persist a
        // binary tail, while genuine long division keeps its precision.
        if ($result === null) {
            return null;
        }

        if (abs($result) <= 1_000_000_000_000) {
            $rounded = round($result, self::MAX_ROUND_PRECISION);
            if (abs($result - $rounded) <= max(1e-12, abs($result) * 1e-15)) {
                return $rounded + 0.0;
            }
        }

        return $result + 0.0;
    }

    private function tokenize(string $expression): ?array
    {
        $tokens = [];
        $offset = 0;
        $length = strlen($expression);

        while ($offset < $length) {
            if (!preg_match('/\G(\d+(?:\.\d+)?|\.\d+|[A-Za-z]+|[+\-*\/(),])/A', $expression, $matches, 0, $offset)) {
                return null;
            }

            $token = $matches[1];
            $tokens[] = $token;
            $offset += strlen($token);
        }

        return $tokens;
    }

    private function toReversePolishNotation(array $tokens): ?array
    {
        $output = [];
        $operatorStack = [];
        // One entry per open parenthesis: the function it belongs to, or null
        // for plain grouping. Commas and the closing bracket both need to know
        // which of the two they are inside.
        $callStack = [];
        $previousTokenType = 'start';

        foreach ($tokens as $index => $token) {
            if ($this->isNumber($token)) {
                if (in_array($previousTokenType, ['number', 'right_parenthesis'], true)) {
                    return null;
                }
                $output[] = $token;
                $previousTokenType = 'number';
                continue;
            }

            if (preg_match('/^[A-Za-z]+$/', $token)) {
                $name = strtoupper($token);

                if (!array_key_exists($name, self::FUNCTIONS)) {
                    return null;
                }

                if (($tokens[$index + 1] ?? null) !== '(') {
                    return null;
                }

                // A name is an operand, so it may only stand where one is
                // expected — `2 MAX(1)` is as wrong as `2 3`.
                if (in_array($previousTokenType, ['number', 'right_parenthesis'], true)) {
                    return null;
                }

                $operatorStack[] = 'f:' . $name;
                $previousTokenType = 'function';
                continue;
            }

            if ($token === '(') {
                if (in_array($previousTokenType, ['number', 'right_parenthesis'], true)) {
                    return null;
                }
                $callStack[] = $previousTokenType === 'function'
                    ? ['name' => substr((string) end($operatorStack), 2), 'arguments' => 1]
                    : null;
                $operatorStack[] = $token;
                $previousTokenType = 'left_parenthesis';
                continue;
            }

            if ($token === ',') {
                // A separator with no operand before it (`MIN(,2)`, `MIN(1,,2)`)
                // would otherwise be counted as an argument that is not there.
                if (in_array($previousTokenType, ['start', 'operator', 'left_parenthesis', 'comma', 'function'], true)) {
                    return null;
                }

                if ($callStack === [] || end($callStack) === null) {
                    return null;
                }

                while (!empty($operatorStack) && end($operatorStack) !== '(') {
                    $output[] = array_pop($operatorStack);
                }

                if (empty($operatorStack)) {
                    return null;
                }

                $callStack[array_key_last($callStack)]['arguments']++;
                $previousTokenType = 'comma';
                continue;
            }

            if ($token === ')') {
                if (in_array($previousTokenType, ['operator', 'comma', 'function'], true)) {
                    return null;
                }

                if ($callStack === []) {
                    return null;
                }

                $foundMatchingParenthesis = false;
                while (!empty($operatorStack)) {
                    $top = array_pop($operatorStack);
                    if ($top === '(') {
                        $foundMatchingParenthesis = true;
                        break;
                    }
                    $output[] = $top;
                }

                if (!$foundMatchingParenthesis) {
                    return null;
                }

                $call = array_pop($callStack);

                // `()` and `MIN()` are both an operand short.
                if ($previousTokenType === 'left_parenthesis') {
                    return null;
                }

                if ($call !== null) {
                    $function = array_pop($operatorStack);

                    if (!is_string($function) || !str_starts_with($function, 'f:')) {
                        return null;
                    }

                    [$minimum, $maximum] = self::FUNCTIONS[$call['name']];

                    if ($call['arguments'] < $minimum || $call['arguments'] > $maximum) {
                        return null;
                    }

                    $output[] = $function . ':' . $call['arguments'];
                }

                $previousTokenType = 'right_parenthesis';
                continue;
            }

            if (!$this->isOperator($token)) {
                return null;
            }

            $operator = $token;
            $expectsOperand = in_array($previousTokenType, ['start', 'operator', 'left_parenthesis', 'comma'], true);
            if ($expectsOperand && $operator !== '-') {
                return null;
            }
            if ($operator === '-' && $expectsOperand) {
                $operator = 'u-';
            }

            while (!empty($operatorStack)) {
                $top = end($operatorStack);
                if ($top === '(') {
                    break;
                }

                if (!$this->isOperator($top)) {
                    return null;
                }

                $operatorPrecedence = self::PRECEDENCE[$operator] ?? 0;
                $topPrecedence = self::PRECEDENCE[$top] ?? 0;
                $isRightAssociative = in_array($operator, self::RIGHT_ASSOCIATIVE, true);

                $shouldPop = (!$isRightAssociative && $operatorPrecedence <= $topPrecedence)
                    || ($isRightAssociative && $operatorPrecedence < $topPrecedence);

                if (!$shouldPop) {
                    break;
                }

                $output[] = array_pop($operatorStack);
            }

            $operatorStack[] = $operator;
            $previousTokenType = 'operator';
        }

        if (!in_array($previousTokenType, ['number', 'right_parenthesis'], true)) {
            return null;
        }

        while (!empty($operatorStack)) {
            $operator = array_pop($operatorStack);
            if ($operator === '(' || $operator === ')' || str_starts_with((string) $operator, 'f:')) {
                return null;
            }
            $output[] = $operator;
        }

        return $output;
    }

    private function evaluateReversePolishNotation(array $rpn): ?float
    {
        $stack = [];

        foreach ($rpn as $token) {
            if ($this->isNumber($token)) {
                $stack[] = (float) $token;
                continue;
            }

            if (str_starts_with($token, 'f:')) {
                $parts = explode(':', $token);
                if (count($parts) !== 3
                    || $parts[0] !== 'f'
                    || !array_key_exists($parts[1], self::FUNCTIONS)
                    || !ctype_digit($parts[2])) {
                    return null;
                }

                [, $name, $arityToken] = $parts;
                $arity = (int) $arityToken;
                [$minimum, $maximum] = self::FUNCTIONS[$name];

                if ($arity < $minimum || $arity > $maximum || count($stack) < $arity) {
                    return null;
                }

                $arguments = array_splice($stack, -$arity);
                $result = $this->applyFunction($name, $arguments);

                if ($result === null || is_nan($result) || is_infinite($result)) {
                    return null;
                }

                $stack[] = $result;
                continue;
            }

            if ($token === 'u-') {
                if (count($stack) < 1) {
                    return null;
                }

                $value = array_pop($stack);
                $stack[] = -$value;
                continue;
            }

            if (!in_array($token, ['+', '-', '*', '/'], true) || count($stack) < 2) {
                return null;
            }

            $right = array_pop($stack);
            $left = array_pop($stack);

            $result = match ($token) {
                '+' => $left + $right,
                '-' => $left - $right,
                '*' => $left * $right,
                '/' => ($right === 0.0) ? null : $left / $right,
                default => null,
            };

            if ($result === null || is_nan($result) || is_infinite($result)) {
                return null;
            }

            $stack[] = $result;
        }

        if (count($stack) !== 1) {
            return null;
        }

        $value = $stack[0];
        if (is_nan($value) || is_infinite($value)) {
            return null;
        }

        return $value;
    }

    private function isNumber(string $token): bool
    {
        return preg_match('/^(\d+(?:\.\d+)?|\.\d+)$/', $token) === 1;
    }

    /**
     * @param  array<int, float>  $arguments
     */
    private function applyFunction(string $name, array $arguments): ?float
    {
        foreach ($arguments as $argument) {
            if (is_nan($argument) || is_infinite($argument)) {
                return null;
            }
        }

        return match ($name) {
            'ABS' => abs($arguments[0]),
            'CEIL' => ceil($arguments[0]),
            'FLOOR' => floor($arguments[0]),
            'MIN' => min($arguments),
            'MAX' => max($arguments),
            'ROUND' => $this->round($arguments[0], $arguments[1] ?? 0.0),
            'MONTH' => DateParts::part($arguments[0], 'month'),
            'YEAR' => DateParts::part($arguments[0], 'year'),
            'DAY' => DateParts::part($arguments[0], 'day'),
            default => null,
        };
    }

    /**
     * Rounds half away from zero, spelled out rather than delegated.
     *
     * PHP's `round()` applies a pre-rounding correction that JavaScript has no
     * equivalent of, and `Math.round()` rounds halves toward positive infinity,
     * so `-0.5` comes out as `-1` on the server and `-0` in the browser. Writing
     * the same sequence of IEEE-754 operations in both languages is what keeps
     * the running total in the editor equal to the value that gets stored.
     *
     * The cost is that an exact decimal half that binary cannot represent —
     * `ROUND(1.005, 2)` — rounds down, because the double nearest 1.005 is
     * slightly below it. That is the same answer any float-based spreadsheet
     * gives, and it is the price of the editor and the export never disagreeing.
     * What this does fix is the case authors actually hit: the artefact left by
     * `{price} * 1.18`, where 331.99999999999994 becomes 332.00.
     */
    private function round(float $value, float $precision): ?float
    {
        // A fractional or out-of-range precision is a mistake in the formula,
        // not something to silently reinterpret.
        if ($precision !== floor($precision) || $precision < 0 || $precision > self::MAX_ROUND_PRECISION) {
            return null;
        }

        $factor = 10 ** (int) $precision;
        $scaled = $value * $factor;

        $rounded = $scaled < 0
            ? -floor(-$scaled + 0.5)
            : floor($scaled + 0.5);

        return $rounded / $factor;
    }

    private function isOperator(string $token): bool
    {
        return array_key_exists($token, self::PRECEDENCE);
    }
}
