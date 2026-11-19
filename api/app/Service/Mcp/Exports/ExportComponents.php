<?php

namespace App\Service\Mcp\Exports;

use App\Service\Mcp\Artifacts\ArtifactReadAdapter;

final readonly class ExportComponents
{
    public function __construct(
        public SubmissionExportAdapter $adapter,
        public SubmissionExportPolicy $policy,
        public SubmissionExportExecutor $executor,
        public ExportApprovalPreviewContract $preview,
        public SubmissionExportTool $tool,
        public ArtifactReadAdapter $metadata,
    ) {
    }
}
