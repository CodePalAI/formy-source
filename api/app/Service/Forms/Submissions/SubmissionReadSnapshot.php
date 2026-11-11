<?php

namespace App\Service\Forms\Submissions;

use stdClass;

final readonly class SubmissionReadSnapshot
{
    /** @param list<stdClass> $items */
    public function __construct(public array $items, public string $capturedAt, public string $sourceDigest)
    {
    }
}
