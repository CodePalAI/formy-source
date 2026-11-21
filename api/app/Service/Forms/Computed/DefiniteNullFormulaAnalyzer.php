<?php

namespace App\Service\Forms\Computed;

/**
 * Conservatively proves when a valid formula can never produce a number.
 *
 * Sampling respondent values is not proof: `{a} / (({a} - 2) * ({a} - 23))`
 * happens to fail for two plausible probes but works for every other answer.
 * This parser instead propagates constants and exact symbolic identities. It
 * rejects only outcomes it can prove (division by a constant zero, a null child
 * expression, or an invalid constant ROUND precision) and leaves uncertain
 * answer-dependent expressions alone.
 */
final class DefiniteNullFormulaAnalyzer
{
    /** @var array<int, string> */
    private array $tokens = [];

    private int $position = 0;

    private ArithmeticExpressionEvaluator $evaluator;

    public function __construct()
    {
        $this->evaluator = new ArithmeticExpressionEvaluator();
    }

    public function isDefinitelyNull(string $formula): bool
    {
        $tokens = $this->tokenize($formula);
        if ($tokens === null) {
            return false;
        }

        $this->tokens = $tokens;
        $this->position = 0;

        $node = $this->parseExpression();

        return $node !== null
            && $this->position === count($this->tokens)
            && $node['kind'] === 'null';
    }

    /**
     * @return array<int, string>|null
     */
    private function tokenize(string $formula): ?array
    {
        $tokens = [];
        $offset = 0;
        $length = strlen($formula);

        while ($offset < $length) {
            if (preg_match('/\G\s+/A', $formula, $space, 0, $offset) === 1) {
                $offset += strlen($space[0]);
                continue;
            }

            if (preg_match(
                '/\G(\{[a-zA-Z0-9_-]+\}|\d+(?:\.\d+)?|\.\d+|[A-Za-z]+|[+\-*\/(),])/A',
                $formula,
                $match,
                0,
                $offset
            ) !== 1) {
                return null;
            }

            $tokens[] = $match[1];
            $offset += strlen($match[1]);
        }

        return $tokens;
    }

    /**
     * @return array{kind: string, expression: string, value?: float}|null
     */
    private function parseExpression(): ?array
    {
        $left = $this->parseTerm();
        if ($left === null) {
            return null;
        }

        while (in_array($this->current(), ['+', '-'], true)) {
            $operator = $this->consume();
            $right = $this->parseTerm();
            if ($right === null) {
                return null;
            }
            $left = $this->combineOperator($operator, $left, $right);
        }

        return $left;
    }

    /**
     * @return array{kind: string, expression: string, value?: float}|null
     */
    private function parseTerm(): ?array
    {
        $left = $this->parseUnary();
        if ($left === null) {
            return null;
        }

        while (in_array($this->current(), ['*', '/'], true)) {
            $operator = $this->consume();
            $right = $this->parseUnary();
            if ($right === null) {
                return null;
            }
            $left = $this->combineOperator($operator, $left, $right);
        }

        return $left;
    }

    /**
     * @return array{kind: string, expression: string, value?: float}|null
     */
    private function parseUnary(): ?array
    {
        if ($this->current() !== '-') {
            return $this->parsePrimary();
        }

        $this->consume();
        $operand = $this->parseUnary();
        if ($operand === null || $operand['kind'] === 'null') {
            return $operand;
        }

        $expression = '-(' . $operand['expression'] . ')';

        return $operand['kind'] === 'constant'
            ? $this->constantFromExpression($expression)
            : $this->symbol($expression);
    }

