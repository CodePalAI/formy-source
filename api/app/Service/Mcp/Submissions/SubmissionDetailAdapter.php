<?php

namespace App\Service\Mcp\Submissions;

use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Runtime\McpReadOperation;
use App\Service\Mcp\Runtime\McpReadResult;
use stdClass;

final class SubmissionDetailAdapter extends SubmissionReadAdapter
{
    public function operation(): McpReadOperation
    {
        return McpReadOperation::Submission;
    }

    public function read(McpCredentialContext $credential, stdClass $arguments, McpOperationAuthorization $authorization): McpReadResult
    {
        [$form, $definitions, $selection, $input] = $this->prepare($credential, $arguments, $authorization);

        return new McpReadResult($this->reader->detail($form, $selection, $input, $definitions), $selection);
    }
}
