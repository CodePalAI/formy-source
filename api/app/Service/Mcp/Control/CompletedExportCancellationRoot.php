<?php

namespace App\Service\Mcp\Control;

use App\Service\Mcp\Exports\SubmissionExportAdapter;
use App\Service\Mcp\Exports\SubmissionExportPolicy;

final readonly class CompletedExportCancellationRoot
{
    /** @param list<int> $rowIds */
    public function __construct(
        public int $workspaceId,
        public int $formId,
        public array $rowIds,
        public SubmissionExportPolicy $policy,
        public SubmissionExportAdapter $adapter,
    ) {
    }
}
