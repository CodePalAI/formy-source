<?php

namespace App\Service\Mcp\Approvals;

use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\ValueSchema;
use stdClass;

interface ApprovalPreviewContract
{
    public function operationId(): string;

    public function operationVersion(): int;

    public function kind(): string;

    public function version(): int;

    public function schema(): ValueSchema;

    public function assertBindings(stdClass $preview, SemanticProposal $proposal): void;
}
