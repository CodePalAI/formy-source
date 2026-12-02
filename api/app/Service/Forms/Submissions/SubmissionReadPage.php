<?php

namespace App\Service\Forms\Submissions;

use App\Service\Mcp\Schemas\CursorPosition;
use stdClass;

final readonly class SubmissionReadPage
{
    /** @param list<stdClass> $items */
    public function __construct(public array $items, public ?CursorPosition $nextPosition)
    {
    }
}