    /**
     * @return array{kind: string, expression: string, value?: float}|null
     */
    private function parsePrimary(): ?array
    {
        $token = $this->current();
        if ($token === null) {
            return null;
        }

        if (preg_match('/^(\d+(?:\.\d+)?|\.\d+)$/', $token) === 1) {
            $this->consume();

            return $this->constantFromExpression($token);
        }

        if (preg_match('/^\{[a-zA-Z0-9_-]+\}$/', $token) === 1) {
            $this->consume();

            return $this->symbol($token);
        }

        if ($token === '(') {
            $this->consume();
            $node = $this->parseExpression();
            if ($node === null || $this->current() !== ')') {
                return null;
            }
            $this->consume();

            return $node;
        }

        if (preg_match('/^[A-Za-z]+$/', $token) !== 1) {
            return null;
        }

        $name = strtoupper($this->consume());
        if ($this->current() !== '(') {
            return null;
        }
        $this->consume();

        $arguments = [];
        do {
            $argument = $this->parseExpression();
            if ($argument === null) {
                return null;
            }
            $arguments[] = $argument;

            if ($this->current() !== ',') {
                break;
            }
            $this->consume();
        } while (true);

        if ($this->current() !== ')') {
            return null;
        }
        $this->consume();

        return $this->combineFunction($name, $arguments);
    }

    /**
     * @param  array{kind: string, expression: string, value?: float}  $left
     * @param  array{kind: string, expression: string, value?: float}  $right
     * @return array{kind: string, expression: string, value?: float}
     */
    private function combineOperator(string $operator, array $left, array $right): array
    {
        if ($left['kind'] === 'null' || $right['kind'] === 'null') {
            return $this->nullNode();
        }

        if ($operator === '-' && $left['expression'] === $right['expression']) {
            return $this->constant(0.0, '0');
        }

        if ($operator === '*'
            && (($left['kind'] === 'constant' && $left['value'] === 0.0)
                || ($right['kind'] === 'constant' && $right['value'] === 0.0))) {
            return $this->constant(0.0, '0');
        }

        if ($operator === '/' && $right['kind'] === 'constant' && $right['value'] === 0.0) {
            return $this->nullNode();
        }

        $expression = '(' . $left['expression'] . $operator . $right['expression'] . ')';

        if ($left['kind'] === 'constant' && $right['kind'] === 'constant') {
            return $this->constantFromExpression($expression);
        }

        return $this->symbol($expression);
    }

    /**
     * @param  array<int, array{kind: string, expression: string, value?: float}>  $arguments
     * @return array{kind: string, expression: string, value?: float}
     */
    private function combineFunction(string $name, array $arguments): array
    {
        foreach ($arguments as $argument) {
            if ($argument['kind'] === 'null') {
                return $this->nullNode();
            }
        }

        if ($name === 'ROUND' && isset($arguments[1]) && $arguments[1]['kind'] === 'constant') {
            $precision = $arguments[1]['value'];
            if ($precision !== floor($precision) || $precision < 0 || $precision > 10) {
                return $this->nullNode();
            }
        }

        $expression = $name . '(' . implode(',', array_column($arguments, 'expression')) . ')';
        $allConstant = collect($arguments)->every(
            fn (array $argument): bool => $argument['kind'] === 'constant'
        );

        return $allConstant
            ? $this->constantFromExpression($expression)
            : $this->symbol($expression);
    }

    /**
     * @return array{kind: string, expression: string, value?: float}
     */
    private function constantFromExpression(string $expression): array
    {
        $value = $this->evaluator->evaluate($expression);

        return $value === null
            ? $this->nullNode()
            : $this->constant($value, $expression);
    }

    /**
     * @return array{kind: string, expression: string, value: float}
     */
    private function constant(float $value, string $expression): array
    {
        return ['kind' => 'constant', 'expression' => $expression, 'value' => $value];
    }

    /**
     * @return array{kind: string, expression: string}
     */
    private function symbol(string $expression): array
    {
        return ['kind' => 'symbol', 'expression' => $expression];
    }

    /**
     * @return array{kind: string, expression: string}
     */
    private function nullNode(): array
    {
        return ['kind' => 'null', 'expression' => ''];
    }

    private function current(): ?string
    {
        return $this->tokens[$this->position] ?? null;
    }

    private function consume(): string
    {
        return $this->tokens[$this->position++];
    }
}
