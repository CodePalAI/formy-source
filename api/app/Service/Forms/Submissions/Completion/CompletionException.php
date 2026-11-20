<?php

declare(strict_types=1);

namespace App\Service\Forms\Submissions\Completion;

use RuntimeException;

final class CompletionException extends RuntimeException
{
    public function __construct(public readonly CompletionFailure $failure)
    {
        parent::__construct($failure->value);
    }
}
