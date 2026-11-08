<?php

namespace App\Service\Mcp\Submissions;

use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Runtime\McpEntitledReadAdapter;
use App\Service\Mcp\Runtime\McpReadOperation;
use App\Service\Mcp\Runtime\McpReadResult;
use stdClass;

final class SubmissionAnalyticsAdapter extends SubmissionReadAdapter implements McpEntitledReadAdapter
{
    public function operation(): McpReadOperation
    {
        return McpReadOperation::Analytics;
    }

    public function read(McpCredentialContext $credential, stdClass $arguments, McpOperationAuthorization $authorization): McpReadResult
    {
        [$form, $definitions, $selection, $input] = $this->prepare($credential, $arguments, $authorization);

        return new McpReadResult($this->reader->analytics($form, $selection, $input, $definitions), $selection);
    }
}
