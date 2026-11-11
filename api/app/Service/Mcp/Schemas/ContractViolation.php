<?php

namespace App\Service\Mcp\Schemas;

use InvalidArgumentException;
use RuntimeException;

final class ContractViolation extends RuntimeException
{
    /** @param list<ValidationIssue> $issues */
    public function __construct(public readonly ErrorCode $errorCode, public readonly array $issues = [])
    {
        if (! array_is_list($issues) || count($issues) > 16) {
            throw new InvalidArgumentException('Contract errors allow at most 16 safe issues.');
        }
        foreach ($issues as $issue) {
            if (! $issue instanceof ValidationIssue) {
                throw new InvalidArgumentException('Contract errors require typed safe issues.');
            }
        }
        parent::__construct($errorCode->message());
    }

    public static function at(ErrorCode $error, string $path, ViolationCode $issue): self
    {
        return new self($error, [new ValidationIssue(strlen($path) > 256 ? '$' : $path, $issue)]);
    }
}
