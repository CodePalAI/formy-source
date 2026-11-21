<?php

namespace App\Service\Forms\Submissions;

use InvalidArgumentException;

final readonly class SubmissionReadBudget
{
    public function __construct(
        public int $candidateRows = 10000,
        public int $sourceBytes = 16777216,
        public int $statementMilliseconds = 2000,
        public int $groups = 1000,
    ) {
        foreach ([
            [$candidateRows, 10000], [$sourceBytes, 16777216],
            [$statementMilliseconds, 5000], [$groups, 1000],
        ] as [$value, $maximum]) {
            if ($value < 1 || $value > $maximum) {
                throw new InvalidArgumentException('Submission read budgets must be positive and within their hard ceilings.');
            }
        }
    }
}
